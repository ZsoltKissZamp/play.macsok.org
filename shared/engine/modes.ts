// The tournament modes. Each one only decides which matches to create;
// results, standings and table assignment are shared.
import type { Formation, Id, Match, ModeId, Tournament } from './types';
import type { Msg } from './msg';
import {
  bracketOrder,
  circleRounds,
  dypHistory,
  dypRound,
  makeMatch,
  nextPow2,
  snakeGroups,
  swissPairs,
} from './pairing';
import { doubleFinished, doublePlaces, resolveDouble, startDouble } from './double';
import { aliveIds, computeStandings } from './standings';
import { startWhist, whistSizeProblem } from './whist';
import { pairKey, type Rng, shuffle } from './util';

export interface ModeDef {
  id: ModeId;
  /** Allowed ways of forming participants; the first one is the default. */
  formations: Formation[];
  /** Minimum number of participants (teams in team modes, players in rotating modes). */
  minParticipants: number;
  /** Matches are generated one round at a time ("Következő kör"). */
  roundByRound: boolean;
  /** The mode has a natural end (otherwise the organiser closes it). */
  naturalEnd: boolean;
  allowsDraw: boolean;
  usesPoints: boolean;
  /** Shown as a bracket (and placings) instead of rounds (and a points table). */
  bracket?: 'single' | 'double';
  /** Extra size rule beyond minParticipants; returns the reason when n does not fit. */
  sizeProblem?(n: number): Msg | null;
  start(t: Tournament, rng: Rng): Match[];
  /** Next round's matches; only called when every match so far is done. */
  next?(t: Tournament, rng: Rng): Match[];
  /** Recomputes derived bracket positions after a result changed. */
  afterResult?(t: Tournament): Match[];
  isFinished(t: Tournament): boolean;
}

const ids = (t: Tournament): Id[] => [...t.participants].sort((a, b) => a.seed - b.seed).map((p) => p.id);
const allDone = (t: Tournament) => t.matches.every((m) => m.status === 'done');

// ---------------------------------------------------------------- Swiss
const swiss: ModeDef = {
  id: 'swiss',
  formations: ['single', 'fixed_pairs', 'draw_pairs'],
  minParticipants: 2,
  roundByRound: true,
  naturalEnd: false,
  allowsDraw: true,
  usesPoints: true,
  start(t) {
    // Round 1: top half against bottom half of the starting order.
    const list = ids(t);
    const matches: Match[] = [];
    if (list.length % 2) matches.push(makeMatch(1, [list.pop() as Id], []));
    const half = list.length / 2;
    for (let i = 0; i < half; i++) matches.push(makeMatch(1, [list[i]], [list[i + half]]));
    return matches;
  },
  next(t) {
    const round = t.round + 1;
    const ranked = computeStandings(t).map((r) => r.participantId);
    const played = new Set<string>();
    const hadBye = new Set<Id>();
    for (const m of t.matches) {
      const [a, b] = m.sides.map((s) => s.participantIds);
      if (m.bye) [...a, ...b].forEach((id) => hadBye.add(id));
      else played.add(pairKey(a[0], b[0]));
    }
    const matches: Match[] = [];
    if (ranked.length % 2) {
      // Bye goes to the lowest-ranked participant who has not had one.
      const idx = [...ranked].reverse().findIndex((id) => !hadBye.has(id));
      const pick = ranked.length - 1 - (idx === -1 ? 0 : idx);
      matches.push(makeMatch(round, [ranked[pick]], []));
      ranked.splice(pick, 1);
    }
    for (const [a, b] of swissPairs(ranked, played)) matches.push(makeMatch(round, [a], [b]));
    return matches;
  },
  isFinished: () => false,
};

// ---------------------------------------------------------------- Round robin
const roundRobin: ModeDef = {
  id: 'round_robin',
  formations: ['single', 'fixed_pairs', 'draw_pairs'],
  minParticipants: 2,
  roundByRound: false,
  naturalEnd: true,
  allowsDraw: true,
  usesPoints: true,
  start(t) {
    const groups = snakeGroups(ids(t), Math.max(1, Math.min(t.options.groups, Math.floor(t.participants.length / 2))));
    const matches: Match[] = [];
    groups.forEach((g, gi) => {
      const rounds = circleRounds(g);
      const legs = t.options.doubleRound ? [rounds, rounds.map((r) => r.map(([a, b]) => [b, a] as [Id | null, Id | null]))] : [rounds];
      legs.flat().forEach((pairs, ri) => {
        for (const [a, b] of pairs) {
          if (a && b) matches.push(makeMatch(ri + 1, [a], [b], t.options.groups > 1 ? { group: gi } : {}));
        }
      });
    });
    return matches;
  },
  isFinished: allDone,
};

