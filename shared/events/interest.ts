// Announced drafts: people say they are interested, and are signed up when it is published.
import { fail } from '../errors';
import type { Id, Participant, PlayEvent, User } from '../types';
import { register } from './players';

/** At most this many interested in one draft. */
export const MAX_INTERESTED = 500;

/** A draft shown ahead: only an open event's (an invitation-only one stays hidden). */
export function setAnnounced(ev: PlayEvent, on: boolean, now: number) {
  if (ev.status !== 'draft') fail('err_event_closed');
  if (on && ev.access !== 'open') fail('err_event_invalid');
  if (on) ev.announced = true;
  else delete ev.announced;
  ev.updatedAt = now;
}

/** Players may say they are interested: an announced draft of an open event. */
export const interestOpen = (ev: PlayEvent, now: number) => ev.status === 'draft' && !!ev.announced && ev.access === 'open' && now < ev.endsAt;

/** "I'm interested": false if they already were. */
export function addInterest(ev: PlayEvent, user: User, now: number): boolean {
  if (!interestOpen(ev, now)) fail('err_event_closed');
  if (user.status === 'banned') fail('err_banned', 403);
  if (!user.verified) fail('err_not_verified', 403);
  const list = ev.interested ?? [];
  if (list.some((x) => x.userId === user.id)) return false;
  if (list.length >= MAX_INTERESTED) fail('err_interest_full');
  ev.interested = [...list, { userId: user.id, name: user.name, at: now }];
  return true;
}

/** Not interested any more: false if they were not. */
export function removeInterest(ev: PlayEvent, userId: Id): boolean {
  if (ev.status !== 'draft') fail('err_event_closed');
  const list = ev.interested ?? [];
  if (!list.some((x) => x.userId === userId)) return false;
  ev.interested = list.filter((x) => x.userId !== userId);
  if (!ev.interested.length) delete ev.interested;
  return true;
}

/**
 * Just published: the interested are signed up, in the order they said so (beyond the limit:
 * the waiting list). Those who cannot be (rules not accepted, banned at the location, …) are
 * left to sign up themselves. The list of the interested is done with.
 */
export function signUpInterested(
  ev: PlayEvent,
  users: Map<Id, User>,
  now: number,
  barred: (userId: Id) => boolean,
): { joined: Participant[]; skipped: Id[] } {
  const joined: Participant[] = [];
  const skipped: Id[] = [];
  for (const x of [...(ev.interested ?? [])].sort((a, b) => a.at - b.at)) {
    const u = users.get(x.userId);
    if (!u) continue;
    if (barred(u.id)) {
      skipped.push(u.id);
      continue;
    }
    try {
      joined.push(register(ev, u, now));
    } catch {
      skipped.push(u.id);
    }
  }
  delete ev.interested;
  delete ev.announced;
  return { joined, skipped };
}
