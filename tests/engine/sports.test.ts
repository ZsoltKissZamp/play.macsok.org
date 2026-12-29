// A sport's own rules: what it starts from, sets won two ahead, and the order of the standings.
import { describe, expect, it } from 'vitest';
import { matchMinutes } from '../../shared/engine/estimate';
import { evaluateSets } from '../../shared/engine/result';
import { settingsFor, unitOf } from '../../shared/engine/sports';
import { computeStandings } from '../../shared/engine/standings';
import { createTournament, recordResult } from '../../shared/engine/tournament';
import { DEFAULT_OPTIONS, DEFAULT_SETTINGS, type MatchSettings, type SetScore } from '../../shared/engine/types';
import { matchOutcome } from '../../shared/account/stats';
import { type Sport, SPORTS } from '../../shared/types';

const set = (a: number, b: number): SetScore => ({ a, b });
const make = (sport: Sport, n = 3) =>
  createTournament(
    {
      name: 't',
      eventId: 'e',
      mode: 'round_robin',
      sport,
      formation: 'single',
      players: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, level: null, position: 'any' as const, archived: false, createdAt: 0 })),
      tableIds: ['t'],
      settings: settingsFor(sport),
      options: DEFAULT_OPTIONS,
    },
    () => 0.5,
    0,
  );

describe("a sport's rules", () => {
  it('foosball is as it was, the others have their own', () => {
    expect(settingsFor('foosball')).toEqual(DEFAULT_SETTINGS);
    expect(settingsFor('table_tennis')).toMatchObject({ goalsToWin: 11, winningSets: 3, winBy: 2 });
    expect(unitOf('darts')).toBe('legs');
    expect(make('foosball')).not.toHaveProperty('sport');
    expect(make('darts').sport).toBe('darts');
    for (const s of SPORTS) {
      expect(matchMinutes(settingsFor(s), s)).toBeGreaterThanOrEqual(8);
      expect(matchMinutes(settingsFor(s), s)).toBeLessThanOrEqual(30);
    }
  });

  it('a table tennis set ends at 11, or two ahead past it', () => {
    const s = settingsFor('table_tennis');
    const ok = (...x: SetScore[]) => evaluateSets(x, s);
    expect(ok(set(11, 9), set(12, 10), set(11, 0))).toMatchObject({ ok: true, winner: 0 });
    expect(ok(set(11, 9), set(9, 11), set(15, 13), set(7, 11), set(10, 12))).toMatchObject({ ok: true, winner: 1 });
    for (const bad of [set(11, 10), set(12, 9), set(13, 10), set(10, 8), set(11, 11)]) {
      expect(ok(bad, set(11, 0), set(11, 0)).error).toEqual({ key: 'err_set_by_two', params: { n: 11 } });
    }
    expect(ok(set(11, 9), set(11, 9)).error?.key).toBe('err_need_sets');
    // Switched off: any score is taken.
    expect(evaluateSets([set(11, 10), set(11, 10), set(11, 10)], { ...s, winBy: 1 }).ok).toBe(true);
  });

  it('two ahead in the deciding set only: the others end as without the rule', () => {
    const s: MatchSettings = { ...DEFAULT_SETTINGS, goalsToWin: 5, winningSets: 2, winBy: 2, winByIn: 'last' };
    const ok = (...x: SetScore[]) => evaluateSets(x, s);
    expect(ok(set(5, 4), set(5, 4))).toMatchObject({ ok: true, winner: 0 });
    expect(ok(set(5, 4), set(4, 5)).error?.key).toBe('err_need_sets');
    for (const last of [set(6, 4), set(5, 3), set(7, 5)]) expect(ok(set(5, 4), set(4, 5), last)).toMatchObject({ ok: true, winner: 0 });
    for (const last of [set(5, 4), set(6, 5), set(7, 4)]) expect(ok(set(5, 4), set(4, 5), last).error).toEqual({ key: 'err_last_set_by_two', params: { n: 5 } });
    // In each set, as before.
    expect(evaluateSets([set(5, 4), set(5, 4)], { ...s, winByIn: undefined }).error?.key).toBe('err_set_by_two');
    // To three sets: the fifth is the deciding one, not the third.
    const long = { ...s, winningSets: 3 };
    expect(evaluateSets([set(5, 4), set(4, 5), set(5, 4), set(5, 4)], long)).toMatchObject({ ok: true, winner: 0 });
    expect(evaluateSets([set(5, 4), set(4, 5), set(5, 4), set(4, 5), set(5, 4)], long).error?.key).toBe('err_last_set_by_two');
    // The winner only: no scores to look at.
    expect(evaluateSets([set(1, 0)], { ...s, scoring: 'quick' }).ok).toBe(true);
  });

  it('where sets count, they go before the points; a table tennis point is no goal', () => {
    let t = make('table_tennis');
    const results: Record<string, SetScore[]> = {
      // Everyone wins once: p0 3:2 sets, p1 3:0 and p2 3:1, but p2 has by far the most points.
      'p0-p1': [set(11, 9), set(11, 9), set(0, 11), set(0, 11), set(11, 9)],
      'p1-p2': [set(11, 9), set(11, 9), set(11, 9)],
      'p2-p0': [set(11, 0), set(11, 0), set(9, 11), set(11, 0)],
    };
    for (const m of t.matches) {
      const ids = m.sides.map((x) => t.participants.find((p) => p.id === x.participantIds[0])!.playerIds[0]);
      const r = results[ids.join('-')];
      const sets = r ?? results[[...ids].reverse().join('-')].map((x) => set(x.b, x.a));
      t = recordResult(t, m.id, sets);
    }
    const rows = computeStandings(t);
    const who = rows.map((r) => t.participants.find((p) => p.id === r.participantId)!.playerIds[0]);
    expect(who).toEqual(['p1', 'p2', 'p0']);
    expect(rows.map((r) => r.sets)).toEqual([2, -1, -1]);
    const o = matchOutcome(t, t.matches[0], 'p0') ?? matchOutcome(t, t.matches[1], 'p0');
    expect(o).toMatchObject({ goalsFor: 0, goalsAgainst: 0 });
  });
});
