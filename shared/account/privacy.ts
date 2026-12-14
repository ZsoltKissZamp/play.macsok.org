// A user deletes their account: their name goes from everything that keeps a copy of it (the
// bookings of the last days, queues, plans, events and their tournaments), so nothing points
// at them any more. The log keeps only the bare id until the retention period ends.
import { isPending, isRunning } from '../logic';
import type { Booking, Id, LocationDoc, PlayEvent } from '../types';

/** What stands in place of a deleted user's name. */
export const DELETED_NAME = '—';

/** A booking, its ball, or a request that has to be settled first (the bar needs the player). */
export const blocksDeletion = (b: Booking, now: number) => b.ball === 'out' || isRunning(b, now) || isPending(b, now);

/** Takes the user out of a location's queue and plans, and their name off its bookings. */
export function anonymizeLocation(doc: LocationDoc, userId: Id): boolean {
  let changed = false;
  for (const b of doc.bookings)
    if (b.userId === userId && b.userName !== DELETED_NAME) {
      b.userName = DELETED_NAME;
      changed = true;
    }
  // Joined someone's plan or game (PLAN.md 16.): out of it.
  for (const b of doc.bookings) {
    if (b.joiners?.some((j) => j.userId === userId)) {
      b.joiners = b.joiners.filter((j) => j.userId !== userId);
      changed = true;
    }
    for (const p of b.game?.players ?? [])
      if (p.userId === userId && p.name !== DELETED_NAME) {
        p.name = DELETED_NAME;
        changed = true;
      }
  }
  for (const i of doc.intents)
    if (i.joiners?.some((j) => j.userId === userId)) {
      i.joiners = i.joiners.filter((j) => j.userId !== userId);
      changed = true;
    }
  const q = doc.queue.length;
  const i = doc.intents.length;
  doc.queue = doc.queue.filter((e) => e.userId !== userId);
  doc.intents = doc.intents.filter((e) => e.userId !== userId);
  if (doc.visitors && userId in doc.visitors) {
    delete doc.visitors[userId];
    changed = true;
  }
  const bans = doc.bans?.length ?? 0;
  if (bans) doc.bans = doc.bans!.filter((b) => b.userId !== userId);
  return changed || q !== doc.queue.length || i !== doc.intents.length || bans !== (doc.bans?.length ?? 0);
}

/** A pair's name, with one of the two taken out. Their names stand in the order of their ids. */
function withoutName(p: { name: string; playerIds: Id[] }, userId: Id, names: string[]): string {
  const parts = p.name.split(' / ');
  if (parts.length === p.playerIds.length) return parts.map((x, i) => (p.playerIds[i] === userId ? DELETED_NAME : x)).join(' / ');
  // Someone has a "/" in their own name: what is known of theirs goes.
  return names.filter(Boolean).reduce((x, n) => x.split(n).join(DELETED_NAME), p.name);
}

/**
 * Their name off an event: the list, the tournaments (a pair's name has it as a part, "A / B"),
 * and the results they entered. The results themselves stay (they belong to the others too).
 */
export function anonymizeEvent(ev: PlayEvent, userId: Id, oldName: string): boolean {
  let changed = false;
  // The name on the list is the one they had when they signed up: pairs were named from it.
  const names = [oldName, ...ev.participants.filter((p) => p.userId === userId).map((p) => p.name)].sort((a, b) => b.length - a.length);
  for (const p of ev.participants)
    if (p.userId === userId) {
      p.name = DELETED_NAME;
      delete p.partnerId;
      changed = true;
    }
  for (const p of ev.participants)
    if (p.partnerId === userId) {
      delete p.partnerId;
      changed = true;
    }
  for (const t of ev.tournaments ?? [])
    for (const p of t.participants) {
      if (!p.playerIds.includes(userId)) continue;
      p.name = p.playerIds.length === 1 ? DELETED_NAME : withoutName(p, userId, names);
      changed = true;
    }
  for (const r of ev.matchReports ?? [])
    if (r.userId === userId) {
      r.name = DELETED_NAME;
      changed = true;
    }
  if (ev.breaks?.some((b) => b.userId === userId)) {
    ev.breaks = ev.breaks.filter((b) => b.userId !== userId);
    changed = true;
  }
  // Interest in a draft: simply gone.
  if (ev.interested?.some((x) => x.userId === userId)) {
    ev.interested = ev.interested.filter((x) => x.userId !== userId);
    if (!ev.interested.length) delete ev.interested;
    changed = true;
  }
  return changed;
}
