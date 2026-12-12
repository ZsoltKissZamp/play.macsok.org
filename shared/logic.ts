// The rules of the place: who may take, extend, queue for a table. Pure functions over a
// location document; the server runs them inside a transaction on that document.
//
// Nothing here is scheduled: a table's state (free / waiting for the bar / busy / offered to
// someone in the queue) is worked out from the bookings and the queue every time it is read.
//
// A booking starts as a request (pending): the player shows a QR code at the bar, and the
// clock starts only when the bar approves it, handing over the ball at the same time.
import { hoursAround, type HoursChange } from './hours';
import type { Activity, IntentView, LocationSummary, LocationView, MyBooking, NowView, TableState, TableView } from './api';
import { fail } from './errors';
import { isOfficial } from './official';
import { sportCounts, sportOf } from './tableInfo';
import {
  DEFAULT_SETTINGS,
  RULES_VERSION,
  type Booking,
  type BookingMinutes,
  type GameFormat,
  type EventHold,
  type Id,
  type Intent,
  type IntentMinutes,
  type LocationDoc,
  type LockReason,
  type QueueEntry,
  type RejectReason,
  type Table,
  type TableLock,
  type User,
} from './types';

export const MIN = 60_000;
/** Finished bookings stay in the document this long (the log keeps them for good). */
const KEEP_FINISHED = 12 * 60 * MIN;

/** How long a rejected request is shown to the player. */
const SHOW_REJECTED = 10 * MIN;

export const statusOf = (b: Booking) => b.status ?? 'active';
export const bookingEnd = (b: Booking) => b.endedAt ?? b.endsAt;
const isOpen = (b: Booking, now: number) => b.endedAt === undefined && b.endsAt > now;
/** Approved and not over: the clock runs. */
export const isRunning = (b: Booking, now: number) => statusOf(b) === 'active' && isOpen(b, now);
/** Asked for, waiting for the bar, not lapsed. */
export const isPending = (b: Booking, now: number) => statusOf(b) === 'pending' && isOpen(b, now);

/** Fills in what documents written by older versions lack. */
export function upgradeDoc(doc: LocationDoc): LocationDoc {
  const s = { ...DEFAULT_SETTINGS, ...doc.settings } as LocationDoc['settings'] & { pickupMin?: number };
  delete s.pickupMin;
  doc.settings = s;
  // Locations from before the switch were all listed.
  if (typeof doc.public !== 'boolean') doc.public = true;
  // Gone with named bar and admin accounts: location admins and the shared bar key.
  const old = doc as LocationDoc & { admins?: unknown; barKeyHash?: unknown; barKeyVersion?: unknown };
  delete old.admins;
  delete old.barKeyHash;
  delete old.barKeyVersion;
  return doc;
}

/** The table's lock, unless it has run out. */
export function lockOf(table: Table, now: number): TableLock | undefined {
  return table.lock && (table.lock.until === undefined || table.lock.until > now) ? table.lock : undefined;
}

/** An event holding the table right now (from its setup time to its end). */
export function holdOf(doc: LocationDoc, tableId: Id, now: number): EventHold | undefined {
  return (doc.eventHolds ?? []).find((h) => h.tableIds.includes(tableId) && h.from <= now && now < h.until);
}

/** The next event that will hold the table. */
export function nextHold(doc: LocationDoc, tableId: Id, now: number): EventHold | undefined {
  return (doc.eventHolds ?? [])
    .filter((h) => h.tableIds.includes(tableId) && h.from > now)
    .sort((a, b) => a.from - b.from)[0];
}

/** How events are shown ahead on a table. */
const EVENT_SOON = 3 * 60 * MIN;

/** A booking running until `end` would run into an event. */
function checkBeforeEvent(doc: LocationDoc, tableId: Id, end: number, now: number) {
  const h = nextHold(doc, tableId, now);
  if (h && end > h.from) fail('err_event_soon');
}

export function tableOf(doc: LocationDoc, tableId: Id): Table {
  return doc.tables.find((t) => t.id === tableId) ?? fail('err_not_found', 404);
}

export function runningBooking(doc: LocationDoc, tableId: Id, now: number): Booking | undefined {
  return doc.bookings.find((b) => b.tableId === tableId && isRunning(b, now));
}

