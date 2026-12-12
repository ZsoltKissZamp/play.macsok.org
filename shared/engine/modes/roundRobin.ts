// Round robin: everyone against everyone, in groups if asked for, once or twice.
import { circleRounds, makeMatch, snakeGroups } from '../pairing';
import type { Id, Match } from '../types';
import { allDone, ids, type ModeDef } from './common';

export const roundRobin: ModeDef = {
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
