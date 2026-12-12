// What is due by the clock, or only once: opening and closing by the opening hours, and names in the
// address for old locations. Nothing runs between requests, so the next request does it.
import { hoursAround } from '../../../shared/location/hours';
import * as L from '../../../shared/logic';
import { freeSlug } from '../../../shared/location/slug';
import type { Booking, EventKind, Id } from '../../../shared/types';
import { MIN } from '../config';
import type { base } from './base';

export function upkeep(ctx: ReturnType<typeof base>) {
  const { storage, now, log, liveLocations, update } = ctx;

  /** When the opening hours may ask for something next; at most a minute ahead. */
  let hoursCheckAt = 0;

  let hoursRun: Promise<void> | null = null;

  /** The bars that open and close by their opening hours (PLAN.md 20.). */
  async function followHours() {
    const t = now();
    let next = t + MIN;
    try {
      for (const d of await liveLocations()) {
        if (!d.hours?.auto) continue;
        next = Math.min(next, hoursAround(L.hoursOf(d)!, t).next?.at ?? next);
        if (!L.dueByHours(d, t)) continue;
        const { doc, result } = await update(d.id, (x) => {
          const due = L.dueByHours(x, t);
          return due ? { due, ended: L.setBarOpen(x, due.open, due.at) } : null;
        });
        if (result) await logBar(doc.id, 'system', result.due.open, result.ended, result.due.at);
      }
    } catch (e) {
      console.error('play: opening hours', e); // again in a minute; the bar can do it by hand
    }
    hoursCheckAt = next;
  }

  const barLog = (open: boolean, ended: Booking[]) => [
    { kind: (open ? 'bar_open' : 'bar_close') as EventKind },
    ...ended.map((x) => ({
      kind: (x.status === 'cancelled' ? 'request_cancel' : 'end') as EventKind,
      tableId: x.tableId,
      userId: x.userId,
      bookingId: x.id,
      data: { reason: 'close' },
    })),
  ];

  async function logBar(locationId: Id, by: Id, open: boolean, ended: Booking[], at: number) {
    for (const e of barLog(open, ended)) await log({ ...e, locationId, by, at });
  }

  /** Those made before locations had a name in the address get theirs: once, at the first request. */
  let slugsDone: Promise<void> | null = null;

  const fillSlugs = async () => {
    const all = (await storage.listLocations()).map((d) => ({ id: d.id, name: d.name, createdAt: d.createdAt, slug: d.slug, oldSlugs: d.oldSlugs }));
    for (const d of all.sort((a, b) => a.createdAt - b.createdAt)) {
      if (d.slug) continue;
      const slug = (d.slug = freeSlug(d.name, all, d.id));
      await storage.updateLocation(d.id, (x) => void (x.slug ??= slug));
    }
  };

  /** What is due, done before a request is answered. */
  async function catchUp() {
    slugsDone ??= fillSlugs().catch((e) => {
      slugsDone = null; // the next request tries again; until then the ids do
      console.error('play: location names', e);
    });
    await slugsDone;
    // Nothing runs between requests: the first one after an opening or a closing does it.
    if (now() >= hoursCheckAt) hoursRun ??= followHours().finally(() => (hoursRun = null));
    await hoursRun;
  }

  /** The opening hours changed: they are looked at again at the next request. */
  const recheckHours = () => {
    hoursCheckAt = 0;
  };

  return { barLog, catchUp, recheckHours };
}