export function pendingBooking(doc: LocationDoc, tableId: Id, now: number): Booking | undefined {
  return doc.bookings.find((b) => b.tableId === tableId && isPending(b, now));
}

/** The booking holding the table: the running one, or a request waiting for the bar. */
export function holdingBooking(doc: LocationDoc, tableId: Id, now: number): Booking | undefined {
  return doc.bookings.find((b) => b.tableId === tableId && (isRunning(b, now) || isPending(b, now)));
}

/** Since when the table has been free (only meaningful when it is). */
function freeSince(doc: LocationDoc, table: Table, now: number): number {
  const lockEnded = table.lock?.until !== undefined && table.lock.until <= now ? table.lock.until : 0;
  let t = Math.max(doc.barChangedAt, table.unlockedAt ?? 0, lockEnded);
  for (const h of doc.eventHolds ?? []) if (h.tableIds.includes(table.id) && h.until <= now && h.until > t) t = h.until;
  for (const b of doc.bookings) {
    if (b.tableId !== table.id) continue;
    const e = bookingEnd(b);
    if (e <= now && e > t) t = e;
  }
  return t;
}

const byJoined = (a: QueueEntry, b: QueueEntry) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id);
const queueExpires = (doc: LocationDoc, e: QueueEntry) => e.refreshedAt + doc.settings.queueTtlMin * MIN;

/** The table's queue entries that have not lapsed, in order. */
export function queueOf(doc: LocationDoc, tableId: Id, now: number): QueueEntry[] {
  return doc.queue.filter((e) => e.tableId === tableId && queueExpires(doc, e) > now).sort(byJoined);
}

export interface Offer {
  entry: QueueEntry;
  until: number;
}

/**
 * While a table is free and people are queueing for it, it is offered to them one after the
 * other, each for offerMin minutes. Returns the current offer and the entries whose turn has
 * passed; with no current offer the table is free for anyone.
 */
export function offerState(doc: LocationDoc, table: Table, now: number): { offer?: Offer; lapsed: QueueEntry[] } {
  const lapsed: QueueEntry[] = [];
  if (!doc.barOpen || lockOf(table, now) || holdOf(doc, table.id, now) || !table.active || holdingBooking(doc, table.id, now))
    return { lapsed };
  let start = freeSince(doc, table, now);
  for (const e of doc.queue.filter((q) => q.tableId === table.id).sort(byJoined)) {
    const s = Math.max(start, e.joinedAt);
    const end = Math.min(s + doc.settings.offerMin * MIN, queueExpires(doc, e));
    if (end <= s) {
      lapsed.push(e);
      continue;
    }
    if (now < end) return { offer: { entry: e, until: end }, lapsed };
    lapsed.push(e);
    start = end;
  }
  return { lapsed };
}

export function tableState(doc: LocationDoc, table: Table, now: number): TableState {
  if (!doc.barOpen) return 'closed';
  if (lockOf(table, now) || holdOf(doc, table.id, now)) return 'locked';
  if (runningBooking(doc, table.id, now)) return 'busy';
  if (pendingBooking(doc, table.id, now)) return 'pending';
  return offerState(doc, table, now).offer ? 'offered' : 'free';
}

// ------------------------------------------------------------------ views

/** Photos are for logged-in users; for everyone when the public location allows it. */
export const photosShown = (doc: LocationDoc, loggedIn: boolean) => loggedIn || (doc.public && !!doc.photosPublic);

