// The rules of events (tournaments, club nights…): who may sign up, the waiting list, pairs,
// and the hold an event puts on its tables. Pure functions over an event document; the server
// runs them inside a transaction on that document.
import type { NowView, Placing, PlayEventParticipantView, PlayEventSummary, PlayEventView, TournamentSummary } from './api';
import { bracketPlaces, MODES, modeById } from './engine/modes';
import { computeStandings } from './engine/standings';
import { evaluateSets } from './engine/result';
import { canEditMatch, clearResult, createTournament, recordResult, type NewTournamentInput } from './engine/tournament';
import {
  DEFAULT_OPTIONS,
  DEFAULT_SETTINGS,
  type Formation,
  type MatchSettings,
  type ModeId,
  type ModeOptions,
  type SetScore,
  type Tournament,
} from './engine/types';
import type { Rng } from './engine/util';
import { fail, Fail } from './errors';
import { checkEventForm, EVENT_FIELDS } from './eventForm';
import { isOfficial } from './official';
import { queueView } from './playQueue';
import {
  CHECKIN_MIN,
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
  type MatchReport,
  type Participant,
  type PlayEvent,
  type ResultConfirm,
  type TeamForm,
  type User,
} from './types';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

export const isActive = (p: Participant) => p.status === 'registered' || p.status === 'waitlist';
export const isSignedUp = (ev: PlayEvent, userId: Id) => ev.participants.some((p) => p.userId === userId && isActive(p));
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

/** Reads an organizer's form; fails with the first field's own mistake, or err_event_invalid. */
export function parseEventInput(raw: unknown, loc: LocationDoc): EventInput {
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad = (): never => fail('err_event_invalid');
  if (!EVENT_TYPES.includes(b.type as EventType)) bad();
  const name = text(b.name, 100);
  const startsAt = int(b.startsAt);
  const endsAt = int(b.endsAt);
  const registrationEndsAt = b.registrationEndsAt === undefined || b.registrationEndsAt === null ? startsAt : int(b.registrationEndsAt);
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
  if (input.endsAt <= now) fail('err_event_past');
  return { id, locationId: loc.id, ...input, status: 'draft', organizerId, createdAt: now, updatedAt: now, participants: [] };
}

export function updateEvent(ev: PlayEvent, input: EventInput, now: number): Participant[] {
  if (ev.status === 'finished' || ev.status === 'cancelled') fail('err_event_closed');
  Object.assign(ev, input, { updatedAt: now });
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
  if (status === 'finished' && now < ev.endsAt) ev.endsAt = Math.max(now, ev.startsAt);
  ev.status = status;
  ev.updatedAt = now;
}

// ------------------------------------------------------------------ announced drafts (PLAN.md 18)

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

// ------------------------------------------------------------------ the day: check-in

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

// ------------------------------------------------------------------ the day: tournaments

const FORMATIONS: Formation[] = ['single', 'fixed_pairs', 'draw_pairs', 'rotating'];
const between = (x: unknown, lo: number, hi: number, def: number) =>
  typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi ? x : def;

function parseSettings(raw: unknown): MatchSettings {
  const b = (raw ?? {}) as Partial<Record<keyof MatchSettings, unknown>>;
  const d = DEFAULT_SETTINGS;
  return {
    scoring: b.scoring === 'quick' ? 'quick' : 'goals',
    goalsToWin: between(b.goalsToWin, 1, 21, d.goalsToWin),
    winningSets: between(b.winningSets, 1, 5, d.winningSets),
    allowDraw: b.allowDraw === true,
    pointsWin: between(b.pointsWin, 1, 5, d.pointsWin),
    pointsDraw: between(b.pointsDraw, 0, 3, d.pointsDraw),
    rateByes: b.rateByes === true,
  };
}