// ---------------------------------------------------------------- Rounds
const rounds: ModeDef = {
  id: 'rounds',
  formations: ['single', 'fixed_pairs', 'draw_pairs'],
  minParticipants: 2,
  roundByRound: true,
  naturalEnd: false,
  allowsDraw: true,
  usesPoints: true,
  start(t) {
    return roundsMatches(t, 1);
  },
  next(t) {
    return roundsMatches(t, t.round + 1);
  },
  isFinished: () => false,
};

function roundsMatches(t: Tournament, round: number): Match[] {
  const schedule = circleRounds(ids(t));
  const pairs = schedule[(round - 1) % schedule.length];
  return pairs.map(([a, b]) => makeMatch(round, a ? [a] : [], b ? [b] : []));
}

// ---------------------------------------------------------------- Elimination
const elimination: ModeDef = {
  id: 'elimination',
  formations: ['single', 'fixed_pairs', 'draw_pairs'],
  minParticipants: 2,
  roundByRound: false,
  naturalEnd: true,
  allowsDraw: false,
  usesPoints: false,
  bracket: 'single',
  start(t) {
    const list = ids(t);
    const size = nextPow2(list.length);
    const totalRounds = Math.log2(size);
    const order = bracketOrder(size);
    const matches: Match[] = [];
    for (let s = 0; s < size / 2; s++) {
      const a = list[order[2 * s] - 1];
      const b = list[order[2 * s + 1] - 1];
      const m = makeMatch(1, a ? [a] : [], b ? [b] : [], { bracket: { stage: 'main', slot: s } });
      if (!a || !b) Object.assign(m, { bye: true, status: 'done', winner: a ? 0 : 1 });
      matches.push(m);
    }
    for (let r = 2; r <= totalRounds; r++) {
      for (let s = 0; s < size / 2 ** r; s++) matches.push(makeMatch(r, [], [], { bracket: { stage: 'main', slot: s } }));
    }
    if (t.options.thirdPlace && size >= 4) {
      matches.push(makeMatch(totalRounds, [], [], { bracket: { stage: 'third', slot: 0 } }));
    }
    return propagateBracket({ ...t, matches });
  },
  afterResult: propagateBracket,
  isFinished: (t) => t.matches.filter((m) => m.bracket && m.round === t.round).every((m) => m.status === 'done'),
};

const winnerIds = (m: Match): Id[] => (m.status === 'done' && m.winner !== null && m.winner !== 'draw' ? m.sides[m.winner].participantIds : []);
const loserIds = (m: Match): Id[] =>
  m.status === 'done' && !m.bye && m.winner !== null && m.winner !== 'draw' ? m.sides[1 - m.winner].participantIds : [];

/**
 * Fills later bracket rounds from finished matches. If a corrected result changes
 * who plays in a later match, that later match's result is cleared.
 */
export function propagateBracket(t: Tournament): Match[] {
  const matches = t.matches.map((m) => ({ ...m, sides: [{ ...m.sides[0] }, { ...m.sides[1] }] as Match['sides'] }));
  const main = (round: number, slot: number) =>
    matches.find((m) => m.bracket?.stage === 'main' && m.round === round && m.bracket.slot === slot);
  const maxRound = Math.max(...matches.filter((m) => m.bracket).map((m) => m.round));
  const third = matches.find((m) => m.bracket?.stage === 'third');
  for (let r = 2; r <= maxRound; r++) {
    for (const m of matches.filter((x) => x.bracket?.stage === 'main' && x.round === r)) {
      const s = m.bracket!.slot;
      setSides(m, winnerIds(main(r - 1, 2 * s)!), winnerIds(main(r - 1, 2 * s + 1)!));
    }
  }
  if (third && maxRound >= 2) {
    setSides(third, loserIds(main(maxRound - 1, 0)!), loserIds(main(maxRound - 1, 1)!));
  }
  return matches;
}

function setSides(m: Match, a: Id[], b: Id[]) {
  const same = m.sides[0].participantIds.join() === a.join() && m.sides[1].participantIds.join() === b.join();
  if (same) return;
  m.sides = [{ participantIds: a }, { participantIds: b }];
  m.status = 'pending';
  m.winner = null;
  m.sets = [];
  m.tableId = null;
}