export function tableView(doc: LocationDoc, table: Table, now: number, viewerId: Id | null, staff = false): TableView {
  const state = tableState(doc, table, now);
  const b = holdingBooking(doc, table.id, now);
  const lock = lockOf(table, now);
  const hold = holdOf(doc, table.id, now);
  const { offer, lapsed } = offerState(doc, table, now);
  const gone = new Set(lapsed.map((e) => e.id));
  const waiting = queueOf(doc, table.id, now).filter((e) => !gone.has(e.id));
  const v: TableView = { id: table.id, name: table.name, state, sport: sportOf(table), queue: waiting.length };
  if (table.model) v.model = table.model;
  if (table.equipment?.length) v.equipment = table.equipment.map((x) => ({ ...x }));
  if (table.note) v.note = table.note;
  if (table.photos?.length && photosShown(doc, staff || !!viewerId)) v.photos = [...table.photos];
  if (lock) {
    v.lockReason = lock.reason;
    v.lockNote = lock.note;
    v.lockUntil = lock.until;
  } else if (hold) {
    v.lockReason = 'event';
    v.lockNote = hold.name;
    v.lockUntil = hold.until;
    v.eventId = hold.eventId;
  }
  const soon = nextHold(doc, table.id, now);
  if (soon && soon.from - now <= EVENT_SOON) v.eventSoon = { eventId: soon.eventId, name: soon.name, at: soon.from };
  if (b) v.endsAt = b.endsAt;
  if (b?.game && viewerId)
    v.game = {
      format: b.game.format,
      booker: b.userName,
      mine: b.userId === viewerId,
      joined: b.game.players.some((p) => p.userId === viewerId),
      players: b.game.players.length,
      inPlay: isRunning(b, now),
    };
  if (offer) v.offerUntil = offer.until;
  if (viewerId) {
    if (b && b.userId === viewerId) v.mine = myBooking(doc, b, now);
    const pos = waiting.findIndex((e) => e.userId === viewerId);
    if (pos >= 0) v.myQueue = { position: pos + 1, offered: offer?.entry.userId === viewerId };
    if (!v.mine) {
      const r = doc.bookings
        .filter((x) => x.tableId === table.id && x.userId === viewerId && statusOf(x) === 'rejected' && bookingEnd(x) > now - SHOW_REJECTED)
        .sort((x, y) => bookingEnd(y) - bookingEnd(x))[0];
      if (r) v.myRejected = { at: bookingEnd(r), reason: r.rejectReason ?? 'other', note: r.rejectNote };
    }
  }
  if (staff) {
    v.qrToken = table.qrToken;
    v.active = table.active;
    v.waiting = waiting.map((e) => e.userName);
    if (b) {
      v.player = b.userName;
      v.bookingId = b.id;
      v.startsAt = b.startsAt;
      v.ball = b.ball;
      if (statusOf(b) === 'pending') {
        v.minutes = b.minutes;
        v.conditionOk = b.conditionOk;
        v.conditionNote = b.conditionNote;
      }
    }
  }
  return v;
}

function myBooking(doc: LocationDoc, b: Booking, now: number): MyBooking {
  const h = nextHold(doc, b.tableId, now);
  const pending =
    statusOf(b) === 'pending'
      ? { token: b.confirmToken ?? '', code: b.confirmCode ?? '', minutes: b.minutes ?? 30, expiresAt: b.endsAt }
      : undefined;
  return {
    pending,
    bookingId: b.id,
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    ball: b.ball,
    extendFrom: b.endsAt - doc.settings.extendWindowMin * MIN,
    maxEndsAt: Math.min(b.startsAt + doc.settings.maxTotalMin * MIN, h?.from ?? Infinity),
    ...(b.joiners?.length ? { joiners: b.joiners.map((j) => j.userName) } : {}),
  };
}

const intentEnd = (i: Intent) => i.at + i.minutes * MIN;

export function locationView(doc: LocationDoc, now: number, viewerId: Id | null, staff = false): LocationView {
  const shown = photosShown(doc, staff || !!viewerId);
  const any = !!doc.photos?.length || doc.tables.some((t) => t.active && t.photos?.length);
  return {
    id: doc.id,
    name: doc.name,
    address: doc.address,
    public: doc.public,
    official: isOfficial(doc),
    barOpen: doc.barOpen,
    ...(doc.hours ? { hours: { days: doc.hours.days, tz: doc.hours.tz, auto: doc.hours.auto, next: hoursAround(doc.hours, now).next } } : {}),
    settings: doc.settings,
    tables: doc.tables.filter((t) => staff || t.active).map((t) => tableView(doc, t, now, viewerId, staff)),
    intents: doc.intents
      .filter((i) => intentEnd(i) > now)
      .sort((a, b) => a.at - b.at)
      .map(
        (i): IntentView => ({
          id: i.id,
          userName: i.userName,
          at: i.at,
          minutes: i.minutes,
          mine: i.userId === viewerId,
          joiners: (i.joiners ?? []).map((j) => j.userName),
          joined: !!viewerId && !!i.joiners?.some((j) => j.userId === viewerId),
        }),
      ),
    photos: shown ? [...(doc.photos ?? [])] : [],
    photosPublic: !!doc.photosPublic,
    photosHidden: !shown && any,
  };
}

