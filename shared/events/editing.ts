// Making and changing an event, and its way from draft to finished.
import { fail } from '../errors';
import { checkEventForm, EVENT_FIELDS, openEnd } from './eventForm';
import {
  EVENT_MODES,
  EVENT_TYPES,
  type EventAccess,
  type EventMode,
  type EventStatus,
  type EventType,
  type Id,
  type LocationDoc,
  type Participant,
  type PlayEvent,
  TEAM_FORMS,
  type TeamForm,
} from '../types';
import { DAY, isActive } from './common';
import { promote } from './players';

/** What an organizer sets; checked against the location. */
export interface EventInput {
  type: EventType;
  name: string;
  description: string;
  prizes: string;
  fee: string;
  startsAt: number;
  endsAt: number;
  /** No end given: endsAt is the latest one (shared/events/eventForm OPEN_END_MS). */
  endOpen?: true;
  registrationEndsAt: number;
  lateSignup?: boolean;
  inStats?: boolean;
  tableChoice?: boolean;
  tableIds: Id[];
  setupMin: number;
  capacity: number | null;
  teamForm: TeamForm;
  mode?: EventMode;
  access: EventAccess;
}

export const text = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
const int = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) ? x : NaN);

/** Reads an organizer's form; fails with the first field's own mistake, or err_event_invalid. */
export function parseEventInput(raw: unknown, loc: LocationDoc): EventInput {
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad = (): never => fail('err_event_invalid');
  if (!EVENT_TYPES.includes(b.type as EventType)) bad();
  const name = text(b.name, 100);
  const startsAt = int(b.startsAt);
  // Not given: it lasts until it is closed.
  const endsAt = b.endsAt === undefined || b.endsAt === null ? null : int(b.endsAt);
  // Not given: until the start; with no end either, until it is closed.
  const registrationEndsAt =
    b.registrationEndsAt === undefined || b.registrationEndsAt === null ? (endsAt === null ? openEnd(startsAt) : startsAt) : int(b.registrationEndsAt);
  const capacity = b.capacity === null || b.capacity === undefined ? null : int(b.capacity);
  const wrong = checkEventForm({ name, startsAt, endsAt, registrationEndsAt, capacity }, !!loc.public);
  for (const k of EVENT_FIELDS) if (wrong[k]) fail(wrong[k]!);
  const active = new Set(loc.tables.filter((t) => t.active).map((t) => t.id));
  if (!Array.isArray(b.tableIds) || !b.tableIds.every((x) => typeof x === 'string' && active.has(x))) bad();
  const setupMin = int(b.setupMin ?? 30);
  if (!(setupMin >= 0 && setupMin <= 180)) bad();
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
    endsAt: endsAt ?? openEnd(startsAt),
    ...(endsAt === null ? { endOpen: true as const } : {}),
    registrationEndsAt,
    // Not sent by a form opened before this field existed: what is set stays.
    ...(typeof b.lateSignup === 'boolean' ? { lateSignup: b.lateSignup } : {}),
    ...(typeof b.inStats === 'boolean' ? { inStats: b.inStats } : {}),
    ...(typeof b.tableChoice === 'boolean' ? { tableChoice: b.tableChoice } : {}),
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
  if (input.endsAt <= now) fail('err_event_past');
  return { id, locationId: loc.id, ...input, status: 'draft', organizerId, createdAt: now, updatedAt: now, participants: [] };
}

/** When the organizers last changed the fields. Sign-ups and the event's state do not count: they lose nobody's work. */
export const editedAtOf = (ev: PlayEvent) => ev.editedAt ?? ev.createdAt;

/** `seen`: the editedAt of the form that is saved; without it, it is written over whatever is there. */
export function updateEvent(ev: PlayEvent, input: EventInput, now: number, seen?: number): Participant[] {
  if (ev.status === 'finished' || ev.status === 'cancelled') fail('err_event_closed');
  if (seen !== undefined && seen !== editedAtOf(ev)) fail('err_event_changed', 409);
  // Put off after the reminder went out: there is another one before the new time.
  if (input.startsAt !== ev.startsAt && input.startsAt - now > DAY) delete ev.remindedAt;
  Object.assign(ev, input, { updatedAt: now, editedAt: Math.max(now, editedAtOf(ev) + 1) });
  if (!input.endOpen) delete ev.endOpen;
  if (ev.teamForm !== 'doubles') for (const p of ev.participants) delete p.partnerId;
  // Invitation only: not shown ahead, nobody to sign up from interest.
  if (ev.access !== 'open') {
    delete ev.announced;
    delete ev.interested;
  }
  return promote(ev);
}

const NEXT: Record<EventStatus, EventStatus[]> = {
  draft: ['published', 'cancelled'],
  published: ['finished', 'cancelled', 'draft'],
  finished: [],
  // A cancel by mistake can be undone while the event is still ahead: the same event, link and QR.
  cancelled: ['published'],
};

/**
 * Publish, unpublish (only while nobody signed up), finish (early: the tables are free from
 * now), cancel, or reopen a cancelled event (published again, if it has not ended).
 */
export function setStatus(ev: PlayEvent, status: EventStatus, now: number) {
  if (!NEXT[ev.status].includes(status)) fail('err_event_closed');
  if (status === 'published' && ev.endsAt <= now) fail('err_event_past');
  if (status === 'draft' && ev.participants.some(isActive)) fail('err_event_closed');
  if (status === 'finished') {
    // Closing it is its end (with no end given, this is the time it gets).
    if (now < ev.endsAt) ev.endsAt = Math.max(now, ev.startsAt);
    delete ev.endOpen;
  }
  ev.status = status;
  ev.updatedAt = now;
}
