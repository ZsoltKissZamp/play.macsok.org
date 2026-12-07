// The rules of the place: who may take, extend, queue for a table. Pure functions over a
// location document; the server runs them inside a transaction on that document.
//
// Nothing here is scheduled: a table's state (free / busy / offered to someone in the queue)
// is worked out from the bookings and the queue every time it is read.
import type { Activity, IntentView, LocationSummary, LocationView, MyBooking, TableState, TableView } from './api';
import { fail } from './errors';
import {
  RULES_VERSION,
  type BallState,
  type Booking,
  type BookingMinutes,
  type Id,
  type Intent,
  type IntentMinutes,
  type LocationDoc,
  type LockReason,
  type QueueEntry,
  type Table,
  type User,
} from './types';

export const MIN = 60_000;
/** Finished bookings stay in the document this long (the log keeps them for good). */
const KEEP_FINISHED = 12 * 60 * MIN;

export const bookingEnd = (b: Booking) => b.endedAt ?? b.endsAt;
export const isRunning = (b: Booking, now: number) => b.endedAt === undefined && b.endsAt > now;

export function tableOf(doc: LocationDoc, tableId: Id): Table {
  return doc.tables.find((t) => t.id === tableId) ?? fail('err_not_found', 404);
}

export function runningBooking(doc: LocationDoc, tableId: Id, now: number): Booking | undefined {
  return doc.bookings.find((b) => b.tableId === tableId && isRunning(b, now));
}

/** Since when the table has been free (only meaningful when it is). */
function freeSince(doc: LocationDoc, table: Table, now: number): number {
  let t = Math.max(doc.barChangedAt, table.unlockedAt ?? 0);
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
  if (!doc.barOpen || table.lock || !table.active || runningBooking(doc, table.id, now)) return { lapsed };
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
  if (table.lock) return 'locked';
  if (runningBooking(doc, table.id, now)) return 'busy';
  return offerState(doc, table, now).offer ? 'offered' : 'free';
}

// ------------------------------------------------------------------ views

export function tableView(doc: LocationDoc, table: Table, now: number, viewerId: Id | null, staff = false): TableView {
  const state = tableState(doc, table, now);
  const b = runningBooking(doc, table.id, now);
  const { offer, lapsed } = offerState(doc, table, now);
  const gone = new Set(lapsed.map((e) => e.id));
  const waiting = queueOf(doc, table.id, now).filter((e) => !gone.has(e.id));
  const v: TableView = { id: table.id, name: table.name, state, queue: waiting.length };
  if (table.lock) {
    v.lockReason = table.lock.reason;
    v.lockNote = table.lock.note;
  }
  if (b) v.endsAt = b.endsAt;
  if (offer) v.offerUntil = offer.until;
  if (viewerId) {
    if (b && b.userId === viewerId) v.mine = myBooking(doc, b);
    const pos = waiting.findIndex((e) => e.userId === viewerId);
    if (pos >= 0) v.myQueue = { position: pos + 1, offered: offer?.entry.userId === viewerId };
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
      v.pickupLate = b.ball === 'none' && now > b.startsAt + doc.settings.pickupMin * MIN;
    }
  }
  return v;
}

function myBooking(doc: LocationDoc, b: Booking): MyBooking {
  return {
    bookingId: b.id,
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    ball: b.ball,
    extendFrom: b.endsAt - doc.settings.extendWindowMin * MIN,
    maxEndsAt: b.startsAt + doc.settings.maxTotalMin * MIN,
  };
}

const intentEnd = (i: Intent) => i.at + i.minutes * MIN;

export function locationView(doc: LocationDoc, now: number, viewerId: Id | null, staff = false): LocationView {
  return {
    id: doc.id,
    name: doc.name,
    address: doc.address,
    barOpen: doc.barOpen,
    settings: doc.settings,
    tables: doc.tables.filter((t) => staff || t.active).map((t) => tableView(doc, t, now, viewerId, staff)),
    intents: doc.intents
      .filter((i) => intentEnd(i) > now)
      .sort((a, b) => a.at - b.at)
      .map(
        (i): IntentView => ({ id: i.id, userName: i.userName, at: i.at, minutes: i.minutes, mine: i.userId === viewerId }),
      ),
  };
}

