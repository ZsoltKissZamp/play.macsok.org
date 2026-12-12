import { describe, expect, it } from 'vitest';
import { endsLate, estimate, matchMinutes, usualRounds } from '../../shared/engine/estimate';
import { DEFAULT_OPTIONS, DEFAULT_SETTINGS, type Formation, type ModeId, type ModeOptions } from '../../shared/engine/types';
import type { NewTournamentInput } from '../../shared/engine/tournament';

const input = (mode: ModeId, n: number, tables: number, options: Partial<ModeOptions> = {}, formation: Formation = 'single'): NewTournamentInput => ({
  name: 't',
  eventId: 'e',
  mode,
  formation,
  players: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, level: null, position: 'any', archived: false, createdAt: 0 })),
  tableIds: Array.from({ length: tables }, (_, i) => `t${i}`),
  settings: DEFAULT_SETTINGS,
  options: { ...DEFAULT_OPTIONS, ...options },
});

describe('how long a tournament takes', () => {
  it('tells when it would end after the time there is', () => {
    const MIN = 60_000;
    const time = { startsAt: 100 * MIN, endsAt: 160 * MIN };
    expect(endsLate(60, time, 0)).toBeNull();
    expect(endsLate(64, time, 0)).toBeNull(); // only an estimate
    expect(endsLate(90, time, 0)).toBe(190 * MIN);
    // Started late: from now on.
    expect(endsLate(60, time, 130 * MIN)).toBe(190 * MIN);
    expect(endsLate(30, time, 130 * MIN)).toBeNull();
  });

  it('counts a round robin, and twice as much back and forth', () => {
    expect(estimate(input('round_robin', 4, 2), 5)).toEqual({ matches: 6, turns: 3 });
    expect(estimate(input('round_robin', 4, 2, { doubleRound: true }), 5)).toEqual({ matches: 12, turns: 6 });
    expect(estimate(input('round_robin', 4, 1), 5)).toEqual({ matches: 6, turns: 6 });
    // More tables than matches at the same time do not help.
    expect(estimate(input('round_robin', 4, 9), 5)).toEqual({ matches: 6, turns: 3 });
    // Two groups of four.
    expect(estimate(input('round_robin', 8, 4, { groups: 2 }), 5)).toEqual({ matches: 12, turns: 3 });
  });

  it('plays a knockout through, round after round', () => {
    expect(estimate(input('elimination', 8, 4, { thirdPlace: false }), 5)).toEqual({ matches: 7, turns: 3 });
    expect(estimate(input('elimination', 8, 4, { thirdPlace: true }), 5)).toEqual({ matches: 8, turns: 3 });
    expect(estimate(input('elimination', 8, 1, { thirdPlace: false }), 5)).toEqual({ matches: 7, turns: 7 });
    // Byes are no matches.
    expect(estimate(input('elimination', 5, 4, { thirdPlace: false }), 5)?.matches).toBe(4);
    // Everyone but the winner loses twice; the winner maybe once.
    const double = estimate(input('double_elimination', 8, 4), 5)!.matches;
    expect([14, 15]).toContain(double);
  });

  it('multiplies the rounds of a mode without an end', () => {
    expect(estimate(input('swiss', 9, 2), 4)).toEqual({ matches: 16, turns: 8 });
    expect(estimate(input('monster_dyp', 10, 2, {}, 'rotating'), 5)).toEqual({ matches: 10, turns: 5 });
    expect(usualRounds('swiss', 16)).toBe(4);
    expect(usualRounds('swiss', 4)).toBe(3);
    expect(usualRounds('monster_dyp', 16)).toBe(5);
  });

  it('plays the last one standing until one is left, the same every time', () => {
    const x = estimate(input('last_one_standing', 8, 2, { lives: 3 }, 'rotating'), 5)!;
    // Two lose a life in each match of four.
    expect(x.matches).toBeGreaterThanOrEqual(11);
    expect(x.matches).toBeLessThanOrEqual(24);
    expect(estimate(input('last_one_standing', 8, 2, { lives: 3 }, 'rotating'), 5)).toEqual(x);
  });

  it('works with quick results and more sets, and says nothing when it cannot start', () => {
    const quick = { ...input('elimination', 4, 1, { thirdPlace: false }), settings: { ...DEFAULT_SETTINGS, scoring: 'quick' as const, winningSets: 3 } };
    expect(estimate(quick, 5)?.matches).toBe(3);
    const sets = { ...input('elimination', 4, 1, { thirdPlace: false }), settings: { ...DEFAULT_SETTINGS, winningSets: 3 } };
    expect(estimate(sets, 5)?.matches).toBe(3);
    expect(estimate(input('swiss', 1, 1), 5)).toBeNull();
    expect(estimate(input('swiss', 8, 0), 5)).toBeNull();
  });

  it('is quick with many players', () => {
    const at = performance.now();
    for (const m of ['round_robin', 'elimination', 'double_elimination'] as const) estimate(input(m, 64, 3, { doubleRound: true }), 5);
    estimate(input('last_one_standing', 40, 3, { lives: 10 }, 'rotating'), 5);
    expect(performance.now() - at).toBeLessThan(2000);
  });

  it('guesses a match’s length from its rules', () => {
    expect(matchMinutes(DEFAULT_SETTINGS)).toBe(8);
    expect(matchMinutes({ ...DEFAULT_SETTINGS, goalsToWin: 5 })).toBe(6);
    expect(matchMinutes({ ...DEFAULT_SETTINGS, goalsToWin: 5, winningSets: 2 })).toBe(12);
    expect(matchMinutes({ ...DEFAULT_SETTINGS, scoring: 'quick' })).toBe(10);
  });
});
