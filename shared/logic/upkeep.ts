// Keeping a location's document in order: old ones brought up to date, what is over removed.
import { DEFAULT_SETTINGS, type LocationDoc } from '../types';
import { bookingEnd, dropFromQueue, intentEnd, isPending, isRunning, lockOf, MIN, queueExpires, statusOf } from './state';

/** Finished bookings stay in the document this long (the log keeps them for good). */
const KEEP_FINISHED = 12 * 60 * MIN;

/** Fills in what documents written by older versions lack. */
export function upgradeDoc(doc: LocationDoc): LocationDoc {
  const s = { ...DEFAULT_SETTINGS, ...doc.settings } as LocationDoc['settings'] & { pickupMin?: number };
  delete s.pickupMin;
  doc.settings = s;
  // Locations from before the switch were all listed.
  if (typeof doc.public !== 'boolean') doc.public = true;
  // Gone with named bar and admin accounts: location admins and the shared bar key.
  const old = doc as LocationDoc & { admins?: unknown; barKeyHash?: unknown; barKeyVersion?: unknown };
  delete old.admins;
  delete old.barKeyHash;
  delete old.barKeyVersion;
  return doc;
}

/** Drops the holds that are over. Their tables remember when they became free: the queue's turns count from then. */
function dropPastHolds(doc: LocationDoc, now: number) {
  if (!doc.eventHolds) return;
  for (const h of doc.eventHolds.filter((x) => x.until <= now))
    for (const t of doc.tables) if (h.tableIds.includes(t.id)) t.unlockedAt = Math.max(t.unlockedAt ?? 0, h.until);
  doc.eventHolds = doc.eventHolds.filter((h) => h.until > now);
}

/** Drops what no longer matters: lapsed queue places, past plans, old finished bookings, run-out locks. */
export function prune(doc: LocationDoc, now: number) {
  for (const t of doc.tables)
    if (t.lock && !lockOf(t, now)) {
      t.unlockedAt = t.lock.until;
      delete t.lock;
    }
  for (const b of doc.bookings)
    if (statusOf(b) === 'pending' && b.confirmToken && !isPending(b, now)) {
      delete b.confirmToken; // a lapsed request's QR code no longer works
      delete b.confirmCode;
    }
  dropPastHolds(doc, now);
  dropFromQueue(doc, now, (e) => queueExpires(doc, e) <= now);
  doc.intents = doc.intents.filter((i) => intentEnd(i) > now);
  doc.bookings = doc.bookings.filter((b) => isRunning(b, now) || b.ball === 'out' || bookingEnd(b) > now - KEEP_FINISHED);
}