export function locationSummary(doc: LocationDoc, now: number, loggedIn = false): LocationSummary {
  const tables = doc.tables.filter((t) => t.active);
  const cover = photosShown(doc, loggedIn) ? doc.photos?.[0] : undefined;
  return {
    id: doc.id,
    slug: doc.slug ?? doc.id,
    name: doc.name,
    address: doc.address,
    public: doc.public,
    barOpen: doc.barOpen,
    tables: tables.length,
    free: tables.filter((t) => tableState(doc, t, now) === 'free').length,
    intents: doc.intents.filter((i) => intentEnd(i) > now).length,
    sports: sportCounts(doc.tables),
    ...(cover ? { cover } : {}),
  };
}

const ballOverdue = (doc: LocationDoc, b: Booking, now: number) =>
  b.ball === 'out' && !isRunning(b, now) && now > bookingEnd(b) + doc.settings.ballGraceMin * MIN;

/** What the user has going on, across all locations. */
export function activityOf(docs: LocationDoc[], userId: Id, now: number): Activity {
  const a: Activity = { overdueBalls: 0 };
  for (const doc of docs) {
    for (const b of doc.bookings) {
      if (b.userId !== userId) continue;
      if (ballOverdue(doc, b, now)) a.overdueBalls++;
      if (isRunning(b, now) || isPending(b, now)) {
        const t = tableOf(doc, b.tableId);
        a.booking = {
          locationId: doc.id,
          locationName: doc.name,
          tableName: t.name,
          qrToken: t.qrToken,
          endsAt: b.endsAt,
          ball: b.ball,
          pending: isPending(b, now),
        };
      }
    }
    for (const t of doc.tables) {
      const v = tableView(doc, t, now, userId);
      if (v.myQueue)
        a.queue = { locationId: doc.id, locationName: doc.name, tableName: t.name, qrToken: t.qrToken, ...v.myQueue };
    }
    const i = doc.intents.find((x) => x.userId === userId && intentEnd(x) > now);
    if (i) a.intent = { locationId: doc.id, locationName: doc.name, id: i.id, at: i.at, minutes: i.minutes };
  }
  return a;
}

/** The bookings the user is in now: their own (asked for or running), and the games they joined. */
export function sessionsOf(docs: LocationDoc[], userId: Id, now: number): NowView[] {
  return docs.flatMap((doc) =>
    doc.bookings.flatMap((b): NowView[] => {
      const own = b.userId === userId;
      const pending = isPending(b, now);
      if (!(own && pending) && !isRunning(b, now)) return [];
      if (!own && !b.game?.players.some((p) => p.userId === userId)) return [];
      const t = tableOf(doc, b.tableId);
      return [{ kind: own ? 'booking' : 'game', locationName: doc.name, qrToken: t.qrToken, tableName: t.name, endsAt: b.endsAt, pending }];
    }),
  );
}

// ------------------------------------------------------------------ player actions

/** Barred at this location by its local admin. */
export const bannedHere = (doc: LocationDoc, userId: Id) => !!doc.bans?.some((b) => b.userId === userId);

/** May this user take or queue for a table at all (here, when a location is given)? */
export function checkPlayer(user: User, activity: Activity, doc?: LocationDoc) {
  if (user.status === 'banned') fail('err_banned', 403);
  if (doc && bannedHere(doc, user.id)) fail('err_banned_here', 403);
  if (!user.verified) fail('err_not_verified', 403);
  if (user.rulesVersion < RULES_VERSION) fail('err_rules', 403);
  if (activity.overdueBalls > 0) fail('err_ball_overdue', 403);
}

function checkTableOpen(doc: LocationDoc, table: Table, now: number) {
  if (!table.active) fail('err_not_found', 404);
  if (!doc.barOpen) fail('err_bar_closed');
  if (lockOf(table, now) || holdOf(doc, table.id, now)) fail('err_table_locked');
}

export interface BookRequest {
  minutes: BookingMinutes;
  conditionOk: boolean;
  conditionNote?: string;
  /** The QR code's secret (random, from the server). */
  token: string;
  /** Makes a random four-digit code; asked again until it differs from the other requests'. */
  newCode: () => string;
  /** A game for the stats, in this format (PLAN.md 16.2). */
  game?: GameFormat;
}

