// The hold an event puts on its tables.
import { Fail } from '../errors';
import type { EventHold, Id, LocationDoc, PlayEvent } from '../types';
import { MIN } from './common';

/** The hold a published event puts on its tables, from the setup time to its end. At a booking's own the table is the booking's. */
export function holdOf(ev: PlayEvent): EventHold | null {
  if (ev.booking || ev.status !== 'published' || !ev.tableIds.length) return null;
  return { eventId: ev.id, name: ev.name, tableIds: ev.tableIds, from: ev.startsAt - ev.setupMin * MIN, until: ev.endsAt };
}

/** Writes the event's current hold into its location's document. */
export function applyHold(doc: LocationDoc, ev: PlayEvent) {
  const h = holdOf(ev);
  doc.eventHolds = [...(doc.eventHolds ?? []).filter((x) => x.eventId !== ev.id), ...(h ? [h] : [])];
}

/** Two events cannot hold the same table at the same time. */
export function checkHoldFree(doc: LocationDoc, h: EventHold) {
  for (const o of doc.eventHolds ?? [])
    if (o.eventId !== h.eventId && o.from < h.until && h.from < o.until && o.tableIds.some((t) => h.tableIds.includes(t)))
      throw new Fail('err_event_table_taken', 400, { name: o.name });
}

/** The events whose hold in the location's document is not what it should be; `events`: this location's. */
export function wrongHolds(doc: LocationDoc, events: PlayEvent[], now: number): Id[] {
  const byEvent = (holds: Array<EventHold | null>) =>
    new Map(holds.flatMap((h) => (h && h.until > now ? [[h.eventId, JSON.stringify([h.name, h.tableIds, h.from, h.until])]] : [])));
  const should = byEvent(events.map(holdOf));
  const is = byEvent(doc.eventHolds ?? []);
  return [...new Set([...should.keys(), ...is.keys()])].filter((id) => should.get(id) !== is.get(id));
}
