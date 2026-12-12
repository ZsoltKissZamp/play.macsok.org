import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS, DEFAULT_SETTINGS, type Formation, type ModeId, type Player, type Tournament } from '../../shared/engine/types';
import { doublePlaces } from '../../shared/engine/modes/double';
import { computeStandings } from '../../shared/engine/standings';
import { canEditMatch, createTournament, isComplete, recordResult, validateInput } from '../../shared/engine/tournament';
import { pairKey, seededRng } from '../../shared/engine/util';
import { WHIST_SIZES, whistSchedule } from '../../shared/engine/modes/whist';

const players = (n: number): Player[] =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, level: null, position: 'any', archived: false, createdAt: 0 }));

const input = (mode: ModeId, n: number, formation: Formation = 'single') => ({
  name: 't',
  eventId: 'e',
  mode,
  formation,
  players: players(n),
  tableIds: ['t1', 't2'],
  settings: DEFAULT_SETTINGS,
  options: { ...DEFAULT_OPTIONS, seeding: 'order' as const },
});
const make = (mode: ModeId, n: number, formation: Formation = 'single') => createTournament(input(mode, n, formation), seededRng(1));

/** Plays every open match; `pick` decides who wins (default: random). */
function playAll(t: Tournament, pick: (t: Tournament, aId: string, bId: string) => 0 | 1 = randomPick()): Tournament {
  for (let guard = 0; guard < 1000; guard++) {
    const m = t.matches.find((x) => x.status === 'pending' && x.sides.every((s) => s.participantIds.length) && canEditMatch(t, x));
    if (!m) return t;
    const w = pick(t, m.sides[0].participantIds[0], m.sides[1].participantIds[0]);
    t = recordResult(t, m.id, [w === 0 ? { a: 7, b: 3 } : { a: 3, b: 7 }]);
  }
  throw new Error('playAll did not converge');
}
function randomPick(seed = 5) {
  const rng = seededRng(seed);
  return () => (rng() < 0.5 ? 0 : 1) as 0 | 1;
}
const seedOf = (t: Tournament, id: string) => t.participants.find((p) => p.id === id)!.seed;

describe('double elimination', () => {
  for (const n of [3, 4, 5, 6, 7, 8, 11, 16]) {
    it(`finishes with ${n} participants, everyone but the champion lost twice`, () => {
      for (const seed of [1, 2, 3]) {
        const t = playAll(make('double_elimination', n), randomPick(seed));
        expect(isComplete(t)).toBe(true);
        const losses = new Map<string, number>();
        for (const m of t.matches.filter((x) => x.status === 'done' && !x.bye)) {
          const loser = m.sides[1 - (m.winner as number)].participantIds[0];
          losses.set(loser, (losses.get(loser) ?? 0) + 1);
        }
        const champs = t.participants.filter((p) => (losses.get(p.id) ?? 0) < 2);
        expect(champs).toHaveLength(1);
        expect(Math.max(...losses.values())).toBe(2);
        const places = doublePlaces(t);
        expect(places.size).toBe(n);
        expect(places.get(champs[0].id)).toBe(1);
        expect([...places.values()].filter((p) => p === 2)).toHaveLength(1);
      }
    });
  }

  it('skips the reset when the upper-bracket winner wins the final', () => {
    // Better seed always wins: seed 1 goes through the upper bracket and wins the final.
    const t = playAll(make('double_elimination', 8), (x, a, b) => (seedOf(x, a) < seedOf(x, b) ? 0 : 1));
    const reset = t.matches.find((m) => m.bracket?.stage === 'reset')!;
    expect(reset.bye).toBe(true);
    expect(isComplete(t)).toBe(true);
    const places = doublePlaces(t);
    expect(t.participants.filter((p) => places.get(p.id) === 1).map((p) => p.seed)).toEqual([1]);
    expect(t.participants.filter((p) => places.get(p.id) === 2).map((p) => p.seed)).toEqual([2]);
    expect(t.participants.filter((p) => places.get(p.id) === 3).map((p) => p.seed)).toEqual([3]);
  });

  it('plays the reset when the lower-bracket winner wins the first final', () => {
    let t = make('double_elimination', 4);
    // Everything except the final: better seed wins.
    t = playAll(t, (x, a, b) => {
      const final = x.matches.find((m) => m.bracket?.stage === 'final')!;
      const inFinal = final.sides.every((s) => s.participantIds.length) && final.status === 'pending' && final.sides[0].participantIds[0] === a;
      return inFinal ? 1 : seedOf(x, a) < seedOf(x, b) ? 0 : 1;
    });
    const reset = t.matches.find((m) => m.bracket?.stage === 'reset')!;
    expect(reset.bye).toBe(false);
    expect(reset.status).toBe('done');
    expect(isComplete(t)).toBe(true);
  });

  it('gives byes to the top seeds and lets the bye feed through the lower bracket', () => {
    const t = make('double_elimination', 5);
    const firstRound = t.matches.filter((m) => m.bracket?.stage === 'winners' && m.bracket.round === 1);
    const byeSeeds = firstRound.filter((m) => m.bye).map((m) => seedOf(t, m.sides.find((s) => s.participantIds.length)!.participantIds[0]));
    expect(byeSeeds.sort()).toEqual([1, 2, 3]);
    // Losers of three byes do not exist: lower round 1 has nothing playable yet.
    expect(t.matches.filter((m) => m.bracket?.stage === 'losers' && m.bracket.round === 1 && !m.bye)).toHaveLength(1);
  });

  it('re-resolves the bracket when an early result is corrected', () => {
    let t = make('double_elimination', 4);
    const first = t.matches.find((m) => m.bracket?.stage === 'winners' && m.bracket.round === 1)!;
    t = recordResult(t, first.id, [{ a: 7, b: 1 }]);
    const lower = () => t.matches.find((m) => m.bracket?.stage === 'losers' && m.bracket.round === 1)!;
    const before = lower().sides[0].participantIds[0];
    t = recordResult(t, first.id, [{ a: 1, b: 7 }]);
    expect(lower().sides[0].participantIds[0]).not.toBe(before);
  });

  it('works with drawn pairs', () => {
    const t = playAll(make('double_elimination', 12, 'draw_pairs'));
    expect(isComplete(t)).toBe(true);
  });
});

