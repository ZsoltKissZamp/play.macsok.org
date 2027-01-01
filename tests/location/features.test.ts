import { describe, expect, it } from 'vitest';
import { featureOn, featuresOf, parseFeatures, tabShown } from '../../shared/location/features';
import { rankingOf } from '../../shared/location/ranking';
import { usageOf } from '../../shared/location/usage';
import type { Game, LogEvent } from '../../shared/types';

const at = (s: string) => Date.parse(s);

describe('what a location switches', () => {
  it('starts as it comes; only known switches', () => {
    expect(featuresOf({})).toMatchObject({ usage: true, ranking: false, hoursExceptions: true, faultPhoto: true, intents: true, log: true });
    expect(featureOn({ features: { ranking: true } }, 'ranking')).toBe(true);
    expect(parseFeatures({ usage: false })).toEqual({ usage: false });
    for (const bad of [null, [], 'x', { other: true }, { usage: 1 }, { tables: false }]) expect(parseFeatures(bad)).toBeNull();
  });

  it('a tab is hidden when switched off; the tables, the details and the switches never are', () => {
    const f = featuresOf({ features: { intents: false, usage: false } });
    expect(['intents', 'usage'].map((x) => tabShown(f, x))).toEqual([false, false]);
    expect(['events', 'tables', 'details', 'features'].map((x) => tabShown(f, x))).toEqual([true, true, true, true]);
  });
});

describe('how much the tables are booked', () => {
  const tables = [
    { id: 't1', name: '#1', active: true },
    { id: 't2', name: '#2', active: true },
    { id: 't3', name: 'Régi', active: false },
  ];
  const ev = (kind: LogEvent['kind'], when: number, bookingId: string, userId: string, tableId: string, minutes?: number): LogEvent => ({
    kind, at: when, bookingId, userId, tableId, locationId: 'l', ...(minutes ? { data: { minutes } } : {}),
  });
  it('by table, and by the day and the hour there', () => {
    // Two weeks; Friday 2026-12-11 19:30 in Budapest, for an hour, and one ended early on another table.
    const log = [
      ev('approve', at('2026-12-11T18:30Z'), 'b1', 'a', 't1', 60),
      ev('approve', at('2026-12-11T18:00Z'), 'b2', 'b', 't2', 60),
      ev('end', at('2026-12-11T18:30Z'), 'b2', 'b', 't2'),
      ev('approve', at('2026-12-04T18:00Z'), 'b3', 'a', 't1', 30),
    ];
    const u = usageOf(log, tables, 'Europe/Budapest', at('2026-11-30T00:00Z'), at('2026-12-14T00:00Z'));
    expect(u).toMatchObject({ sessions: 3, minutes: 120, players: 2 });
    expect(u.tables).toEqual([
      { id: 't1', name: '#1', sessions: 2, minutes: 90 },
      { id: 't2', name: '#2', sessions: 1, minutes: 30 },
    ]);
    // 19:00–20:00 on two Fridays, two tables: 90 of 240 minutes; 20:00–21:00: 30 of 240.
    expect(u.grid[4][19]).toBeCloseTo(90 / 240);
    expect(u.grid[4][20]).toBeCloseTo(30 / 240);
    expect(u.grid.flat().filter((x) => x > 0)).toHaveLength(2);
  });
  it('nothing booked', () => {
    expect(usageOf([], [], 'Europe/Budapest', 0, 0)).toMatchObject({ sessions: 0, minutes: 0, players: 0, tables: [] });
  });
});

describe('the ranking', () => {
  const game = (when: number, winner: string, loser: string, x: Partial<Game> = {}): Game => ({
    id: `${when}${winner}${loser}`, locationId: 'l', tableId: 't1', bookingId: 'b', format: 'singles', at: when,
    sides: [[{ key: `u:${winner}`, userId: winner, name: winner }], [{ key: `u:${loser}`, userId: loser, name: loser }]],
    score: [10, 5], reportedBy: winner, status: 'confirmed', winLoss: true, userIds: [winner, loser], ...x,
  });
  it('the most wins first, then fewer matches; only those on it, only what counts', () => {
    const games = [
      game(1, 'a', 'b'), game(2, 'a', 'c'), game(3, 'b', 'c'), game(4, 'c', 'b'), game(5, 'd', 'a'),
      game(6, 'b', 'a', { status: 'pending' }), game(7, 'b', 'a', { status: 'final', winLoss: false }),
    ];
    const rows = (from?: number) => rankingOf('other', ['a', 'b', 'c', 'e'], [], games, from).map((r) => [r.place, r.userId, r.won, r.played]);
    expect(rows()).toEqual([[1, 'a', 2, 3], [2, 'b', 1, 3], [2, 'c', 1, 3]]);
    expect(rows(4)).toEqual([[1, 'c', 1, 1], [2, 'a', 0, 1], [2, 'b', 0, 1]]);
  });
});