function parseOptions(raw: unknown): ModeOptions {
  const b = (raw ?? {}) as Partial<Record<keyof ModeOptions, unknown>>;
  const d = DEFAULT_OPTIONS;
  return {
    seeding: b.seeding === 'order' ? 'order' : 'random',
    groups: between(b.groups, 1, 4, d.groups),
    doubleRound: b.doubleRound === true,
    thirdPlace: b.thirdPlace !== false,
    lives: between(b.lives, 1, 10, d.lives),
  };
}

/**
 * The organizer's wizard: players from the event's list (in starting order), tables from the
 * location. The engine checks the rest (sizes, pairs, …).
 */
export function parseTournamentInput(raw: unknown, ev: PlayEvent, loc: LocationDoc): NewTournamentInput {
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad = (): never => fail('err_bad_request');
  if (!MODES.some((m) => m.id === b.mode)) bad();
  if (!FORMATIONS.includes(b.formation as Formation)) bad();
  const people = new Map(ev.participants.filter(isActive).map((p) => [p.userId, p]));
  if (!Array.isArray(b.playerIds) || !b.playerIds.every((x) => typeof x === 'string' && people.has(x))) bad();
  const playerIds = [...new Set(b.playerIds as string[])];
  const pairs = b.pairs === undefined || b.pairs === null ? undefined : b.pairs;
  if (
    pairs !== undefined &&
    !(Array.isArray(pairs) && pairs.every((x) => Array.isArray(x) && x.length === 2 && x.every((y) => playerIds.includes(y))))
  )
    bad();
  const active = new Set(loc.tables.filter((t) => t.active).map((t) => t.id));
  if (!Array.isArray(b.tableIds) || !b.tableIds.every((x) => typeof x === 'string' && active.has(x))) bad();
  const name = text(b.name, 100) || ev.name;
  return {
    name,
    eventId: ev.id,
    mode: b.mode as ModeId,
    formation: b.formation as Formation,
    players: playerIds.map((id) => ({ id, name: people.get(id)!.name, level: null, position: 'any', archived: false, createdAt: 0 })),
    pairs: pairs as Array<[Id, Id]> | undefined,
    tableIds: [...new Set(b.tableIds as string[])],
    settings: parseSettings(b.settings),
    options: parseOptions(b.options),
  };
}

const openForPlay = (ev: PlayEvent) => ev.status === 'published' || ev.status === 'finished' || fail('err_event_closed');

export function addTournament(ev: PlayEvent, input: NewTournamentInput, now: number, rng: Rng = Math.random): Tournament {
  openForPlay(ev);
  const t = createTournament(input, rng, now);
  ev.tournaments = [...(ev.tournaments ?? []), t];
  ev.updatedAt = now;
  return t;
}

export const tournamentOf = (ev: PlayEvent, id: Id): Tournament =>
  ev.tournaments?.find((t) => t.id === id) ?? fail('err_no_tournament', 404);

/** Runs an engine step (result, next round, finish…) on one tournament of the event. */
export function changeTournament(ev: PlayEvent, id: Id, fn: (t: Tournament) => Tournament, now: number): Tournament {
  openForPlay(ev);
  const next = fn(tournamentOf(ev, id));
  ev.tournaments = ev.tournaments!.map((t) => (t.id === id ? next : t));
  ev.updatedAt = now;
  return next;
}

export function removeTournament(ev: PlayEvent, id: Id) {
  tournamentOf(ev, id);
  ev.tournaments = ev.tournaments!.filter((t) => t.id !== id);
  ev.matchReports = (ev.matchReports ?? []).filter((r) => r.tournamentId !== id);
}

// ------------------------------------------------------------------ the day: results

const sameSets = (x: SetScore[], y: SetScore[]) => x.length === y.length && x.every((s, i) => s.a === y[i].a && s.b === y[i].b);

/** The user's side in a match (0 or 1), or null when they do not play in it. */
export function sideOf(t: Tournament, matchId: Id, userId: Id): 0 | 1 | null {
  const m = t.matches.find((x) => x.id === matchId);
  if (!m) return null;
  const mine = new Set(t.participants.filter((p) => p.playerIds.includes(userId)).map((p) => p.id));
  const i = m.sides.findIndex((s) => s.participantIds.some((id) => mine.has(id)));
  return i === 0 || i === 1 ? i : null;
}