/**
 * The player asks for a free table. The request holds it for confirmMin minutes; the clock
 * starts when the bar approves it (approve).
 */
export function book(doc: LocationDoc, tableId: Id, user: User, activity: Activity, req: BookRequest, now: number, id: Id): Booking {
  const table = tableOf(doc, tableId);
  checkTableOpen(doc, table, now);
  checkPlayer(user, activity, doc);
  const held = holdingBooking(doc, tableId, now);
  if (held) fail(held.userId === user.id ? 'err_has_booking' : isPending(held, now) ? 'err_table_pending' : 'err_table_busy');
  if (activity.booking) fail('err_has_booking');
  const { offer, lapsed } = offerState(doc, table, now);
  if (offer && offer.entry.userId !== user.id) fail('err_table_offered');
  checkBeforeEvent(doc, tableId, now + req.minutes * MIN, now);
  const codes = new Set(doc.bookings.filter((x) => isPending(x, now)).map((x) => x.confirmCode));
  let code = req.newCode();
  for (let i = 0; i < 50 && codes.has(code); i++) code = req.newCode();
  const b: Booking = {
    id,
    tableId,
    userId: user.id,
    userName: user.name,
    status: 'pending',
    startsAt: now,
    endsAt: now + doc.settings.confirmMin * MIN,
    minutes: req.minutes,
    requestedAt: now,
    confirmToken: req.token,
    confirmCode: code,
    conditionOk: req.conditionOk,
    conditionNote: req.conditionNote,
    ball: 'none',
  };
  // A game for the stats (PLAN.md 16.2), and who said they would join the player's plan here.
  if (req.game) b.game = { format: req.game, players: [{ key: `u:${user.id}`, userId: user.id, name: user.name, at: now }] };
  const joiners = doc.intents.find((i) => i.userId === user.id)?.joiners;
  if (joiners?.length) b.joiners = joiners.map((j) => ({ ...j }));
  doc.bookings.push(b);
  // The player's own queue places and plans here are done with; so are the queue places
  // whose turn has passed.
  const drop = new Set(lapsed.map((e) => e.id));
  doc.queue = doc.queue.filter((e) => e.userId !== user.id && !drop.has(e.id));
  doc.intents = doc.intents.filter((i) => i.userId !== user.id);
  return b;
}

export function extend(doc: LocationDoc, tableId: Id, userId: Id, minutes: BookingMinutes, now: number): Booking {
  const b = runningBooking(doc, tableId, now);
  if (!b || b.userId !== userId) return fail('err_not_yours');
  if (!doc.barOpen) fail('err_bar_closed');
  if (now < b.endsAt - doc.settings.extendWindowMin * MIN) fail('err_extend_window');
  if (queueOf(doc, tableId, now).length) fail('err_extend_queue');
  if (b.endsAt + minutes * MIN - b.startsAt > doc.settings.maxTotalMin * MIN) fail('err_extend_max');
  checkBeforeEvent(doc, tableId, b.endsAt + minutes * MIN, now);
  b.endsAt += minutes * MIN;
  return b;
}

/** The player withdraws their request before the bar approves it. */
export function cancelOwn(doc: LocationDoc, tableId: Id, userId: Id, now: number): Booking {
  const b = pendingBooking(doc, tableId, now);
  if (!b || b.userId !== userId) return fail('err_not_yours');
  b.status = 'cancelled';
  b.endedAt = now;
  b.endedBy = 'user';
  delete b.confirmToken;
  return b;
}

/** The player ends their own booking early. */
export function endOwn(doc: LocationDoc, tableId: Id, userId: Id, now: number): Booking {
  const b = runningBooking(doc, tableId, now);
  if (!b || b.userId !== userId) return fail('err_not_yours');
  b.endedAt = now;
  b.endedBy = 'user';
  return b;
}

