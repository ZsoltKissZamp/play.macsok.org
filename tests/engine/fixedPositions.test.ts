// Fixed positions: everybody plays once in each of the four positions at the table, whoever they play with.
import { describe, expect, it } from 'vitest';
import { positionOf, sideLabel, TABLE_POSITIONS } from '../../shared/engine/positions';
import { createTournament, validateInput, type NewTournamentInput } from '../../shared/engine/tournament';
import { DEFAULT_OPTIONS, DEFAULT_SETTINGS, type Formation, type Tournament } from '../../shared/engine/types';
import { pairKey, seededRng } from '../../shared/engine/util';

const input = (n: number, formation: Formation = 'rotating', positionTimes?: number): NewTournamentInput => {
  const players = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, level: null, position: 'any' as const, archived: false, createdAt: 0 }));
  return {
    name: 'x', eventId: 'e', mode: 'fixed_positions', formation, players, tableIds: ['t'], settings: DEFAULT_SETTINGS,
    options: { ...DEFAULT_OPTIONS, ...(positionTimes ? { positionTimes } : {}) },
    ...(formation === 'fixed_pairs' ? { pairs: Array.from({ length: n / 2 }, (_, i): [string, string] => [`p${2 * i}`, `p${2 * i + 1}`]) } : {}),
  };
};
const make = (...args: Parameters<typeof input>) => createTournament(input(...args), seededRng(args[0]));

/** How many times each player is in each position. */
function countOf(t: Tournament) {
  const count = new Map<string, number>();
  for (const m of t.matches)
    for (const id of t.participants.flatMap((p) => p.playerIds)) {
      const at = positionOf(t, m, id);
      if (at) count.set(`${id} ${at}`, (count.get(`${id} ${at}`) ?? 0) + 1);
    }
  return count;
}
const oncePerRound = (t: Tournament) =>
  [...new Set(t.matches.map((m) => m.round))].every((r) => {
    const all = t.matches.filter((m) => m.round === r).flatMap((m) => m.sides.flatMap((s) => s.participantIds));
    return new Set(all).size === all.length;
  });
/** The partners of the one with the fewest different ones. */
const fewestPartners = (t: Tournament) =>
  Math.min(...t.participants.map((p) => new Set(t.matches.flatMap((m) => m.sides.map((s) => s.participantIds)).filter((ids) => ids.includes(p.id)).flat()).size - 1));

describe('a new partner in every match', () => {
  for (const n of [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 24, 31, 64])
    it(`${n} players: everybody once in every position, in as many matches as players and as few rounds as possible`, () => {
      const t = make(n);
      expect(t.matches).toHaveLength(n);
      const count = countOf(t);
      expect(count.size).toBe(n * TABLE_POSITIONS.length);
      expect(new Set(count.values())).toEqual(new Set([1]));
      expect(oncePerRound(t)).toBe(true);
      expect(Math.max(...t.matches.map((m) => m.round))).toBe(Math.ceil(n / Math.floor(n / 4)));
      // Of four, three different partners cannot be had with everybody once in every position.
      expect(fewestPartners(t)).toBe(n === 4 ? 2 : 4);
    });

  it('nobody meets the same people again and again when there are others', () => {
    const t = make(16);
    const met = new Map<string, number>();
    for (const m of t.matches) {
      const [a, b] = m.sides.map((s) => s.participantIds);
      for (const x of a) for (const y of b) met.set(pairKey(x, y), (met.get(pairKey(x, y)) ?? 0) + 1);
    }
    expect(Math.max(...met.values())).toBe(1);
  });

  it('more times around: all of it is there at the start, and of four everybody plays with everybody', () => {
    const t = make(4, 'rotating', 3);
    expect(t.matches).toHaveLength(12);
    expect(new Set(countOf(t).values())).toEqual(new Set([3]));
    expect(fewestPartners(t)).toBe(3);
  });
});

describe('the same partner all along', () => {
  for (const formation of ['fixed_pairs', 'draw_pairs'] as const)
    it(`${formation}: the two change places, and the sides too`, () => {
      for (const teams of [2, 3, 4, 5, 8, 9]) {
        const t = make(teams * 2, formation);
        expect(t.matches).toHaveLength(teams * 2);
        const count = countOf(t);
        expect(count.size).toBe(teams * 2 * TABLE_POSITIONS.length);
        expect(new Set(count.values())).toEqual(new Set([1]));
        expect(oncePerRound(t)).toBe(true);
      }
    });

  it('needs two teams; with a new partner in every match, four players', () => {
    expect(validateInput(input(4, 'fixed_pairs'))).toBeNull();
    expect(validateInput(input(2, 'fixed_pairs'))).toEqual({ key: 'err_min_pairs', params: { n: 2 } });
    expect(validateInput(input(3))).toEqual({ key: 'err_min_players', params: { n: 4 } });
  });
});

it('only at a foosball table', () => {
  expect(validateInput({ ...input(4), sport: 'darts' })?.key).toBe('err_foosball_only');
});

it('the one in front is written first, in a team too', () => {
  const t = make(4, 'fixed_pairs');
  const first = t.participants[0];
  const names = t.matches.map((m) => m.sides.find((s) => s.participantIds[0] === first.id)!).map((s) => [s.front, sideLabel(t, s)]);
  const [a, b] = first.name.split(' / ');
  for (const [front, label] of names) expect(label).toBe(front === 0 ? `${a} & ${b}` : `${b} & ${a}`);
  expect(names.filter(([front]) => front === 0)).toHaveLength(2);
  // Where the positions are left to the players, the team is called what it always is.
  expect(sideLabel(t, { participantIds: [first.id] })).toBe(first.name);
  expect(positionOf({ ...t, matches: [] }, { ...t.matches[0], sides: [{ participantIds: [first.id] }, { participantIds: [] }] }, first.playerIds[0])).toBeUndefined();
});
