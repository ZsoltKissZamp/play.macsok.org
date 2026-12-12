// Whist: individual tournament in doubles where every player partners every other
// player exactly once and plays against every other player exactly twice.
// Possible with 4k or 4k+1 players (with 4k+1, one player sits out each round).
//
// The schedules are cyclic: one "base round" is shifted through a group, every
// shift is one round.
//   4k+1 players: points are the group elements, the shift's own element sits out.
//   4k players:   points are the group Z_(n-1) plus one fixed point (∞, written -1).
// The base rounds below were found by computer search and are checked by the tests.
// 9 players has no solution over Z_9, so it uses the group Z_3 × Z_3.
import type { Id, Match, Tournament } from '../types';
import { fail, msg, type Msg } from '../msg';
import { makeMatch } from '../pairing';
import { allDone, type ModeDef } from './common';

type Game = [number, number, number, number]; // [a, b] vs [c, d]
const INF = -1;

const BASES: Record<number, Game[]> = {
  4: [[-1, 2, 0, 1]],
  5: [[1, 4, 2, 3]],
  8: [[-1, 4, 0, 6], [1, 3, 2, 5]],
  9: [[1, 2, 3, 6], [4, 8, 5, 7]], // Z_3 × Z_3, element = 3x + y
  12: [[-1, 2, 8, 9], [0, 5, 1, 3], [4, 7, 6, 10]],
  13: [[1, 8, 2, 12], [3, 11, 6, 10], [4, 5, 7, 9]],
  16: [[-1, 11, 7, 13], [0, 12, 3, 8], [1, 14, 2, 9], [4, 5, 6, 10]],
  17: [[1, 9, 15, 16], [2, 4, 8, 14], [3, 7, 6, 11], [5, 12, 10, 13]],
  20: [[-1, 0, 5, 17], [1, 11, 7, 12], [2, 3, 6, 14], [4, 8, 10, 13], [9, 15, 16, 18]],
  21: [[1, 5, 18, 19], [2, 12, 6, 14], [3, 9, 8, 11], [4, 20, 13, 15], [7, 16, 10, 17]],
  24: [[-1, 18, 9, 15], [0, 11, 1, 19], [2, 12, 14, 17], [3, 22, 8, 10], [4, 5, 6, 21], [7, 16, 13, 20]],
  25: [[1, 15, 3, 10], [2, 18, 12, 16], [4, 9, 5, 22], [6, 21, 7, 13], [8, 20, 23, 24], [11, 14, 17, 19]],
  28: [[-1, 19, 1, 16], [0, 10, 8, 24], [2, 26, 3, 22], [4, 18, 6, 13], [5, 14, 20, 21], [7, 11, 12, 17], [9, 15, 23, 25]],
  29: [[1, 22, 21, 27], [2, 9, 14, 17], [3, 4, 11, 16], [5, 19, 15, 25], [6, 10, 8, 28], [7, 24, 18, 20], [12, 23, 13, 26]],
  32: [[-1, 12, 9, 29], [0, 3, 18, 19], [1, 27, 23, 25], [2, 14, 11, 26], [4, 22, 5, 30], [6, 28, 7, 17], [8, 15, 13, 21], [10, 24, 16, 20]],
};

export const WHIST_SIZES = Object.keys(BASES).map(Number);

export function whistSizeProblem(n: number): Msg | null {
  return BASES[n] ? null : msg('err_whist_size', { sizes: WHIST_SIZES.join(', ') });
}

/** The schedule as point numbers 0..n-1: rounds of games, plus who sits out. */
export function whistSchedule(n: number): Array<{ games: Game[]; sitOut: number | null }> {
  const base = BASES[n];
  if (!base) fail('err_whist_size', { sizes: WHIST_SIZES.join(', ') });
  const m = n % 4 === 1 ? n : n - 1;
  const shift =
    n === 9
      ? (x: number, i: number) => 3 * ((Math.floor(x / 3) + Math.floor(i / 3)) % 3) + ((x + i) % 3)
      : (x: number, i: number) => (x + i) % m;
  // ∞ becomes point n-1.
  const point = (x: number, i: number) => (x === INF ? n - 1 : shift(x, i));
  return Array.from({ length: m }, (_, i) => ({
    games: base.map((g) => g.map((x) => point(x, i)) as Game),
    sitOut: n % 4 === 1 ? shift(0, i) : null,
  }));
}

export function startWhist(t: Tournament): Match[] {
  const ids: Id[] = [...t.participants].sort((a, b) => a.seed - b.seed).map((p) => p.id);
  return whistSchedule(ids.length).flatMap(({ games, sitOut }, r) => [
    ...games.map(([a, b, c, d]) => makeMatch(r + 1, [ids[a], ids[b]], [ids[c], ids[d]])),
    ...(sitOut === null ? [] : [makeMatch(r + 1, [ids[sitOut]], [])]),
  ]);
}

export const whist: ModeDef = {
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
