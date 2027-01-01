// The day: the tournaments of an event.
import type { Placing, TournamentSummary } from '../api';
import { bracketPlaces, modeById, MODES } from '../engine/modes';
import { computeStandings } from '../engine/standings';
import { createTournament, type NewTournamentInput } from '../engine/tournament';
import {
  DEFAULT_OPTIONS,
  type Formation,
  type MatchSettings,
  type ModeId,
  type ModeOptions,
  type Tournament,
} from '../engine/types';
import { settingsFor, tournamentSport } from '../engine/sports';
import type { Rng } from '../engine/util';
import { fail } from '../errors';
import { sportOf } from '../location/tableInfo';
import type { Id, LocationDoc, PlayEvent, Sport } from '../types';
import { isActive } from './common';
import { text } from './editing';
import { withTableModels } from './tableChoice';

const FORMATIONS: Formation[] = ['single', 'fixed_pairs', 'draw_pairs', 'rotating'];

const between = (x: unknown, lo: number, hi: number, def: number) =>
  typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi ? x : def;

/** The lower bracket's own goals and sets; none where there is no such bracket, or where they are the same. */
function parseLower(raw: unknown, main: MatchSettings, mode: ModeId): MatchSettings['lower'] {
  if (!raw || typeof raw !== 'object' || mode !== 'double_elimination' || main.scoring === 'quick') return undefined;
  const b = raw as Record<string, unknown>;
  const lower = { goalsToWin: between(b.goalsToWin, 1, 21, main.goalsToWin), winningSets: between(b.winningSets, 1, 5, main.winningSets) };
  return lower.goalsToWin === main.goalsToWin && lower.winningSets === main.winningSets ? undefined : lower;
}

function parseSettings(raw: unknown, sport: Sport, mode: ModeId): MatchSettings {
  const b = (raw ?? {}) as Partial<Record<keyof MatchSettings, unknown>>;
  const d = settingsFor(sport);
  const winBy = b.winBy === undefined ? d.winBy : b.winBy;
  const winningSets = between(b.winningSets, 1, 5, d.winningSets);
  const main: MatchSettings = {
    scoring: b.scoring === 'quick' ? 'quick' : 'goals',
    goalsToWin: between(b.goalsToWin, 1, 21, d.goalsToWin),
    winningSets,
    // A single set is the deciding one itself.
    ...(winBy === 2 ? { winBy, ...(b.winByIn === 'last' && winningSets > 1 ? { winByIn: 'last' as const } : {}) } : {}),
    allowDraw: b.allowDraw === true,
    pointsWin: between(b.pointsWin, 1, 5, d.pointsWin),
    pointsDraw: between(b.pointsDraw, 0, 3, d.pointsDraw),
    rateByes: b.rateByes === true,
  };
  const lower = parseLower(b.lower, main, mode);
  return lower ? { ...main, lower } : main;
}

function parseOptions(raw: unknown, mode: ModeId): ModeOptions {
  const b = (raw ?? {}) as Partial<Record<keyof ModeOptions, unknown>>;
  const d = DEFAULT_OPTIONS;
  return {
    seeding: b.seeding === 'order' ? 'order' : 'random',
    groups: between(b.groups, 1, 4, d.groups),
    doubleRound: b.doubleRound === true,
    thirdPlace: b.thirdPlace !== false,
    lives: between(b.lives, 1, 10, d.lives),
    ...(mode === 'fixed_positions' ? { positionTimes: between(b.positionTimes, 1, 4, 1) } : {}),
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
  // One sport's tables: the rules, and what is counted, are that sport's.
  const sports = new Set(loc.tables.filter((t) => (b.tableIds as string[]).includes(t.id)).map(sportOf));
  if (sports.size > 1) fail('err_table_sports');
  const sport = [...sports][0] ?? 'foosball';
  const name = text(b.name, 100) || ev.name;
  return {
    name,
    eventId: ev.id,
    mode: b.mode as ModeId,
    sport,
    formation: b.formation as Formation,
    players: playerIds.map((id) => ({ id, name: people.get(id)!.name, level: null, position: 'any', archived: false, createdAt: 0 })),
    pairs: pairs as Array<[Id, Id]> | undefined,
    tableIds: [...new Set(b.tableIds as string[])],
    settings: parseSettings(b.settings, sport, b.mode as ModeId),
    options: parseOptions(b.options, b.mode as ModeId),
  };
}

export const openForPlay = (ev: PlayEvent) => ev.status === 'published' || ev.status === 'finished' || fail('err_event_closed');

/** `rules`: the coin toss before its matches (shared/events/toss.ts), and whether its players start them (./start.ts). */
export function addTournament(ev: PlayEvent, input: NewTournamentInput, now: number, rng: Rng = Math.random, rules: Pick<Tournament, 'toss' | 'startsByButton'> = {}, loc?: LocationDoc): Tournament {
  openForPlay(ev);
  const made = { ...createTournament(input, rng, now), ...rules };
  // Who plays on which side is given: a toss can only be for the kick-off.
  if (made.toss && made.mode === 'fixed_positions') made.toss = { ...made.toss, decides: 'kickoff' };
  const t = loc ? withTableModels(made, loc) : made;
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
  ev.matchTosses = (ev.matchTosses ?? []).filter((x) => x.tournamentId !== id);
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

/** For who is not logged in: the names are public, the users' ids behind them are not. */
export const withoutUserIds = (t: Tournament): Tournament => ({ ...t, participants: t.participants.map((p) => ({ ...p, playerIds: p.playerIds.map(() => '') })) });

export const tournamentSummary = (t: Tournament): TournamentSummary => ({
  id: t.id,
  name: t.name,
  mode: t.mode,
  sport: tournamentSport(t),
  formation: t.formation,
  status: t.status,
  round: t.round,
  participants: t.participants.length,
  podium: podiumOf(t),
});
