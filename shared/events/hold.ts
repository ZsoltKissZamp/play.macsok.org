// The hold an event puts on its tables.
import { Fail } from '../errors';
import { holdOf as heldAt, isPending, isRunning } from '../logic/state';
import type { Booking, EventHold, Id, LocationDoc, PlayEvent } from '../types';
import { MIN } from './common';

/** The hold a published event puts on its tables, from the setup time to its end. At a booking's own the table is the booking's. */
export function holdOf(ev: PlayEvent): EventHold | null {
  if (ev.booking || ev.status !== 'published' || !ev.tableIds.length) return null;
  return { eventId: ev.id, name: ev.name, tableIds: ev.tableIds, from: ev.startsAt - ev.setupMin * MIN, until: ev.endsAt };
}

/**
 * Writes the event's current hold into its location's document. A table it gives back before its time
 * (called off, closed, moved) is free from now on: the queue's turns count from here.
 */
export function applyHold(doc: LocationDoc, ev: PlayEvent, now: number) {
  const h = holdOf(ev);
  const held = doc.tables.filter((t) => heldAt(doc, t.id, now));
  doc.eventHolds = [...(doc.eventHolds ?? []).filter((x) => x.eventId !== ev.id), ...(h ? [h] : [])];
  for (const t of held) if (!heldAt(doc, t.id, now)) t.unlockedAt = now;
}

/** Two events cannot hold the same table at the same time. */
export function checkHoldFree(doc: LocationDoc, h: EventHold) {
  for (const o of doc.eventHolds ?? [])
    if (o.eventId !== h.eventId && o.from < h.until && h.from < o.until && o.tableIds.some((t) => h.tableIds.includes(t)))
      throw new Fail('err_event_table_taken', 400, { name: o.name });
}

/** What is on at the tables of a hold, or asked for there, and would still be when it begins. */
const runInto = (doc: LocationDoc, h: EventHold, now: number): Booking[] =>
  h.until <= now ? [] : doc.bookings.filter((b) => h.tableIds.includes(b.tableId) && b.endsAt > h.from && (isRunning(b, now) || isPending(b, now)));

/** For the organizer, before the event is written: whose table it would take before the end of their booking. */
export function checkNoCuts(doc: LocationDoc, h: EventHold, now: number) {
  const running = runInto(doc, h, now).filter((b) => isRunning(b, now));
  if (!running.length) return;
  const tables = running.map((b) => doc.tables.find((t) => t.id === b.tableId)?.name ?? '?').join(', ');
  throw new Fail('err_event_cuts', 409, { tables, at: Math.max(now, h.from) });
}

/**
 * From its hold on the table is the event's (PLAN.md 24.): a booking that would run into it ends as
 * the hold begins, or now if it has begun. Returns the running ones whose end moved.
 */
export function cutForEvent(doc: LocationDoc, ev: PlayEvent, now: number): Booking[] {
  const h = holdOf(ev);
  if (!h) return [];
  const cut = runInto(doc, h, now);
  const running = cut.filter((b) => isRunning(b, now));
  for (const b of cut) b.endsAt = Math.max(now, h.from);
  return running;
}

/** The events whose hold in the location's document is not what it should be, or has a booking running into it; `events`: this location's. */
export function wrongHolds(doc: LocationDoc, events: PlayEvent[], now: number): Id[] {
  const byEvent = (holds: Array<EventHold | null>) =>
    new Map(holds.flatMap((h) => (h && h.until > now ? [[h.eventId, JSON.stringify([h.name, h.tableIds, h.from, h.until])]] : [])));
  const should = byEvent(events.map(holdOf));
  const is = byEvent(doc.eventHolds ?? []);
  const cuts = new Set((doc.eventHolds ?? []).filter((h) => runInto(doc, h, now).length).map((h) => h.eventId));
  return [...new Set([...should.keys(), ...is.keys()])].filter((id) => should.get(id) !== is.get(id) || cuts.has(id));
}
