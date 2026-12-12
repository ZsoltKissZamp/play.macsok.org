// Small parts the event rules share.
import type { Id, Participant, PlayEvent } from '../types';

export const MIN = 60_000;

export const DAY = 24 * 60 * MIN;
export const isActive = (p: Participant) => p.status === 'registered' || p.status === 'waitlist';
export const isSignedUp = (ev: PlayEvent, userId: Id) => ev.participants.some((p) => p.userId === userId && isActive(p));

/** Invited by the organizer and not taken off since: may sign up, and see the event. */
export const isInvited = (p: Participant | undefined) => !!p?.invitedAt && p.status !== 'removed';

export const byAt = (a: Participant, b: Participant) => a.at - b.at || a.userId.localeCompare(b.userId);

export const registeredCount = (ev: PlayEvent) => ev.participants.filter((p) => p.status === 'registered').length;
export const counts = (ev: PlayEvent) => ({
  registered: registeredCount(ev),
  waitlist: ev.participants.filter((p) => p.status === 'waitlist').length,
});