/** Final placing in an elimination tournament (1 = champion). Shared places for losers of the same round. */
export function eliminationPlaces(t: Tournament): Map<Id, number> {
  const places = new Map<Id, number>();
  const size = nextPow2(t.participants.length);
  const maxRound = Math.log2(size);
  for (const m of t.matches) {
    if (!m.bracket || m.status !== 'done' || m.bye) continue;
    if (m.bracket.stage === 'third') {
      winnerIds(m).forEach((id) => places.set(id, 3));
      loserIds(m).forEach((id) => places.set(id, 4));
      continue;
    }
    if (m.round === maxRound) {
      winnerIds(m).forEach((id) => places.set(id, 1));
      loserIds(m).forEach((id) => places.set(id, 2));
    } else {
      // Lost in round r: shared place after everyone who got further.
      loserIds(m).forEach((id) => {
        if (!places.has(id)) places.set(id, size / 2 ** m.round + 1);
      });
    }
  }
  return places;
}

// ---------------------------------------------------------------- Double elimination
const doubleElimination: ModeDef = {
  id: 'double_elimination',
  formations: ['single', 'fixed_pairs', 'draw_pairs'],
  minParticipants: 3,
  roundByRound: false,
  naturalEnd: true,
  allowsDraw: false,
  usesPoints: false,
  bracket: 'double',
  start: startDouble,
  afterResult: resolveDouble,
  isFinished: doubleFinished,
};

/** Placings of a bracket mode (1 = champion); participants still in have none. */
export const bracketPlaces = (t: Tournament): Map<Id, number> =>
  t.mode === 'double_elimination' ? doublePlaces(t) : eliminationPlaces(t);

// ---------------------------------------------------------------- MonsterDYP / Last One Standing
function rotatingRound(t: Tournament, round: number, players: Id[], rng: Rng): Match[] {
  const standings = computeStandings(t);
  const points = new Map(standings.map((r) => [r.participantId, r.points]));
  const sitOuts = new Map<Id, number>();
  for (const m of t.matches) if (m.bye) for (const s of m.sides) for (const id of s.participantIds) sitOuts.set(id, (sitOuts.get(id) ?? 0) + 1);
  const levels = new Map<Id, 'A' | 'B' | null>(t.participants.map((p) => [p.id, p.level ?? null]));

  if (players.length < 4) {
    // Endgame of Last One Standing: 1 vs 1, the third one (if any) sits out.
    // Most sit-outs first, so pop() picks the one who rested least.
    const order = shuffle(players, rng).sort((a, b) => (sitOuts.get(b) ?? 0) - (sitOuts.get(a) ?? 0));
    const out: Match[] = [];
    if (order.length === 3) out.push(makeMatch(round, [order.pop() as Id], []));
    if (order.length === 2) out.push(makeMatch(round, [order[0]], [order[1]]));
    return out;
  }
  const playing = Math.floor(players.length / 4) * 4;
  // Those who sat out the least sit out now (random among equals).
  const bySitOut = shuffle(players, rng).sort((a, b) => (sitOuts.get(a) ?? 0) - (sitOuts.get(b) ?? 0));
  const resting = bySitOut.slice(0, players.length - playing);
  const active = bySitOut.slice(players.length - playing);
  const games = dypRound(active, dypHistory(t.matches), (id) => levels.get(id) ?? null, (id) => points.get(id) ?? 0, rng);
  return [
    ...games.map(([a, b]) => makeMatch(round, a, b)),
    ...resting.map((id) => makeMatch(round, [id], [])),
  ];
}

const monsterDyp: ModeDef = {
  id: 'monster_dyp',
  formations: ['rotating'],
  minParticipants: 4,
  roundByRound: true,
  naturalEnd: false,
  allowsDraw: true,
  usesPoints: true,
  start: (t, rng) => rotatingRound(t, 1, ids(t), rng),
  next: (t, rng) => rotatingRound(t, t.round + 1, ids(t), rng),
  isFinished: () => false,
};

const lastOneStanding: ModeDef = {
  id: 'last_one_standing',
  formations: ['rotating'],
  minParticipants: 4,
  roundByRound: true,
  naturalEnd: true,
  allowsDraw: false,
  usesPoints: false,
  start: (t, rng) => rotatingRound(t, 1, ids(t), rng),
  next: (t, rng) => rotatingRound(t, t.round + 1, aliveIds(t), rng),
  isFinished: (t) => allDone(t) && aliveIds(t).length <= 1,
};

// ---------------------------------------------------------------- Whist
const whist: ModeDef = {
  id: 'whist',
  formations: ['rotating'],
  minParticipants: 4,
  roundByRound: false,
  naturalEnd: true,
  allowsDraw: true,
  usesPoints: true,
  sizeProblem: whistSizeProblem,
  start: startWhist,
  isFinished: allDone,
};

export const MODES: ModeDef[] = [swiss, roundRobin, rounds, elimination, doubleElimination, monsterDyp, lastOneStanding, whist];
export const modeById = (id: ModeId): ModeDef => MODES.find((m) => m.id === id) as ModeDef;
