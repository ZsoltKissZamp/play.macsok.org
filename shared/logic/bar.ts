// What the bar does: deciding on requests, the ball, locks, opening and closing.
import type { Activity } from '../api';
import { fail } from '../errors';
import { featureOn } from '../location/features';
import { hoursAround, type HoursChange, type OpeningHours } from '../location/hours';
import type { Booking, Id, LocationDoc, LockReason, RejectReason, User } from '../types';
import { checkPlayer, checkTableOpen } from './player';
import { checkBeforeEvent, holdingBooking, isPending, isRunning, lockOf, MIN, statusOf, tableOf } from './state';

export function bookingOf(doc: LocationDoc, bookingId: Id): Booking {
  return doc.bookings.find((b) => b.id === bookingId) ?? fail('err_not_found', 404);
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
 * now and the ball is out. The player is checked again (ban, balls not brought back, and a booking
 * that runs elsewhere: two asked for at the same moment both got through).
 */
export function approve(doc: LocationDoc, bookingId: Id, user: User, activity: Activity, now: number, code?: string): Booking {
  const b = openRequest(doc, bookingId, now);
  if (code !== undefined && code !== b.confirmCode) fail('err_bad_confirm');
  checkTableOpen(doc, tableOf(doc, b.tableId), now);
  checkPlayer(user, activity, doc);
  if (activity.booking && !activity.booking.pending) fail('err_booking_elsewhere', 409);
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

/** Takes an approval back as if it had not been given: `asked`, the request as it was, waits again. */
export function takeBackApproval(doc: LocationDoc, asked: Booking) {
  const i = doc.bookings.findIndex((b) => b.id === asked.id && b.endedAt === undefined);
  if (i >= 0) doc.bookings[i] = asked;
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

/** False when it was not locked: the turns of its queue go on as they were. */
export function unlockTable(doc: LocationDoc, tableId: Id, now: number): boolean {
  const t = tableOf(doc, tableId);
  if (!lockOf(t, now)) return false;
  delete t.lock;
  t.unlockedAt = now;
  return true;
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

/** The opening hours with the days unlike the others, if those are switched on here. */
export function hoursOf(doc: LocationDoc): OpeningHours | undefined {
  if (!doc.hours) return undefined;
  const { days, tz, auto } = doc.hours;
  return { days, tz, auto, ...(doc.hoursExceptions?.length && featureOn(doc, 'hoursExceptions') ? { exceptions: doc.hoursExceptions } : {}) };
}

/**
 * The opening or closing the hours ask for: the last one in them, unless the bar was opened or
 * closed by hand since. (So closing early, or for a holiday, holds until the next opening.)
 */
export function dueByHours(doc: LocationDoc, now: number): HoursChange | null {
  if (!doc.hours?.auto || doc.deletedAt) return null;
  const { last } = hoursAround(hoursOf(doc)!, now);
  return last && last.at > doc.hours.since && last.at > doc.barChangedAt && last.open !== doc.barOpen ? last : null;
}

/** When the bar closes by itself, while it is open. */
export function closesAt(doc: LocationDoc, now: number): number | undefined {
  const next = doc.barOpen && doc.hours?.auto ? hoursAround(hoursOf(doc)!, now).next : undefined;
  return next && !next.open ? next.at : undefined;
}
