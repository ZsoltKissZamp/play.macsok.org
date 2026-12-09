// The rules of events (tournaments, club nights…): who may sign up, the waiting list, pairs,
// and the hold an event puts on its tables. Pure functions over an event document; the server
// runs them inside a transaction on that document.
import type { PlayEventParticipantView, PlayEventSummary, PlayEventView } from './api';
import { fail } from './errors';
import {
  EVENT_MODES,
  EVENT_TYPES,
  RULES_VERSION,
  TEAM_FORMS,
  type EventAccess,
  type EventHold,
  type EventMode,
  type EventStatus,
  type EventType,
  type Id,
  type LocationDoc,
  type Participant,
  type PlayEvent,
  type TeamForm,
  type User,
} from './types';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

export const isActive = (p: Participant) => p.status === 'registered' || p.status === 'waitlist';
/** Invited by the organizer and not taken off since: may sign up, and see the event. */
export const isInvited = (p: Participant | undefined) => !!p?.invitedAt && p.status !== 'removed';
const byAt = (a: Participant, b: Participant) => a.at - b.at || a.userId.localeCompare(b.userId);

// ------------------------------------------------------------------ editing

/** What an organizer sets; checked against the location. */
export interface EventInput {
  type: EventType;
  name: string;
  description: string;
  prizes: string;
  fee: string;
  startsAt: number;
  endsAt: number;
  registrationEndsAt: number;
  tableIds: Id[];
  setupMin: number;
  capacity: number | null;
  teamForm: TeamForm;
  mode?: EventMode;
  access: EventAccess;
}

const text = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
const int = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) ? x : NaN);

/** Reads an organizer's form; anything out of range fails with err_event_invalid. */
export function parseEventInput(raw: unknown, loc: LocationDoc): EventInput {
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad = (): never => fail('err_event_invalid');
  if (!EVENT_TYPES.includes(b.type as EventType)) bad();
  const name = text(b.name, 100);
  if (name.length < 2) bad();
  const startsAt = int(b.startsAt);
  const endsAt = int(b.endsAt);
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt || endsAt - startsAt > DAY) bad();
  const registrationEndsAt = b.registrationEndsAt === undefined || b.registrationEndsAt === null ? startsAt : int(b.registrationEndsAt);
  if (!Number.isFinite(registrationEndsAt) || registrationEndsAt > endsAt) bad();
  const active = new Set(loc.tables.filter((t) => t.active).map((t) => t.id));
  if (!Array.isArray(b.tableIds) || !b.tableIds.every((x) => typeof x === 'string' && active.has(x))) bad();
  const setupMin = int(b.setupMin ?? 30);
  if (!(setupMin >= 0 && setupMin <= 180)) bad();
  const capacity = b.capacity === null || b.capacity === undefined ? null : int(b.capacity);
  if (capacity !== null && !(capacity >= 2 && capacity <= 512)) bad();
  if (!TEAM_FORMS.includes(b.teamForm as TeamForm)) bad();
  if (b.mode !== undefined && b.mode !== null && !EVENT_MODES.includes(b.mode as EventMode)) bad();
  if (b.access !== 'open' && b.access !== 'invite') bad();
  return {
    type: b.type as EventType,
    name,
    description: text(b.description, 4000),
    prizes: text(b.prizes, 1000),
    fee: text(b.fee, 200),
    startsAt,
    endsAt,
    registrationEndsAt,
    tableIds: [...new Set(b.tableIds as Id[])],
    setupMin,
    capacity,
    teamForm: b.teamForm as TeamForm,
    mode: (b.mode as EventMode) || undefined,
    // A hidden location's events are by invitation only.
    access: loc.public ? (b.access as EventAccess) : 'invite',
  };
}

/** A new event starts as a draft: only staff see it until it is published. */
export function createEvent(input: EventInput, loc: LocationDoc, organizerId: Id, now: number, id: Id): PlayEvent {
  if (input.endsAt <= now) fail('err_event_invalid');
  return { id, locationId: loc.id, ...input, status: 'draft', organizerId, createdAt: now, updatedAt: now, participants: [] };
}

export function updateEvent(ev: PlayEvent, input: EventInput, now: number): Participant[] {
  if (ev.status === 'finished' || ev.status === 'cancelled') fail('err_event_closed');
  Object.assign(ev, input, { updatedAt: now });
  if (ev.teamForm !== 'doubles') for (const p of ev.participants) delete p.partnerId;
  return promote(ev);
}

const NEXT: Record<EventStatus, EventStatus[]> = {
  draft: ['published', 'cancelled'],
  published: ['finished', 'cancelled', 'draft'],
  finished: [],
  cancelled: [],
};

/**
 * Publish, unpublish (only while nobody signed up), finish (early: the tables are free from
 * now) or cancel.
 */
export function setStatus(ev: PlayEvent, status: EventStatus, now: number) {
  if (!NEXT[ev.status].includes(status)) fail('err_event_closed');
  if (status === 'published' && ev.endsAt <= now) fail('err_event_invalid');
  if (status === 'draft' && ev.participants.some(isActive)) fail('err_event_closed');
  if (status === 'finished' && now < ev.endsAt) ev.endsAt = Math.max(now, ev.startsAt);
  ev.status = status;
  ev.updatedAt = now;
}

