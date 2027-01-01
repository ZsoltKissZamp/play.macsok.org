// Tournament lifecycle (from Sevent). All functions are pure: they return a new Tournament.
import type {
  Formation,
  Id,
  Match,
  MatchSettings,
  ModeId,
  ModeOptions,
  Participant,
  Player,
  SetScore,
  Tournament,
} from './types';
import { fail, msg, type Msg } from './msg';
import { fewestIn, modeById } from './modes';
import { evaluateSets, rulesAt } from './result';
import type { Sport } from '../types';
import { newId, type Rng, shuffle } from './util';

export interface NewTournamentInput {
  name: string;
  eventId: Id;
  mode: ModeId;
  /** Missing: foosball. */
  sport?: Sport;
  formation: Formation;
  /** Players in starting order (strongest first when seeding is 'order'). */
  players: Player[];
  /** fixed_pairs: the pairs, as player ids. */
  pairs?: Array<[Id, Id]>;
  tableIds: Id[];
  settings: MatchSettings;
  options: ModeOptions;
}

export const participantName = (players: Player[]): string => players.map((p) => p.name).join(' / ');

/** Draws doubles: A-level players are paired with B-level players where possible. */
export function drawPairs(players: Player[], rng: Rng): Array<[Player, Player]> {
  const a = shuffle(players.filter((p) => p.level === 'A'), rng);
  const b = shuffle(players.filter((p) => p.level === 'B'), rng);
  const rest = shuffle(players.filter((p) => p.level !== 'A' && p.level !== 'B'), rng);
  const pairs: Array<[Player, Player]> = [];
  while (a.length && b.length) pairs.push([a.pop()!, b.pop()!]);
  const left = shuffle([...a, ...b, ...rest], rng);
  for (let i = 0; i + 1 < left.length; i += 2) pairs.push([left[i], left[i + 1]]);
  return pairs;
}

/** Returns the problem if the input cannot form a valid tournament. */
export function validateInput(input: NewTournamentInput): Msg | null {
  const mode = modeById(input.mode);
  if (!mode.formations.includes(input.formation)) return msg('err_formation');
  if (mode.foosballOnly && (input.sport ?? 'foosball') !== 'foosball') return msg('err_foosball_only');
  const n = input.players.length;
  if ((input.formation === 'draw_pairs' || input.formation === 'fixed_pairs') && n % 2) {
    return msg('err_even_pairs');
  }
  if (input.formation === 'fixed_pairs') {
    // Everybody in one pair, once.
    const paired = (input.pairs ?? []).flat();
    const all = new Set(input.players.map((p) => p.id));
    if (paired.length !== n || new Set(paired).size !== n || !paired.every((id) => all.has(id))) return msg('err_all_paired');
  }
  const units = input.formation === 'draw_pairs' || input.formation === 'fixed_pairs' ? n / 2 : n;
  const fewest = fewestIn(mode, input.formation);
  if (units < fewest) {
    return msg(input.formation === 'rotating' || input.formation === 'single' ? 'err_min_players' : 'err_min_pairs', { n: fewest });
  }
  const sizeProblem = mode.sizeProblem?.(units);
  if (sizeProblem) return sizeProblem;
  if (input.tableIds.length === 0) return msg('err_no_table');
  return null;
}

function buildParticipants(input: NewTournamentInput, rng: Rng): Participant[] {
  const byId = new Map(input.players.map((p) => [p.id, p]));
  let units: Player[][];
  switch (input.formation) {
    case 'fixed_pairs':
      units = (input.pairs ?? []).map(([x, y]) => [byId.get(x)!, byId.get(y)!]);
      break;
    case 'draw_pairs':
      units = drawPairs(input.players, rng);
      break;
    default:
      units = input.players.map((p) => [p]);
  }
  if (input.options.seeding === 'random') units = shuffle(units, rng);
  return units.map((ps, i) => ({
    id: newId(),
    name: participantName(ps),
    playerIds: ps.map((p) => p.id),
    seed: i + 1,
    ...(ps.length === 1 ? { level: ps[0].level } : {}),
  }));
}

export function createTournament(input: NewTournamentInput, rng: Rng = Math.random, now = Date.now()): Tournament {
  const error = validateInput(input);
  if (error) fail(error.key, error.params);
  const mode = modeById(input.mode);
  const settings = { ...input.settings, allowDraw: input.settings.allowDraw && mode.allowsDraw };
  const base: Tournament = {
    id: newId(),
    name: input.name,
    eventId: input.eventId,
    mode: input.mode,
    ...(input.sport && input.sport !== 'foosball' ? { sport: input.sport } : {}),
    formation: input.formation,
    participants: buildParticipants(input, rng),
    tableIds: input.tableIds,
    settings,
    options: input.options,
    matches: [],
    round: 0,
    status: 'running',
    createdAt: now,
  };
  const matches = mode.start(base, rng);
  const round = mode.roundByRound ? 1 : Math.max(1, ...matches.map((m) => m.round));
  return assignTables({ ...base, matches, round });
}

/**
 * Puts waiting matches on free tables, in schedule order. A match waits while
 * any of its participants is still playing on another table. Two on one table, or
 * somebody at two tables (after a correction): the earlier one stays.
 */
