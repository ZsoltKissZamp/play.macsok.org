// What a player does: booking, more time, the queue, plans to come.
import type { Activity } from '../api';
import { fail } from '../errors';
import {
  type Booking,
  type BookingMinutes,
  type GameFormat,
  type Id,
  type Intent,
  type IntentMinutes,
  type LocationDoc,
  type QueueEntry,
  RULES_VERSION,
  type Table,
  type User,
} from '../types';
import {
  checkBeforeEvent,
  dropFromQueue,
  holdingBooking,
  holdOf,
  isPending,
  lockOf,
  MIN,
  offerState,
  pendingBooking,
  queueExpires,
  queueOf,
  runningBooking,
  tableOf,
} from './state';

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

export function checkTableOpen(doc: LocationDoc, table: Table, now: number) {
  if (!table.active) fail('err_not_found', 404);
  if (!doc.barOpen) fail('err_bar_closed');
  if (lockOf(table, now) || holdOf(doc, table.id, now)) fail('err_table_locked');
}

export interface BookRequest {
  minutes: BookingMinutes;
  conditionOk: boolean;
  conditionNote?: string;
  conditionImageId?: Id;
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
    ...(req.conditionImageId ? { conditionImageId: req.conditionImageId } : {}),
    ball: 'none',
  };
  // A game for the stats (PLAN.md 16.2), and who said they would join the player's plan here.
  if (req.game) b.game = { format: req.game, players: [{ key: `u:${user.id}`, userId: user.id, name: user.name, at: now }] };
  const joiners = doc.intents.find((i) => i.userId === user.id)?.joiners;
  if (joiners?.length) b.joiners = joiners.map((j) => ({ ...j }));
  // The player's own queue places and plans here are done with; so are the queue places
  // whose turn has passed.
  const drop = new Set(lapsed.map((e) => e.id));
  dropFromQueue(doc, now, (e) => e.userId === user.id || drop.has(e.id));
  doc.bookings.push(b);
  doc.intents = doc.intents.filter((i) => i.userId !== user.id);
  return b;
}

export function extend(doc: LocationDoc, tableId: Id, userId: Id, minutes: BookingMinutes, now: number): Booking {
  const b = runningBooking(doc, tableId, now);
  if (!b || b.userId !== userId) return fail('err_not_yours');
  if (!doc.barOpen) fail('err_bar_closed');
  if (!tableOf(doc, tableId).active) fail('err_table_off');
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
  const { offer, lapsed } = offerState(doc, table, now);
  const past = new Set(lapsed.map((e) => e.id));
  const mine = doc.queue.find((e) => !past.has(e.id) && e.tableId === tableId && e.userId === user.id && queueExpires(doc, e) > now);
  if (mine) {
    mine.refreshedAt = now; // "still here"
    return mine;
  }
  if (activity.queue && activity.queue.locationId !== doc.id) fail('err_in_queue');
  if (!holdingBooking(doc, tableId, now) && !offer) fail('err_queue_free');
  dropFromQueue(doc, now, (e) => e.userId === user.id || past.has(e.id));
  const e: QueueEntry = { id, tableId, userId: user.id, userName: user.name, joinedAt: now, refreshedAt: now };
  doc.queue.push(e);
  return e;
}

export function leaveQueue(doc: LocationDoc, userId: Id, now: number): boolean {
  const n = doc.queue.length;
  dropFromQueue(doc, now, (e) => e.userId === userId);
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