export const reportsOf = (ev: PlayEvent, tid: Id, matchId?: Id) =>
  (ev.matchReports ?? []).filter((r) => r.tournamentId === tid && (!matchId || r.matchId === matchId));

/** Both sides entered a result and they differ, and no staff decided yet. */
export function disputedMatches(ev: PlayEvent, tid: Id): Id[] {
  const out = new Set<Id>();
  const byMatch = new Map<Id, MatchReport[]>();
  for (const r of reportsOf(ev, tid)) byMatch.set(r.matchId, [...(byMatch.get(r.matchId) ?? []), r]);
  for (const [id, rs] of byMatch) {
    if (rs.some((r) => r.side === null)) continue;
    const a = rs.filter((r) => r.side === 0).at(-1);
    const b = rs.filter((r) => r.side === 1).at(-1);
    if (a && b && !sameSets(a.sets, b.sets)) out.add(id);
  }
  return [...out];
}

export type ReportOutcome = 'recorded' | 'confirmed' | 'disputed';

/** The event's rule for players' results (both sides by default). */
export const resultConfirmOf = (ev: PlayEvent): ResultConfirm => ev.resultConfirm ?? 'both';

/**
 * Someone enters a match result. Staff: it counts, and settles any dispute. A player (only
 * their own match, while it can be changed), by the event's rule:
 *  both:   the entry waits until the other side enters the same score (then it counts); another
 *          score makes it disputed, for staff. A side may correct its entry until the other answers.
 *  single: the first entry counts, and players cannot change it afterwards.
 */
export function reportResult(
  ev: PlayEvent,
  tid: Id,
  matchId: Id,
  user: { id: Id; name: string },
  sets: SetScore[],
  staff: boolean,
  now: number,
): ReportOutcome {
  openForPlay(ev);
  const t = tournamentOf(ev, tid);
  const m = t.matches.find((x) => x.id === matchId) ?? fail('err_no_match');
  const side = staff ? null : sideOf(t, matchId, user.id);
  if (!staff && side === null) fail('err_not_your_match', 403);
  if (t.status !== 'running' || !canEditMatch(t, m)) fail('err_locked');
  const check = evaluateSets(sets, t.settings);
  if (!check.ok) fail(check.error!.key);
  const others = (ev.matchReports ?? []).filter((r) => !(r.tournamentId === tid && r.matchId === matchId));
  const old = reportsOf(ev, tid, matchId);
  const report: MatchReport = { tournamentId: tid, matchId, userId: user.id, name: user.name, side, sets, at: now };
  const record = () => changeTournament(ev, tid, (x) => recordResult(x, matchId, sets), now);

  if (staff) {
    record();
    ev.matchReports = [...others, report];
    return 'recorded';
  }
  if (old.some((r) => r.side === null)) fail('err_result_confirmed');
  if (resultConfirmOf(ev) === 'single') {
    // One entry is enough: whoever is first decides, staff correct it.
    if (old.length || m.status === 'done') fail('err_result_confirmed');
    record();
    ev.matchReports = [...others, report];
    return 'recorded';
  }
  const theirs = old.filter((r) => r.side !== side).at(-1);
  const mine = old.filter((r) => r.side === side).at(-1);
  if (theirs && mine && sameSets(theirs.sets, mine.sets)) fail('err_result_confirmed'); // both agreed: only staff change it now
  ev.matchReports = [...others, ...old.filter((r) => r.side !== side), report];
  if (!theirs) {
    // Only local players on the other side: nobody there could confirm it.
    const other = new Set(m.sides[1 - side!].participantIds);
    if (t.participants.filter((p) => other.has(p.id)).every((p) => p.playerIds.every((id) => id.startsWith('l:')))) record();
    return 'recorded'; // else waits for the other side
  }
  if (!sameSets(theirs.sets, sets)) return 'disputed';
  if (m.status !== 'done' || !sameSets(m.sets, sets)) record();
  return 'confirmed';
}