export function assignTables(t: Tournament): Tournament {
  const matches = t.matches.map((m) => ({ ...m }));
  const busyTables = new Set<Id>();
  const busyPeople = new Set<Id>();
  for (const m of matches) {
    if (m.status === 'pending' && m.tableId) {
      if (busyTables.has(m.tableId) || m.sides.some((s) => s.participantIds.some((id) => busyPeople.has(id)))) {
        m.tableId = null;
        continue;
      }
      busyTables.add(m.tableId);
      m.sides.forEach((s) => s.participantIds.forEach((id) => busyPeople.add(id)));
    }
  }
  const free = t.tableIds.filter((id) => !busyTables.has(id));
  const order = matches
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m.status === 'pending' && !m.tableId && !m.bye && m.sides.every((s) => s.participantIds.length > 0))
    .sort((x, y) => x.m.round - y.m.round || x.i - y.i);
  for (const { m } of order) {
    if (!free.length) break;
    const people = m.sides.flatMap((s) => s.participantIds);
    if (people.some((id) => busyPeople.has(id))) continue;
    m.tableId = free.shift()!;
    people.forEach((id) => busyPeople.add(id));
  }
  return { ...t, matches };
}

/** Not started yet, in a tournament where its players do that, and may enter the result only after it. */
export const waitsForStart = (t: Pick<Tournament, 'startsByButton'>, m: Match): boolean => !!t.startsByButton && m.status === 'pending' && !m.startedAt;

export function canEditMatch(t: Tournament, m: Match): boolean {
  if (t.status === 'finished' || m.bye) return false;
  if (m.sides.some((s) => s.participantIds.length === 0)) return false;
  const mode = modeById(t.mode);
  if (mode.roundByRound) return m.round === t.round;
  if (m.bracket) {
    // Not after a later match that depends on it was played.
    const later = t.matches.filter((x) => x.bracket && x.round > m.round && x.status === 'done' && !x.bye);
    const people = new Set(m.sides.flatMap((s) => s.participantIds));
    return !later.some((x) => x.sides.some((s) => s.participantIds.some((id) => people.has(id))));
  }
  return true;
}

export function recordResult(t: Tournament, matchId: Id, sets: SetScore[]): Tournament {
  const m = t.matches.find((x) => x.id === matchId);
  if (!m) return fail('err_no_match');
  if (!canEditMatch(t, m)) fail('err_locked');
  const check = evaluateSets(sets, rulesAt(t, m));
  if (!check.ok) fail(check.error!.key, check.error!.params);
  let matches = t.matches.map((x) =>
    x.id === matchId ? { ...x, sets, winner: check.winner, status: 'done' as const } : x,
  );
  const mode = modeById(t.mode);
  if (mode.afterResult) matches = mode.afterResult({ ...t, matches });
  return assignTables({ ...t, matches });
}

export function clearResult(t: Tournament, matchId: Id): Tournament {
  const m = t.matches.find((x) => x.id === matchId);
  if (!m || !canEditMatch(t, m)) return t;
  // Its table only if nobody plays there by now, and its players are not at another one.
  const people = new Set(m.sides.flatMap((s) => s.participantIds));
  const taken = t.matches.some((x) => x.id !== matchId && x.status === 'pending' && x.tableId && (x.tableId === m.tableId || x.sides.some((s) => s.participantIds.some((id) => people.has(id)))));
  let matches = t.matches.map((x) =>
    x.id === matchId ? { ...x, sets: [], winner: null, status: 'pending' as const, tableId: taken || !m.tableId || !t.tableIds.includes(m.tableId) ? null : m.tableId } : x,
  );
  const mode = modeById(t.mode);
  if (mode.afterResult) matches = mode.afterResult({ ...t, matches });
  return assignTables({ ...t, matches });
}

export const roundComplete = (t: Tournament): boolean => t.matches.every((m) => m.status === 'done');

export function canStartNextRound(t: Tournament): boolean {
  const mode = modeById(t.mode);
  return t.status === 'running' && !!mode.next && roundComplete(t) && !mode.isFinished(t);
}

export function startNextRound(t: Tournament, rng: Rng = Math.random): Tournament {
  if (!canStartNextRound(t)) fail('err_next_round');
  const mode = modeById(t.mode);
  const next = mode.next!(t, rng);
  return assignTables({ ...t, round: t.round + 1, matches: [...t.matches, ...next] });
}

export const isComplete = (t: Tournament): boolean => modeById(t.mode).isFinished(t);

export const finishTournament = (t: Tournament, now = Date.now()): Tournament => ({ ...t, status: 'finished', finishedAt: now });
export const reopenTournament = (t: Tournament): Tournament => ({ ...t, status: 'running', finishedAt: undefined });

/** Tables in this tournament can change while it runs (one breaks, another frees up). */
export function setTables(t: Tournament, tableIds: Id[]): Tournament {
  const keep = new Set(tableIds);
  const matches = t.matches.map((m) => (m.status === 'pending' && m.tableId && !keep.has(m.tableId) ? { ...m, tableId: null } : m));
  return assignTables({ ...t, tableIds, matches });
}
