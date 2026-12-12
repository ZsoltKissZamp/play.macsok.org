// The hold an event puts on its tables.
import { Fail } from '../errors';
import type { EventHold, LocationDoc, PlayEvent } from '../types';
import { MIN } from './common';

/** The hold a published event puts on its tables, from the setup time to its end. */
export function holdOf(ev: PlayEvent): EventHold | null {
  if (ev.status !== 'published' || !ev.tableIds.length) return null;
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
