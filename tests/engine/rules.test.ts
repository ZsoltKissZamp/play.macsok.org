// The small print of the engine: what counts as a result, ties in the table, what is refused.
import { describe, expect, it } from 'vitest';
import { bracketPlaces, modeById } from '../../shared/engine/modes';
import { whistSchedule } from '../../shared/engine/modes/whist';
import { Fail } from '../../shared/errors';
import { evaluateSets, formatScore, goals } from '../../shared/engine/result';
import { computeStandings } from '../../shared/engine/standings';
import { assignTables, canEditMatch, canStartNextRound, clearResult, createTournament, finishTournament, recordResult, reopenTournament, setTables, startNextRound, validateInput } from '../../shared/engine/tournament';
import { DEFAULT_OPTIONS, DEFAULT_SETTINGS, type Formation, type Match, type MatchSettings, type ModeId, type ModeOptions, type Tournament } from '../../shared/engine/types';
import { seededRng } from '../../shared/engine/util';

const people = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, level: null, position: 'any' as const, archived: false, createdAt: 0 }));
const input = (mode: ModeId, n: number, settings: Partial<MatchSettings> = {}, options: Partial<ModeOptions> = {}, formation: Formation = modeById(mode).formations[0]) => ({
  name: 'Kupa', eventId: 'e', mode, formation, players: people(n), tableIds: ['t1', 't2'],
  settings: { ...DEFAULT_SETTINGS, goalsToWin: 5, ...settings }, options: { ...DEFAULT_OPTIONS, seeding: 'order' as const, ...options },
});
const make = (...x: Parameters<typeof input>) => createTournament(input(...x), seededRng(1), 1);
const key = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Fail || (e as { key?: string }).key) return (e as { key: string }).key;
    throw e;
  }
};
const nameOf = (t: Tournament, id: string) => t.participants.find((p) => p.id === id)!.name;
/** Plays the match of these two: the first one's score first. */
const play = (t: Tournament, a: string, b: string, sa: number, sb: number) => {
  for (const m of t.matches) {
    const [x, y] = m.sides.map((s) => s.participantIds.map((id) => nameOf(t, id)).join());
    if (m.status !== 'pending') continue;
    if (x === a && y === b) return recordResult(t, m.id, [{ a: sa, b: sb }]);
    if (x === b && y === a) return recordResult(t, m.id, [{ a: sb, b: sa }]);
  }
  throw new Error(`${a} and ${b} have no match`);
};
const table = (t: Tournament) => computeStandings(t).map((r) => `${r.rank}. ${r.name} ${r.points}`);

describe('a result', () => {
  const s = { ...DEFAULT_SETTINGS, goalsToWin: 5 };
  it('what is none', () => {
    expect(evaluateSets([], s).error?.key).toBe('err_no_result');
    for (const bad of [{ a: -1, b: 5 }, { a: 5, b: -1 }, { a: 1.5, b: 5 }, { a: 5, b: NaN }]) expect(evaluateSets([bad], s).error?.key).toBe('err_bad_score');
    expect(evaluateSets([{ a: 3, b: 3 }], s).error?.key).toBe('err_no_draw');
    expect(evaluateSets([{ a: 3, b: 3 }], { ...s, allowDraw: true })).toEqual({ ok: true, winner: 'draw' });
    // Of two sets one each: not decided yet.
    expect(evaluateSets([{ a: 5, b: 3 }, { a: 1, b: 5 }], { ...s, winningSets: 2 }).error).toMatchObject({ key: 'err_need_sets', params: { n: 2 } });
  });

  it('as text, and its goals', () => {
    const words = { bye: 'szabad', draw: 'döntetlen' };
    const m = (x: Partial<Match>) => ({ id: 'm', round: 1, sides: [{ participantIds: ['a'] }, { participantIds: ['b'] }], bye: false, tableId: null, sets: [], winner: null, status: 'done', ...x }) as Match;
    const quick = { ...s, scoring: 'quick' as const };
    expect(formatScore(m({ bye: true }), s, words)).toBe('szabad');
    expect(formatScore(m({ status: 'pending' }), s, words)).toBe('–');
    expect(formatScore(m({ sets: [{ a: 5, b: 3 }, { a: 2, b: 5 }], winner: 0 }), s, words)).toBe('5:3, 2:5');
    expect([0, 1, 'draw'].map((winner) => formatScore(m({ winner: winner as 0 }), quick, words))).toEqual(['1 : 0', '0 : 1', 'döntetlen']);
    expect(goals(m({ sets: [{ a: 5, b: 3 }, { a: 2, b: 5 }] }), s)).toEqual([7, 8]);
    expect(goals(m({ sets: [{ a: 1, b: 0 }] }), quick)).toEqual([0, 0]);
  });
});