/**
 * Admins and local admins switch the rule any time (the event, its link and QR code stay).
 * Switching to single: entries still waiting for the other side count from now on.
 */
export function setResultConfirm(ev: PlayEvent, mode: ResultConfirm, now: number): number {
  if (resultConfirmOf(ev) === mode) return 0;
  ev.resultConfirm = mode;
  ev.updatedAt = now;
  if (mode !== 'single' || (ev.status !== 'published' && ev.status !== 'finished')) return 0;
  let applied = 0;
  for (const t0 of ev.tournaments ?? []) {
    if (t0.status !== 'running') continue;
    const waiting = new Set(disputedMatches(ev, t0.id));
    for (const m0 of [...t0.matches].sort((a, b) => a.round - b.round)) {
      const rs = reportsOf(ev, t0.id, m0.id);
      if (!rs.length || waiting.has(m0.id) || rs.some((r) => r.side === null)) continue;
      const t = tournamentOf(ev, t0.id);
      const m = t.matches.find((x) => x.id === m0.id);
      const last = rs.at(-1)!;
      if (!m || m.status === 'done' || !canEditMatch(t, m) || !evaluateSets(last.sets, t.settings).ok) continue;
      changeTournament(ev, t.id, (x) => recordResult(x, m.id, last.sets), now);
      applied++;
    }
  }
  return applied;
}

/** Staff take a result back: the match is open again, its entries are gone. */
export function clearMatch(ev: PlayEvent, tid: Id, matchId: Id, now: number) {
  changeTournament(ev, tid, (x) => clearResult(x, matchId), now);
  ev.matchReports = (ev.matchReports ?? []).filter((r) => !(r.tournamentId === tid && r.matchId === matchId));
}

/** A new round waits for the disputes to be settled. */
export function checkNoDisputes(ev: PlayEvent, tid: Id) {
  if (disputedMatches(ev, tid).length) fail('err_disputed');
}

/** The user's match now in a running tournament: the first one of theirs that is waiting. */
function myMatchIn(t: Tournament, loc: LocationDoc, userId: Id, queue: Id[] = []): PlayEventView['myMatch'] {
  const place = (id: Id) => (queue.includes(id) ? queue.indexOf(id) : queue.length);
  const m = t.matches
    .filter((x) => x.status === 'pending' && !x.bye && x.sides.every((s) => s.participantIds.length) && sideOf(t, x.id, userId) !== null)
    .sort((a, b) => Number(!!b.tableId) - Number(!!a.tableId) || place(a.id) - place(b.id) || a.round - b.round)[0];
  if (!m) return undefined;
  const opponent = m.sides[1 - sideOf(t, m.id, userId)!].participantIds.map((id) => t.participants.find((p) => p.id === id)?.name ?? '?').join(' & ');
  return {
    tournamentId: t.id,
    tournamentName: t.name,
    matchId: m.id,
    tableName: m.tableId ? (loc.tables.find((x) => x.id === m.tableId)?.name ?? '?') : null,
    opponent,
  };
}

/** The viewer's match now: one on a table first, then the one called next, in any running tournament. */
export function myMatch(ev: PlayEvent, loc: LocationDoc, userId: Id): PlayEventView['myMatch'] {
  const queue = ev.queue ?? [];
  return (ev.tournaments ?? [])
    .flatMap((t) => (t.status === 'running' && myMatchIn(t, loc, userId, queue)) || [])
    .sort((a, b) => Number(!!b.tableName) - Number(!!a.tableName) || queue.indexOf(a.matchId) - queue.indexOf(b.matchId))[0];
}

/** A tournament may run past the event's end; one nobody closed is not "now" for ever. */
export const OVERRUN_MS = 6 * 60 * 60_000;

