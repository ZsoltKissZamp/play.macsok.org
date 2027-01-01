// A table's state, worked out from the bookings, the queue and the locks.
import type { TableState } from '../api';
import { fail } from '../errors';
import type { Booking, EventHold, Id, Intent, LocationDoc, QueueEntry, Table, TableLock } from '../types';

export const MIN = 60_000;
export const statusOf = (b: Booking) => b.status ?? 'active';
export const bookingEnd = (b: Booking) => b.endedAt ?? b.endsAt;
const isOpen = (b: Booking, now: number) => b.endedAt === undefined && b.endsAt > now;

/** Approved and not over: the clock runs. */
export const isRunning = (b: Booking, now: number) => statusOf(b) === 'active' && isOpen(b, now);

/** Asked for, waiting for the bar, not lapsed. */
export const isPending = (b: Booking, now: number) => statusOf(b) === 'pending' && isOpen(b, now);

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
export const EVENT_SOON = 3 * 60 * MIN;

/** A booking running until `end` would run into an event. */
export function checkBeforeEvent(doc: LocationDoc, tableId: Id, end: number, now: number) {
  const h = nextHold(doc, tableId, now);
  if (h && end > h.from) fail('err_event_soon');
}

export function tableOf(doc: LocationDoc, tableId: Id): Table {
  return doc.tables.find((t) => t.id === tableId) ?? fail('err_not_found', 404);
}

/**
 * Whether the user is in the middle of something at the table: asked for it, plays on it (in the booker's
 * game too), still has its ball, or waits for it. They have to be able to finish, also when nobody new
 * gets in: the table was switched off, or its location hidden.
 */
export function takesPartAt(doc: LocationDoc, tableId: Id, userId: Id | undefined, now: number): boolean {
  if (!userId) return false;
  if (queueOf(doc, tableId, now).some((e) => e.userId === userId)) return true;
  return doc.bookings.some((b) => {
    if (b.tableId !== tableId) return false;
    const held = isRunning(b, now) || isPending(b, now);
    if (b.userId === userId) return held || b.ball === 'out';
    return held && !!b.game?.players.some((p) => p.userId === userId);
  });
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
  let t = Math.max(doc.barChangedAt, table.unlockedAt ?? 0, table.turnsFrom ?? 0, lockEnded);
  for (const h of doc.eventHolds ?? []) if (h.tableIds.includes(table.id) && h.until <= now && h.until > t) t = h.until;
  for (const b of doc.bookings) {
    if (b.tableId !== table.id) continue;
    const e = bookingEnd(b);
    if (e <= now && e > t) t = e;
  }
  return t;
}

const byJoined = (a: QueueEntry, b: QueueEntry) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id);
export const queueExpires = (doc: LocationDoc, e: QueueEntry) => e.refreshedAt + doc.settings.queueTtlMin * MIN;

/** The table's queue entries that have not lapsed, in order. */
export function queueOf(doc: LocationDoc, tableId: Id, now: number): QueueEntry[] {
  return doc.queue.filter((e) => e.tableId === tableId && queueExpires(doc, e) > now).sort(byJoined);
}

export interface Offer {
  entry: QueueEntry;
  from: number;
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
    if (now < end) return { offer: { entry: e, from: s, until: end }, lapsed };
    lapsed.push(e);
    start = end;
  }
  return { lapsed };
}

/**
 * Takes places out of the queues, with those before them whose turn has passed. Their turns are
 * not counted again: whoever's turn it is keeps it as it was, and when the one whose turn it was
 * goes, the next one's starts now.
 */
export function dropFromQueue(doc: LocationDoc, now: number, drop: (e: QueueEntry) => boolean) {
  const gone = new Set(doc.queue.filter(drop));
  for (const table of doc.tables) {
    if (![...gone].some((e) => e.tableId === table.id)) continue;
    const { offer, lapsed } = offerState(doc, table, now);
    lapsed.forEach((e) => gone.add(e));
    if (offer) table.turnsFrom = gone.has(offer.entry) ? now : offer.from;
  }
  doc.queue = doc.queue.filter((e) => !gone.has(e));
}

export function tableState(doc: LocationDoc, table: Table, now: number): TableState {
  if (!doc.barOpen) return 'closed';
  if (lockOf(table, now) || holdOf(doc, table.id, now)) return 'locked';
  if (runningBooking(doc, table.id, now)) return 'busy';
  if (pendingBooking(doc, table.id, now)) return 'pending';
  return offerState(doc, table, now).offer ? 'offered' : 'free';
}

export const intentEnd = (i: Intent) => i.at + i.minutes * MIN;
