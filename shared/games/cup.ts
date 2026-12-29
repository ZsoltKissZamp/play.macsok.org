// Tournaments at a booking (PLAN.md 19., phase 2). The booking's tournaments live in an event of
// their own, so the tournament pages, the match queue and the breaks work as at any event; but it
// is in no list: only its players and the location's staff see it. The booker runs it. It plays on
// the booked table only. When the booking ends the tournament stays, and the booker may go on with
// it at their next booking. Pure rules; the server keeps them.
import type { CupView } from '../api';
import { tournamentSport } from '../engine/sports';
import { setTables } from '../engine/tournament';
import { fail } from '../errors';
import { changeTournament } from '../events';
import { sportOf } from '../location/tableInfo';
import { isRunning } from '../logic';
import type { Booking, Id, LocationDoc, Participant, PlayEvent, TeamForm } from '../types';

/** An unfinished one can be taken over to a new booking for this long. */
export const CUP_RESUME_MS = 24 * 60 * 60_000;

/** Local players (nicknames, no account) have the id they have in the booking's game. */
export const isLocalId = (id: Id) => id.startsWith('l:');

const FORMS: Record<string, TeamForm> = { singles: 'single', doubles: 'doubles', dyp: 'dyp' };

const tableName = (loc: LocationDoc, id: Id) => loc.tables.find((t) => t.id === id)?.name ?? '?';

/** The id of the event for the booking's tournaments: kept before the event is made, so that pressed twice it is one. */
export const linkCup = (b: Booking, id: Id): Id => (b.cupId ??= id);

export function createCup(loc: LocationDoc, b: Booking, now: number, id: Id): PlayEvent {
  if (!b.game || !isRunning(b, now)) fail('err_no_game');
  const ev: PlayEvent = {
    id,
    locationId: loc.id,
    booking: { id: b.id, tableId: b.tableId },
    type: 'private',
    // No player's name in it: it stays when an account is deleted.
    name: `${loc.name} · ${tableName(loc, b.tableId)}`,
    description: '',
    prizes: '',
    fee: '',
    startsAt: now,
    endsAt: b.endsAt,
    registrationEndsAt: now,
    tableIds: [b.tableId],
    setupMin: 0,
    capacity: null,
    teamForm: FORMS[b.game!.format],
    access: 'invite',
    status: 'published',
    organizerId: b.userId,
    createdAt: now,
    updatedAt: now,
    participants: [],
  };
  syncCup(ev, b, now);
  return ev;
}

/**
 * The players of the booking's game are the ones to choose from. Who left the game stays on the
 * list only if a tournament has them. Returns whether anything changed.
 */
export function syncCup(ev: PlayEvent, b: Booking, now: number): boolean {
  const before = JSON.stringify([ev.participants, ev.booking, ev.endsAt, ev.teamForm]);
  const old = new Map(ev.participants.map((p) => [p.userId, p]));
  const here = (b.game?.players ?? []).map((p): Participant => {
    const id = p.userId ?? p.key;
    return { userId: id, name: p.name, status: 'registered', at: old.get(id)?.at ?? p.at, checkedInAt: old.get(id)?.checkedInAt ?? now };
  });
  const ids = new Set(here.map((p) => p.userId));
  const plays = new Set((ev.tournaments ?? []).flatMap((t) => t.participants.flatMap((p) => p.playerIds)));
  const gone = ev.participants
    .filter((p) => !ids.has(p.userId) && plays.has(p.userId))
    .map((p) => {
      const { checkedInAt: _, ...rest } = p;
      return rest;
    });
  ev.participants = [...here, ...gone];
  ev.endsAt = Math.max(ev.endsAt, b.endsAt);
  if (b.game) ev.teamForm = FORMS[b.game.format];
  return JSON.stringify([ev.participants, ev.booking, ev.endsAt, ev.teamForm]) !== before;
}

const unfinished = (ev: PlayEvent) => (ev.tournaments ?? []).filter((t) => t.status === 'running');

/** The booker's earlier tournament that could go on at this booking. */
export const canResume = (ev: PlayEvent, b: Booking, loc: LocationDoc, now: number): boolean =>
  !!ev.booking &&
  ev.booking.id !== b.id &&
  ev.locationId === loc.id &&
  ev.organizerId === b.userId &&
  now - ev.endsAt < CUP_RESUME_MS &&
  unfinished(ev).length > 0 &&
  // On a table of the same sport.
  unfinished(ev).every((t) => tournamentSport(t) === sportOf(loc.tables.find((x) => x.id === b.tableId) ?? {})) &&
  // Not while its own booking still runs.
  !loc.bookings.some((x) => x.id === ev.booking!.id && isRunning(x, now));

/** Moves it to the new booking and its table. */
export function resumeCup(ev: PlayEvent, b: Booking, loc: LocationDoc, now: number) {
  if (!canResume(ev, b, loc, now) || !b.game || !isRunning(b, now)) fail('err_cup_resume');
  ev.booking = { id: b.id, tableId: b.tableId };
  ev.name = `${loc.name} · ${tableName(loc, b.tableId)}`;
  ev.tableIds = [b.tableId];
  for (const t of unfinished(ev)) changeTournament(ev, t.id, (x) => setTables(x, [b.tableId]), now);
  syncCup(ev, b, now);
}

export function cupView(ev: PlayEvent, loc: LocationDoc, now: number): CupView | undefined {
  if (!ev.booking) return undefined;
  const b = loc.bookings.find((x) => x.id === ev.booking!.id);
  const active = !!b && isRunning(b, now);
  return {
    tableName: tableName(loc, ev.booking.tableId),
    qrToken: loc.tables.find((t) => t.id === ev.booking!.tableId)?.qrToken ?? '',
    active,
    ...(active ? { until: b.endsAt } : {}),
  };
}

/** The local players' nicknames go after a while, as from the games (LOCAL_NAME_DAYS). */
export function clearCupLocals(ev: PlayEvent, blank: string): boolean {
  const locals = new Map(ev.participants.filter((p) => isLocalId(p.userId) && p.name !== blank).map((p) => [p.userId, p.name]));
  if (!ev.booking || !locals.size) return false;
  const names = new Map(ev.participants.map((p) => [p.userId, locals.has(p.userId) ? blank : p.name]));
  for (const t of ev.tournaments ?? [])
    for (const p of t.participants) if (p.playerIds.some((id) => locals.has(id))) p.name = p.playerIds.map((id) => names.get(id) ?? blank).join(' / ');
  for (const p of ev.participants) if (locals.has(p.userId)) p.name = blank;
  return true;
}
