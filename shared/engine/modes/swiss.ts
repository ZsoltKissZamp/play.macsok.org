// Swiss: each round those with similar results play each other.
import { makeMatch, swissPairs } from '../pairing';
import { computeStandings } from '../standings';
import type { Id, Match } from '../types';
import { pairKey } from '../util';
import { ids, type ModeDef } from './common';

export const swiss: ModeDef = {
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
    const byes = new Map<Id, number>(ranked.map((id) => [id, 0]));
    for (const m of t.matches) {
      const [a, b] = m.sides.map((s) => s.participantIds);
      if (m.bye) [...a, ...b].forEach((id) => byes.set(id, byes.get(id)! + 1));
      else played.add(pairKey(a[0], b[0]));
    }
    const matches: Match[] = [];
    if (ranked.length % 2) {
      // Bye goes to the lowest-ranked of those who have had the fewest.
      const fewest = Math.min(...byes.values());
      const pick = ranked.lastIndexOf(ranked.filter((id) => byes.get(id) === fewest).at(-1)!);
      matches.push(makeMatch(round, [ranked[pick]], []));
      ranked.splice(pick, 1);
    }
    for (const [a, b] of swissPairs(ranked, played)) matches.push(makeMatch(round, [a], [b]));
    return matches;
  },
  isFinished: () => false,
};
