// Modes with a new partner in every round: MonsterDYP and Last One Standing.
import { dypHistory, dypRound, makeMatch } from '../pairing';
import { aliveIds, computeStandings } from '../standings';
import type { Id, Match, Tournament } from '../types';
import { type Rng, shuffle } from '../util';
import { allDone, ids, type ModeDef } from './common';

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

export const monsterDyp: ModeDef = {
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

export const lastOneStanding: ModeDef = {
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
