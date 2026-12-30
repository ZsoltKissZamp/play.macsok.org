// What a visitor gets to see: a table, a location, one's own activity.
import type { Activity, IntentView, LocationSummary, LocationView, MyBooking, NowView, TableView } from '../api';
import { featuresOf } from '../location/features';
import { dateAt, hoursAround, zoneOf } from '../location/hours';
import { isOfficial } from '../location/official';
import { sportCounts, sportOf } from '../location/tableInfo';
import type { Booking, Id, LocationDoc, Table } from '../types';
import { hoursOf } from './bar';
import {
  bookingEnd,
  EVENT_SOON,
  holdingBooking,
  holdOf,
  intentEnd,
  isPending,
  isRunning,
  lockOf,
  MIN,
  nextHold,
  offerState,
  queueOf,
  statusOf,
  tableOf,
  tableState,
} from './state';

/** How long a rejected request is shown to the player. */
const SHOW_REJECTED = 10 * MIN;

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
  if (!table.active && !staff) v.off = true;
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
        v.conditionImageId = b.conditionImageId;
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

export function locationView(doc: LocationDoc, now: number, viewerId: Id | null, staff = false): LocationView {
  const shown = photosShown(doc, staff || !!viewerId);
  const hours = hoursView(doc, now);
  const any = !!doc.photos?.length || doc.tables.some((t) => t.active && t.photos?.length);
  return {
    id: doc.id,
    name: doc.name,
    address: doc.address,
    tz: zoneOf(doc),
    public: doc.public,
    official: isOfficial(doc),
    barOpen: doc.barOpen,
    ...(hours ? { hours } : {}),
    features: featuresOf(doc),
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

/** The opening hours as shown: without the exceptions already over, and with what comes next. */
function hoursView(doc: LocationDoc, now: number): LocationView['hours'] {
  const h = hoursOf(doc);
  if (!h) return undefined;
  const { exceptions, ...week } = h;
  const today = dateAt(now, h.tz);
  const ahead = exceptions?.filter((x) => x.to >= today);
  return { ...week, ...(ahead?.length ? { exceptions: ahead } : {}), next: hoursAround(h, now).next };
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
      else if (b.ball === 'out' && !isRunning(b, now)) {
        const t = tableOf(doc, b.tableId);
        a.ballDue = { locationName: doc.name, tableName: t.name, sport: sportOf(t) };
      }
      // Two only if they were asked for at the same moment: the running one counts.
      if (isRunning(b, now) || (isPending(b, now) && !a.booking)) {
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
        a.queue = {
          locationId: doc.id,
          locationName: doc.name,
          tableName: t.name,
          qrToken: t.qrToken,
          ...v.myQueue,
          ...(v.myQueue.offered ? { offerUntil: v.offerUntil } : {}),
        };
    }
    const i = doc.intents.find((x) => x.userId === userId && intentEnd(x) > now);
    if (i) a.intent = { locationId: doc.id, locationName: doc.name, id: i.id, at: i.at, tz: zoneOf(doc), minutes: i.minutes };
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
      return [{ kind: own ? 'booking' : 'game', locationName: doc.name, qrToken: t.qrToken, tableName: t.name, endsAt: b.endsAt, tz: zoneOf(doc), pending }];
    }),
  );
}