// ------------------------------------------------------------------ the tables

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

// ------------------------------------------------------------------ players

const registeredCount = (ev: PlayEvent) => ev.participants.filter((p) => p.status === 'registered').length;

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

/** Signing up is possible: published, before the deadline. (Who may: see register.) */
export const registrationOpen = (ev: PlayEvent, now: number) => ev.status === 'published' && now < ev.registrationEndsAt;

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

function drop(ev: PlayEvent, userId: Id, status: 'left' | 'removed'): Participant[] {
  const p = ev.participants.find(
    (x) => x.userId === userId && (isActive(x) || x.status === 'invited' || (status === 'removed' && x.status !== 'removed')),
  );
  if (!p) return fail('err_not_found', 404);
  p.status = status;
  delete p.partnerId;
  for (const x of ev.participants) if (x.partnerId === userId) delete x.partnerId;
  return promote(ev);
}

/** The player leaves, or declines an invitation (until the start). Returns who moved up from the waiting list. */
export function leave(ev: PlayEvent, userId: Id, now: number): Participant[] {
  if (ev.status !== 'published' || now >= ev.startsAt) fail('err_event_closed');
  return drop(ev, userId, 'left');
}

/** The organizer takes someone off (they cannot sign up again by themselves). */
export function removeParticipant(ev: PlayEvent, userId: Id): Participant[] {
  if (ev.status === 'finished' || ev.status === 'cancelled') fail('err_event_closed');
  return drop(ev, userId, 'removed');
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

// ------------------------------------------------------------------ views

function participantViews(ev: PlayEvent, withInvited: boolean): PlayEventParticipantView[] {
  const active = ev.participants.filter(isActive).sort(byAt);
  const invited = withInvited ? ev.participants.filter((p) => p.status === 'invited').sort(byAt) : [];
  const byId = new Map(active.map((p) => [p.userId, p]));
  let pos = 0;
  const view = (p: Participant): PlayEventParticipantView => {
    const partner = p.partnerId ? byId.get(p.partnerId) : undefined;
    return {
      userId: p.userId,
      name: p.name,
      status: p.status,
      partnerId: partner?.userId,
      partnerName: partner?.name,
      partnerConfirmed: !!partner && partner.partnerId === p.userId,
      position: p.status === 'waitlist' ? ++pos : undefined,
      checkedIn: !!p.checkedInAt,
    };
  };
  return [...active.filter((p) => p.status === 'registered'), ...active.filter((p) => p.status === 'waitlist'), ...invited].map(view);
}

const counts = (ev: PlayEvent) => ({
  registered: registeredCount(ev),
  waitlist: ev.participants.filter((p) => p.status === 'waitlist').length,
});

export function eventSummary(ev: PlayEvent, loc: LocationDoc, viewerId: Id | null): PlayEventSummary {
  const mine = viewerId ? ev.participants.find((p) => p.userId === viewerId) : undefined;
  return {
    id: ev.id,
    locationId: ev.locationId,
    locationName: loc.name,
    type: ev.type,
    name: ev.name,
    startsAt: ev.startsAt,
    endsAt: ev.endsAt,
    status: ev.status,
    access: ev.access,
    capacity: ev.capacity,
    ...counts(ev),
    my: mine && (isActive(mine) || mine.status === 'invited' ? mine.status : undefined),
  };
}

/** `withLink`: the viewer came with the event's invitation link. */
export function eventView(
  ev: PlayEvent,
  loc: LocationDoc,
  viewerId: Id | null,
  canManage: boolean,
  now: number,
  withLink = false,
): PlayEventView {
  const list = participantViews(ev, canManage);
  const mine = viewerId ? ev.participants.find((p) => p.userId === viewerId) : undefined;
  const invitedMe = isInvited(mine) || withLink;
  return {
    id: ev.id,
    locationId: ev.locationId,
    locationName: loc.name,
    locationAddress: loc.address,
    type: ev.type,
    name: ev.name,
    description: ev.description,
    prizes: ev.prizes,
    fee: ev.fee,
    startsAt: ev.startsAt,
    endsAt: ev.endsAt,
    registrationEndsAt: ev.registrationEndsAt,
    tables: ev.tableIds.map((id) => ({ id, name: loc.tables.find((t) => t.id === id)?.name ?? '?' })),
    setupMin: ev.setupMin,
    capacity: ev.capacity,
    teamForm: ev.teamForm,
    mode: ev.mode,
    access: ev.access,
    status: ev.status,
    ...counts(ev),
    registrationOpen: registrationOpen(ev, now) && (ev.access === 'open' || invitedMe) && mine?.status !== 'removed',
    invited: invitedMe,
    // Who is coming is for registered players only, as with intents.
    participants: viewerId ? list : undefined,
    me: viewerId ? participantViews(ev, true).find((p) => p.userId === viewerId) : undefined,
    canManage,
    inviteToken: canManage ? ev.inviteToken : undefined,
  };
}

/** Two events cannot hold the same table at the same time. */
export function checkHoldFree(doc: LocationDoc, h: EventHold) {
  for (const o of doc.eventHolds ?? [])
    if (o.eventId !== h.eventId && o.from < h.until && h.from < o.until && o.tableIds.some((t) => h.tableIds.includes(t)))
      fail('err_event_invalid');
}