/** The running tournaments of a published event the user plays in. */
export function tournamentsNow(ev: PlayEvent, loc: LocationDoc, userId: Id, now: number): NowView[] {
  if (ev.status !== 'published' || now >= ev.endsAt + OVERRUN_MS) return [];
  return (ev.tournaments ?? [])
    .filter((t) => t.status === 'running' && t.participants.some((p) => p.playerIds.includes(userId)))
    .map((t) => {
      const m = myMatchIn(t, loc, userId, ev.queue);
      return {
        kind: 'tournament',
        locationName: loc.name,
        eventId: ev.id,
        tournamentId: t.id,
        eventName: ev.name,
        name: t.name,
        ...(m ? { match: { tableName: m.tableName, opponent: m.opponent } } : {}),
      };
    });
}

/** Places 1–3 of a finished tournament; none while it runs, or when it was played in groups. */
export function podiumOf(t: Tournament): Placing[] {
  if (t.status !== 'finished') return [];
  let rows: Placing[];
  if (modeById(t.mode).bracket) {
    const places = bracketPlaces(t);
    rows = t.participants.filter((p) => places.has(p.id)).map((p) => ({ place: places.get(p.id)!, name: p.name }));
  } else {
    const st = computeStandings(t);
    if (new Set(st.map((r) => r.group ?? 0)).size > 1) return [];
    rows = st.map((r) => ({ place: r.rank, name: r.name }));
  }
  return rows.filter((r) => r.place <= 3).sort((a, b) => a.place - b.place || a.name.localeCompare(b.name));
}

export const tournamentSummary = (t: Tournament): TournamentSummary => ({
  id: t.id,
  name: t.name,
  mode: t.mode,
  formation: t.formation,
  status: t.status,
  round: t.round,
  participants: t.participants.length,
  podium: podiumOf(t),
});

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
    ...(ev.status === 'draft' && ev.announced ? { announced: true, interested: ev.interested?.length ?? 0 } : {}),
    ...(viewerId && ev.interested?.some((x) => x.userId === viewerId) ? { myInterest: true } : {}),
    results: (ev.tournaments ?? []).filter((t) => t.status === 'finished').map((t) => ({ name: t.name, podium: podiumOf(t) })),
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
    locationOfficial: isOfficial(loc),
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
    checkInOpen: checkInOpen(ev, now),
    checkedIn: ev.participants.filter((p) => isActive(p) && p.checkedInAt).length,
    myMatch: viewerId ? myMatch(ev, loc, viewerId) : undefined,
    tournaments: (ev.tournaments ?? []).map(tournamentSummary),
    queue: viewerId ? queueView(ev, loc, viewerId, canManage, now) : undefined,
    invited: invitedMe,
    // Who is coming is for registered players only, as with intents.
    participants: viewerId ? list : undefined,
    me: viewerId ? participantViews(ev, true).find((p) => p.userId === viewerId) : undefined,
    canManage,
    inviteToken: canManage ? ev.inviteToken : undefined,
    resultConfirm: resultConfirmOf(ev),
    announced: ev.status === 'draft' && !!ev.announced,
    interestOpen: interestOpen(ev, now),
    interestedCount: ev.interested?.length ?? 0,
    // Names, as with the participants: for logged-in viewers.
    interested: viewerId ? (ev.interested ?? []).map((x) => x.name) : undefined,
    myInterest: !!viewerId && !!ev.interested?.some((x) => x.userId === viewerId),
    // Who left, declined or was taken off: for the organizers, the latest first.
    gone: canManage
      ? ev.participants
          .filter((p) => p.status === 'left' || p.status === 'removed')
          .sort((a, b) => (b.leftAt ?? 0) - (a.leftAt ?? 0))
          .map((p) => ({ userId: p.userId, name: p.name, status: p.status as 'left' | 'removed', from: p.leftFrom, at: p.leftAt }))
      : undefined,
  };
}

/** Two events cannot hold the same table at the same time. */
export function checkHoldFree(doc: LocationDoc, h: EventHold) {
  for (const o of doc.eventHolds ?? [])
    if (o.eventId !== h.eventId && o.from < h.until && h.from < o.until && o.tableIds.some((t) => h.tableIds.includes(t)))
      throw new Fail('err_event_table_taken', 400, { name: o.name });
}
