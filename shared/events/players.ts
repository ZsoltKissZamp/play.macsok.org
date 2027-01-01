// Who takes part: sign-up, the waiting list, invitations, pairs, check-in, walk-ins.
import { fail } from '../errors';
import { CHECKIN_MIN, type Id, type Participant, type PlayEvent, RULES_VERSION, type User } from '../types';
import { byAt, DAY, isActive, isInvited, MIN, registeredCount } from './common';


/** Moves people up from the waiting list while there is room. Returns who moved up. */
export function promote(ev: PlayEvent): Participant[] {
  const up: Participant[] = [];
  const waiting = ev.participants.filter((p) => p.status === 'waitlist').sort(byAt);
  for (const p of waiting) {
    if (ev.capacity !== null && registeredCount(ev) >= ev.capacity) break;
    p.status = 'registered';
    up.push(p);
  }
  return up;
}

/** Signing up is possible: published, before the deadline, or the end if late players are welcome. (Who may: see register.) */
export const registrationOpen = (ev: PlayEvent, now: number) =>
  ev.status === 'published' && now < (ev.lateSignup ? ev.endsAt : ev.registrationEndsAt);

/**
 * A player signs up: in, or on the waiting list when the event is full. An invitation-only
 * event takes the invited, and those who came with its invitation link (`withLink`).
 */
export function register(ev: PlayEvent, user: User, now: number, withLink = false): Participant {
  if (!registrationOpen(ev, now)) fail('err_event_closed');
  if (user.status === 'banned') fail('err_banned', 403);
  if (!user.verified) fail('err_not_verified', 403);
  if (user.rulesVersion < RULES_VERSION) fail('err_rules', 403);
  const old = ev.participants.find((p) => p.userId === user.id);
  if (old && isActive(old)) fail('err_event_joined');
  // Taken off by the organizer: not back on their own (only when invited again).
  if (old?.status === 'removed') fail('err_forbidden', 403);
  if (ev.access !== 'open' && !isInvited(old) && !withLink) fail('err_forbidden', 403);
  const status = ev.capacity === null || registeredCount(ev) < ev.capacity ? 'registered' : 'waitlist';
  const p: Participant = { userId: user.id, name: user.name, status, at: now, invitedAt: old?.invitedAt, invitedBy: old?.invitedBy };
  if (!p.invitedAt) delete p.invitedAt;
  if (!p.invitedBy) delete p.invitedBy;
  ev.participants = [...ev.participants.filter((x) => x.userId !== user.id), p];
  return p;
}

function drop(ev: PlayEvent, userId: Id, status: 'left' | 'removed', now?: number): Participant[] {
  const p = ev.participants.find(
    (x) => x.userId === userId && (isActive(x) || x.status === 'invited' || (status === 'removed' && x.status !== 'removed')),
  );
  if (!p) return fail('err_not_found', 404);
  if (p.status === 'registered' || p.status === 'waitlist' || p.status === 'invited') p.leftFrom = p.status;
  if (now !== undefined) p.leftAt = now;
  p.status = status;
  delete p.partnerId;
  for (const x of ev.participants) if (x.partnerId === userId) delete x.partnerId;
  return promote(ev);
}

/** The player leaves, or declines an invitation (until the start). Returns who moved up from the waiting list. */
export function leave(ev: PlayEvent, userId: Id, now: number): Participant[] {
  if (ev.status !== 'published' || now >= ev.startsAt) fail('err_event_closed');
  return drop(ev, userId, 'left', now);
}

/** The organizer takes someone off (they cannot sign up again by themselves). */
export function removeParticipant(ev: PlayEvent, userId: Id, now?: number): Participant[] {
  if (ev.status === 'finished' || ev.status === 'cancelled') fail('err_event_closed');
  return drop(ev, userId, 'removed', now);
}

/**
 * The organizer invites a registered user. Returns false when they are already on the list
 * (nothing to send). Inviting someone taken off lets them back.
 */
export function invite(ev: PlayEvent, user: User, by: Id, now: number): boolean {
  if (ev.status !== 'published' || now >= ev.endsAt) fail('err_event_closed');
  if (user.status === 'banned') fail('err_banned', 403);
  const old = ev.participants.find((p) => p.userId === user.id);
  if (old && (isActive(old) || old.status === 'invited')) return false;
  const p: Participant = { userId: user.id, name: user.name, status: 'invited', at: now, invitedAt: now, invitedBy: by };
  ev.participants = [...ev.participants.filter((x) => x.userId !== user.id), p];
  return true;
}

/** Reminders go out once, within a day before the start. */
export const reminderDue = (ev: PlayEvent, now: number) =>
  ev.status === 'published' && !ev.remindedAt && now < ev.startsAt && ev.startsAt - now <= DAY;

/** Names (or, with null, clears) a partner for a doubles event; confirmed once both name each other. */
export function setPartner(ev: PlayEvent, userId: Id, partnerId: Id | null) {
  if (ev.teamForm !== 'doubles' || ev.status !== 'published') fail('err_partner');
  const me = ev.participants.find((p) => p.userId === userId && isActive(p));
  if (!me) return fail('err_not_found', 404);
  if (partnerId === null) {
    delete me.partnerId;
    return;
  }
  const other = ev.participants.find((p) => p.userId === partnerId && isActive(p));
  if (!other || other.userId === userId) fail('err_partner');
  me.partnerId = partnerId;
}

/** Players say "I am here" from CHECKIN_MIN minutes before the start until the end. */
export const checkInOpen = (ev: PlayEvent, now: number) =>
  ev.status === 'published' && now >= ev.startsAt - CHECKIN_MIN * MIN && now < ev.endsAt;

/** Checks a player in (or, for the organizer, out). Players only in the window; staff any time. */
export function checkIn(ev: PlayEvent, userId: Id, now: number, staff: boolean, on = true): Participant {
  if (ev.status !== 'published' || (!staff && !checkInOpen(ev, now))) fail('err_event_closed');
  const p = ev.participants.find((x) => x.userId === userId && isActive(x));
  if (!p) return fail('err_not_found', 404);
  if (on) p.checkedInAt ??= now;
  else delete p.checkedInAt;
  return p;
}

/**
 * Someone turned up without signing up (a registered user): the organizer puts them in and
 * checks them in, even over the limit and from the waiting list.
 */
export function addWalkIn(ev: PlayEvent, user: User, now: number): Participant {
  if (ev.status !== 'published' || now >= ev.endsAt) fail('err_event_closed');
  if (user.status === 'banned') fail('err_banned', 403);
  const old = ev.participants.find((p) => p.userId === user.id);
  if (old && isActive(old)) {
    old.status = 'registered';
    old.checkedInAt ??= now;
    return old;
  }
  const p: Participant = { userId: user.id, name: user.name, status: 'registered', at: now, checkedInAt: now };
  if (old?.invitedAt) Object.assign(p, { invitedAt: old.invitedAt, invitedBy: old.invitedBy });
  ev.participants = [...ev.participants.filter((x) => x.userId !== user.id), p];
  return p;
}