export function locationSummary(doc: LocationDoc, now: number): LocationSummary {
  const tables = doc.tables.filter((t) => t.active);
  return {
    id: doc.id,
    name: doc.name,
    address: doc.address,
    barOpen: doc.barOpen,
    tables: tables.length,
    free: tables.filter((t) => tableState(doc, t, now) === 'free').length,
    intents: doc.intents.filter((i) => intentEnd(i) > now).length,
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
      if (isRunning(b, now)) {
        const t = tableOf(doc, b.tableId);
        a.booking = { locationId: doc.id, locationName: doc.name, tableName: t.name, qrToken: t.qrToken, endsAt: b.endsAt, ball: b.ball };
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

// ------------------------------------------------------------------ player actions

/** May this user take or queue for a table at all? */
export function checkPlayer(user: User, activity: Activity) {
  if (user.status === 'banned') fail('err_banned', 403);
  if (!user.verified) fail('err_not_verified', 403);
  if (user.rulesVersion < RULES_VERSION) fail('err_rules', 403);
  if (activity.overdueBalls > 0) fail('err_ball_overdue', 403);
}

function checkTableOpen(doc: LocationDoc, table: Table) {
  if (!table.active) fail('err_not_found', 404);
  if (!doc.barOpen) fail('err_bar_closed');
  if (table.lock) fail('err_table_locked');
}

export function book(
  doc: LocationDoc,
  tableId: Id,
  user: User,
  activity: Activity,
  minutes: BookingMinutes,
  conditionOk: boolean,
  now: number,
  id: Id,
): Booking {
  const table = tableOf(doc, tableId);
  checkTableOpen(doc, table);
  checkPlayer(user, activity);
  const running = runningBooking(doc, tableId, now);
  if (running) fail(running.userId === user.id ? 'err_has_booking' : 'err_table_busy');
  if (activity.booking) fail('err_has_booking');
  const { offer, lapsed } = offerState(doc, table, now);
  if (offer && offer.entry.userId !== user.id) fail('err_table_offered');
  const b: Booking = {
    id,
    tableId,
    userId: user.id,
    userName: user.name,
    startsAt: now,
    endsAt: now + minutes * MIN,
    conditionOk,
    ball: 'none',
  };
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
  b.endsAt += minutes * MIN;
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
  checkTableOpen(doc, table);
  checkPlayer(user, activity);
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
  const running = runningBooking(doc, tableId, now);
  if (!running && !offerState(doc, table, now).offer) fail('err_queue_free');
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

export function setBall(doc: LocationDoc, bookingId: Id, ball: Exclude<BallState, 'none'>, now: number): Booking {
  const b = bookingOf(doc, bookingId);
  if (ball === 'out') {
    if (b.ball === 'out' || !isRunning(b, now)) fail('err_ball_state');
    b.ballOutAt = now;
  } else {
    if (b.ball !== 'out') fail('err_ball_state');
    b.ballBackAt = now;
  }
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

/** Locks a table: its running booking ends and its queue empties. Returns the ended booking. */
export function lockTable(
  doc: LocationDoc,
  tableId: Id,
  reason: LockReason,
  note: string | undefined,
  by: string,
  now: number,
): Booking | undefined {
  const t = tableOf(doc, tableId);
  const b = runningBooking(doc, tableId, now);
  if (b) {
    b.endedAt = now;
    b.endedBy = 'lock';
  }
  doc.queue = doc.queue.filter((e) => e.tableId !== tableId);
  t.lock = { reason, note: note || undefined, at: now, by };
  return b;
}

export function unlockTable(doc: LocationDoc, tableId: Id, now: number) {
  const t = tableOf(doc, tableId);
  delete t.lock;
  t.unlockedAt = now;
}

/** Opens or closes the bar. Closing ends every running booking and empties the queues. */
export function setBarOpen(doc: LocationDoc, open: boolean, now: number): Booking[] {
  if (doc.barOpen === open) return [];
  const ended: Booking[] = [];
  if (!open) {
    for (const b of doc.bookings)
      if (isRunning(b, now)) {
        b.endedAt = now;
        b.endedBy = 'close';
        ended.push(b);
      }
    doc.queue = [];
  }
  doc.barOpen = open;
  doc.barChangedAt = now;
  return ended;
}

/** Drops what no longer matters: lapsed queue places, past plans, old finished bookings. */
export function prune(doc: LocationDoc, now: number) {
  doc.queue = doc.queue.filter((e) => queueExpires(doc, e) > now);
  doc.intents = doc.intents.filter((i) => intentEnd(i) > now);
  doc.bookings = doc.bookings.filter((b) => isRunning(b, now) || b.ball === 'out' || bookingEnd(b) > now - KEEP_FINISHED);
}