describe('the table', () => {
  it('a draw, and equal in everything: a shared place, and none after it', () => {
    let t = make('round_robin', 4, { allowDraw: true });
    t = play(t, 'P1', 'P2', 4, 4);
    t = play(t, 'P1', 'P3', 5, 0);
    t = play(t, 'P2', 'P3', 5, 0);
    const { pointsWin: w, pointsDraw: d } = t.settings;
    expect(computeStandings(t).slice(0, 2)).toMatchObject([{ name: 'P1', drawn: 1, won: 1, points: w + d, rank: 1 }, { name: 'P2', rank: 1 }]);
    expect(table(t)[2]).toBe('3. P4 0');
    expect(table(t)[3]).toBe('4. P3 0');
  });

  it('a bye counts as a win only when asked for', () => {
    for (const rateByes of [false, true]) {
      const t = make('swiss', 3, { rateByes });
      expect(computeStandings(t).find((r) => r.byes)).toMatchObject({ name: 'P3', played: rateByes ? 1 : 0, won: rateByes ? 1 : 0, points: rateByes ? t.settings.pointsWin : 0 });
    }
  });

  it('only who won is entered: no goals', () => {
    let t = make('round_robin', 2, { scoring: 'quick' });
    t = play(t, 'P1', 'P2', 1, 0);
    expect(computeStandings(t)[0]).toMatchObject({ name: 'P1', won: 1, goalsFor: 0, goalsAgainst: 0 });
  });

  it('groups: a place in each', () => {
    const t = make('round_robin', 8, {}, { groups: 2 });
    expect(computeStandings(t).map((r) => [r.group, r.rank])).toEqual([0, 1].flatMap((g) => [1, 1, 1, 1].map((r) => [g, r])));
  });

  it('a match that names somebody who is not there is left out', () => {
    const t = make('round_robin', 2);
    const stray = (m: Match): Match => ({ ...m, id: 'x', sides: [{ participantIds: ['nobody'] }, { participantIds: [] }], bye: true, status: 'done', winner: 0 });
    expect(table({ ...t, matches: [...t.matches, stray(t.matches[0]), { ...stray(t.matches[0]), bye: false }] })).toEqual(['1. P1 0', '1. P2 0']);
  });
});

describe('what is refused', () => {
  it('a tournament that cannot be', () => {
    expect(validateInput(input('elimination', 4))).toBeNull();
    expect(validateInput(input('elimination', 4, {}, {}, 'rotating'))?.key).toBe('err_formation');
    expect(validateInput(input('elimination', 5, {}, {}, 'draw_pairs'))?.key).toBe('err_even_pairs');
    expect(validateInput(input('elimination', 4, {}, {}, 'fixed_pairs'))?.key).toBe('err_all_paired');
    expect(validateInput(input('elimination', 1))?.key).toBe('err_min_players');
    expect(validateInput(input('elimination', 2, {}, {}, 'draw_pairs'))?.key).toBe('err_min_pairs');
    expect(validateInput({ ...input('elimination', 4), tableIds: [] })?.key).toBe('err_no_table');
    expect(validateInput(input('whist', 6))?.key).toBe('err_whist_size');
    expect(key(() => whistSchedule(6))).toBe('err_whist_size');
  });

  it('results: of no match, of a past round, of a finished tournament', () => {
    let t = make('swiss', 4);
    const first = t.matches[0];
    const s = [{ a: 5, b: 0 }];
    expect(key(() => recordResult(t, 'x', s))).toBe('err_no_match');
    expect(key(() => recordResult(t, first.id, [{ a: 3, b: 3 }]))).toBe('err_no_draw');
    expect(key(() => startNextRound(t))).toBe('err_next_round');
    for (const m of t.matches) t = recordResult(t, m.id, s);
    expect(canStartNextRound(t)).toBe(true);
    const done = finishTournament(t, 7);
    expect(key(() => recordResult(done, first.id, s))).toBe('err_locked');
    expect(clearResult(done, first.id)).toBe(done);
    expect(reopenTournament(done)).toMatchObject({ status: 'running', finishedAt: undefined });
    t = startNextRound(t);
    expect(key(() => recordResult(t, first.id, s))).toBe('err_locked');
    expect(clearResult(t, 'x')).toBe(t);
  });

  it('a bracket: no result before both are known, none changed after the next match', () => {
    let t = make('elimination', 4);
    const [one, two, final] = t.matches;
    expect(canEditMatch(t, final)).toBe(false);
    t = recordResult(t, one.id, [{ a: 5, b: 0 }]);
    t = recordResult(t, two.id, [{ a: 5, b: 0 }]);
    t = recordResult(t, one.id, [{ a: 0, b: 5 }]); // corrected in time: another one is in the final
    expect(nameOf(t, t.matches[2].sides[0].participantIds[0])).toBe('P4');
    t = recordResult(t, final.id, [{ a: 5, b: 0 }]);
    expect(key(() => recordResult(t, one.id, [{ a: 5, b: 0 }]))).toBe('err_locked');
    expect(bracketPlaces(t).get(t.participants[3].id)).toBe(1);
  });
});

describe('the tables', () => {
  const at = (t: Tournament) => t.matches.filter((m) => m.status === 'pending' && m.tableId).map((m) => m.tableId);
  it('a result taken back: the match waits if its table is taken, and has it back if it is free', () => {
    let t = make('round_robin', 4);
    const first = t.matches.find((m) => m.tableId === 't1')!;
    t = recordResult(t, first.id, [{ a: 5, b: 0 }]);
    const again = clearResult(t, first.id);
    expect(new Set(at(again)).size).toBe(at(again).length);
    // With nobody after it, the same table.
    let two = make('round_robin', 2);
    two = setTables(two, ['t2', 't1']);
    const had = two.matches[0].tableId;
    two = clearResult(recordResult(two, two.matches[0].id, [{ a: 5, b: 0 }]), two.matches[0].id);
    expect(two.matches[0].tableId).toBe(had);
    // Its table is no longer the tournament's: another one.
    let gone = recordResult(two, two.matches[0].id, [{ a: 5, b: 0 }]);
    gone = clearResult(setTables(gone, ['t9']), two.matches[0].id);
    expect(gone.matches[0].tableId).toBe('t9');
  });

  it('two on one table, saved before this was mended: the first one stays', () => {
    const t = make('round_robin', 4);
    const twice = assignTables({ ...t, tableIds: ['t1'], matches: t.matches.map((m) => ({ ...m, tableId: 't1' })) });
    expect(at(twice)).toEqual(['t1']);
    expect(twice.matches[0].tableId).toBe('t1');
  });
});