export function joinQueue(doc: LocationDoc, tableId: Id, user: User, activity: Activity, now: number, id: Id): QueueEntry {
  const table = tableOf(doc, tableId);
  checkTableOpen(doc, table, now);
  checkPlayer(user, activity, doc);
  if (activity.booking) fail('err_has_booking');
  // Places whose turn has passed are gone: whoever comes back joins at the end.
  const lapsed = new Set(offerState(doc, table, now).lapsed.map((e) => e.id));
  doc.queue = doc.queue.filter((e) => !lapsed.has(e.id));
  const mine = doc.queue.find((e) => e.tableId === tableId && e.userId === user.id && queueExpires(doc, e) > now);
  if (mine) {
    mine.refreshedAt = now; // "still here"
    return mine;
  }
  if (activity.queue && activity.queue.locationId !== doc.id) fail('err_in_queue');
  if (!holdingBooking(doc, tableId, now) && !offerState(doc, table, now).offer) fail('err_queue_free');
  doc.queue = doc.queue.filter((e) => e.userId !== user.id);
  const e: QueueEntry = { id, tableId, userId: user.id, userName: user.name, joinedAt: now, refreshedAt: now };
  doc.queue.push(e);
  return e;
}

export function leaveQueue(doc: LocationDoc, userId: Id): boolean {
  const n = doc.queue.length;
  doc.queue = doc.queue.filter((e) => e.userId !== userId);
  return doc.queue.length !== n;
}

export function addIntent(doc: LocationDoc, user: User, at: number, minutes: IntentMinutes, now: number, id: Id): Intent {
  if (user.status === 'banned') fail('err_banned', 403);
  if (bannedHere(doc, user.id)) fail('err_banned_here', 403);
  if (!user.verified) fail('err_not_verified', 403);
  if (user.rulesVersion < RULES_VERSION) fail('err_rules', 403);
  if (!Number.isFinite(at) || at < now - 15 * MIN || at > now + 7 * 24 * 60 * MIN) fail('err_intent_time');
  doc.intents = doc.intents.filter((i) => i.userId !== user.id);
  const i: Intent = { id, userId: user.id, userName: user.name, at, minutes, createdAt: now };
  doc.intents.push(i);
  return i;
}

export function removeIntent(doc: LocationDoc, userId: Id, intentId: Id): boolean {
  const n = doc.intents.length;
  doc.intents = doc.intents.filter((i) => !(i.id === intentId && i.userId === userId));
  return doc.intents.length !== n;
}

// ------------------------------------------------------------------ bar / admin actions

export function bookingOf(doc: LocationDoc, bookingId: Id): Booking {
  return doc.bookings.find((b) => b.id === bookingId) ?? fail('err_not_found', 404);
}

/** The request a scanned QR code stands for. */
export function bookingOfToken(doc: LocationDoc, token: string): Booking {
  return (token && doc.bookings.find((b) => b.confirmToken === token)) || fail('err_bad_confirm');
}

/** A request the bar can still decide on. */
function openRequest(doc: LocationDoc, bookingId: Id, now: number): Booking {
  const b = bookingOf(doc, bookingId);
  if (statusOf(b) !== 'pending' || b.endedAt !== undefined) fail('err_bad_confirm');
  if (!isPending(b, now)) fail('err_request_expired');
  return b;
}

/**
 * The bar approves a request (from its QR code, or with its four-digit code): the clock starts
 * now and the ball is out. The player is checked again (ban, balls not brought back).
 */
export function approve(doc: LocationDoc, bookingId: Id, user: User, activity: Activity, now: number, code?: string): Booking {
  const b = openRequest(doc, bookingId, now);
  if (code !== undefined && code !== b.confirmCode) fail('err_bad_confirm');
  checkTableOpen(doc, tableOf(doc, b.tableId), now);
  checkPlayer(user, activity, doc);
  checkBeforeEvent(doc, b.tableId, now + (b.minutes ?? 30) * MIN, now);
  b.status = 'active';
  b.approvedAt = now;
  b.startsAt = now;
  b.endsAt = now + (b.minutes ?? 30) * MIN;
  b.ball = 'out';
  b.ballOutAt = now;
  delete b.confirmToken;
  delete b.confirmCode;
  return b;
}

/** The bar turns a request down: the table is free again (or offered to the queue). */
export function reject(
  doc: LocationDoc,
  bookingId: Id,
  reason: RejectReason,
  note: string | undefined,
  by: 'bar' | 'admin',
  now: number,
): Booking {
  const b = openRequest(doc, bookingId, now);
  b.status = 'rejected';
  b.rejectReason = reason;
  b.rejectNote = note || undefined;
  b.endedAt = now;
  b.endedBy = by;
  delete b.confirmToken;
  delete b.confirmCode;
  return b;
}

