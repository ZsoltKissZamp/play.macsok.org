// What a player is told on their phone while they are not looking at the app: the table they
// queued for is theirs to take, and their booking is about to end. Each is told once; the
// document remembers it.
import type { Id, LocationDoc, Table } from '../types';
import { bookingEnd, isRunning, MIN, offerState } from './state';

/** This long before the end of a booking. */
export const ENDING_SOON = 5 * MIN;

export interface Notice {
  kind: 'offer' | 'ending';
  userId: Id;
  table: Table;
  /** When the offer runs out, or the booking ends. */
  until: number;
}

/** Calls `told` with each notice that is due and not told yet. */
function due(doc: LocationDoc, now: number, told: (n: Notice, mark: () => void) => void) {
  if (doc.deletedAt) return;
  for (const table of doc.tables) {
    const { offer } = offerState(doc, table, now);
    // Offered again (an event or a lock came between): told again.
    if (offer && (offer.entry.toldAt ?? -1) < offer.from)
      told({ kind: 'offer', userId: offer.entry.userId, table, until: offer.until }, () => void (offer.entry.toldAt = now));
  }
  for (const b of doc.bookings) {
    const end = bookingEnd(b);
    // Extended since: told again before the new end. With the ball back there is nothing to do.
    if (!isRunning(b, now) || end - now > ENDING_SOON || b.toldEnd === end || b.ball === 'back') continue;
    const table = doc.tables.find((t) => t.id === b.tableId);
    if (table) told({ kind: 'ending', userId: b.userId, table, until: end }, () => void (b.toldEnd = end));
  }
}

/** Is there anything to tell? Only reads. */
export function noticesDue(doc: LocationDoc, now: number): boolean {
  let any = false;
  due(doc, now, () => void (any = true));
  return any;
}

/** The notices due now, marked as told. */
export function takeNotices(doc: LocationDoc, now: number): Notice[] {
  const out: Notice[] = [];
  due(doc, now, (n, mark) => {
    mark();
    out.push(n);
  });
  return out;
}