describe('whist', () => {
  for (const n of WHIST_SIZES) {
    it(`schedule for ${n}: partners once, opponents twice, nobody twice in a round`, () => {
      const rounds = whistSchedule(n);
      expect(rounds).toHaveLength(n % 4 === 1 ? n : n - 1);
      const partners = new Map<string, number>();
      const opponents = new Map<string, number>();
      const sitOuts = new Map<number, number>();
      for (const { games, sitOut } of rounds) {
        const seen = new Set<number>();
        for (const [a, b, c, d] of games) {
          for (const x of [a, b, c, d]) {
            expect(seen.has(x)).toBe(false);
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x).toBeLessThan(n);
            seen.add(x);
          }
          for (const [x, y] of [[a, b], [c, d]]) partners.set(pairKey(`${x}`, `${y}`), (partners.get(pairKey(`${x}`, `${y}`)) ?? 0) + 1);
          for (const [x, y] of [[a, c], [a, d], [b, c], [b, d]]) opponents.set(pairKey(`${x}`, `${y}`), (opponents.get(pairKey(`${x}`, `${y}`)) ?? 0) + 1);
        }
        if (sitOut !== null) {
          expect(seen.has(sitOut)).toBe(false);
          sitOuts.set(sitOut, (sitOuts.get(sitOut) ?? 0) + 1);
        }
        expect(seen.size + (sitOut === null ? 0 : 1)).toBe(n);
      }
      const pairs = (n * (n - 1)) / 2;
      expect(partners.size).toBe(pairs);
      expect([...partners.values()].every((v) => v === 1)).toBe(true);
      expect(opponents.size).toBe(pairs);
      expect([...opponents.values()].every((v) => v === 2)).toBe(true);
      if (n % 4 === 1) expect([...sitOuts.values()].every((v) => v === 1) && sitOuts.size === n).toBe(true);
    });
  }

  it('rejects player counts without a schedule', () => {
    expect(validateInput(input('whist', 6, 'rotating'))?.key).toBe('err_whist_size');
    expect(validateInput(input('whist', 8, 'rotating'))).toBeNull();
  });

  it('plays a whole 9-player whist and gives individual points', () => {
    const t = playAll(make('whist', 9, 'rotating'));
    expect(isComplete(t)).toBe(true);
    const rows = computeStandings(t);
    expect(rows).toHaveLength(9);
    // 18 games × 4 seats / 9 players = 8 games each (one round off).
    expect(rows.every((r) => r.played === 8)).toBe(true);
    expect(rows.reduce((s, r) => s + r.won, 0)).toBe(2 * 18);
  });
});