/** Ends what holds a table: the running booking ends, a waiting request is withdrawn. */
function release(b: Booking, by: 'lock' | 'close', now: number) {
  b.endedAt = now;
  b.endedBy = by;
  if (statusOf(b) === 'pending') {
    b.status = 'cancelled';
    delete b.confirmToken;
    delete b.confirmCode;
  }
}

/** Only the way back: the ball leaves the bar when the request is approved. */
export function setBall(doc: LocationDoc, bookingId: Id, ball: 'back' | 'lost', now: number): Booking {
  const b = bookingOf(doc, bookingId);
  if (b.ball !== 'out') fail('err_ball_state');
  if (ball === 'back') b.ballBackAt = now;
  b.ball = ball;
  return b;
}

/** The bar or an admin ends a booking (the player left, did not pick up the ball, …). */
export function staffEnd(doc: LocationDoc, bookingId: Id, by: 'bar' | 'admin', now: number): Booking {
  const b = bookingOf(doc, bookingId);
  if (!isRunning(b, now)) return b;
  b.endedAt = now;
  b.endedBy = by;
  return b;
}

/**
 * Locks a table, until unlocked or for `minutes`: its running booking ends, a waiting request
 * is withdrawn and its queue empties. Returns the ended booking or request.
 */
export function lockTable(
  doc: LocationDoc,
  tableId: Id,
  reason: LockReason,
  note: string | undefined,
  by: string,
  now: number,
  minutes?: number,
): Booking | undefined {
  const t = tableOf(doc, tableId);
  const b = holdingBooking(doc, tableId, now);
  if (b) release(b, 'lock', now);
  doc.queue = doc.queue.filter((e) => e.tableId !== tableId);
  t.lock = { reason, note: note || undefined, at: now, by, until: minutes ? now + minutes * MIN : undefined };
  return b;
}

export function unlockTable(doc: LocationDoc, tableId: Id, now: number) {
  const t = tableOf(doc, tableId);
  delete t.lock;
  t.unlockedAt = now;
}

/** Opens or closes the bar. Closing ends every running booking and request, and empties the queues. */
export function setBarOpen(doc: LocationDoc, open: boolean, now: number): Booking[] {
  if (doc.barOpen === open) return [];
  const ended: Booking[] = [];
  if (!open) {
    for (const b of doc.bookings)
      if (isRunning(b, now) || isPending(b, now)) {
        release(b, 'close', now);
        ended.push(b);
      }
    doc.queue = [];
  }
  doc.barOpen = open;
  doc.barChangedAt = now;
  return ended;
}

/**
 * The opening or closing the hours ask for: the last one in them, unless the bar was opened or
 * closed by hand since. (So closing early, or for a holiday, holds until the next opening.)
 */
export function dueByHours(doc: LocationDoc, now: number): HoursChange | null {
  if (!doc.hours?.auto || doc.deletedAt) return null;
  const { last } = hoursAround(doc.hours, now);
  return last && last.at > doc.hours.since && last.at > doc.barChangedAt && last.open !== doc.barOpen ? last : null;
}

/** When the bar closes by itself, while it is open. */
export function closesAt(doc: LocationDoc, now: number): number | undefined {
  const next = doc.barOpen && doc.hours?.auto ? hoursAround(doc.hours, now).next : undefined;
  return next && !next.open ? next.at : undefined;
}

/** Drops what no longer matters: lapsed queue places, past plans, old finished bookings, run-out locks. */
export function prune(doc: LocationDoc, now: number) {
  for (const t of doc.tables)
    if (t.lock && !lockOf(t, now)) {
      t.unlockedAt = t.lock.until;
      delete t.lock;
    }
  for (const b of doc.bookings)
    if (statusOf(b) === 'pending' && b.confirmToken && !isPending(b, now)) {
      delete b.confirmToken; // a lapsed request's QR code no longer works
      delete b.confirmCode;
    }
  if (doc.eventHolds) doc.eventHolds = doc.eventHolds.filter((h) => h.until > now);
  doc.queue = doc.queue.filter((e) => queueExpires(doc, e) > now);
  doc.intents = doc.intents.filter((i) => intentEnd(i) > now);
  doc.bookings = doc.bookings.filter((b) => isRunning(b, now) || b.ball === 'out' || bookingEnd(b) > now - KEEP_FINISHED);
}
