// Rounds: a round robin's schedule, as many rounds of it as the organizer wants.
import { circleRounds, makeMatch } from '../pairing';
import type { Match, Tournament } from '../types';
import { ids, type ModeDef } from './common';

export const rounds: ModeDef = {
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
