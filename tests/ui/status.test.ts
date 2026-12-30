import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeRes } from '../../shared/api';
import { forgetReturn, insidePath, keepReturn, readReturn } from '../../src/app/afterVerify';
import { meDelay, statusItems } from '../../src/app/status';

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const me = (x: Partial<MeRes>): MeRes => ({ user: null, activity: null, barOf: [], manageOf: [], myEvents: [], myNow: [], canCreateLocation: false, sports: [], google: false, timeZone: 'Europe/Bucharest', serverNow: NOW, ...x });
const queue = (x: object) => ({ locationId: 'l', locationName: 'Klub', tableName: 'Asztal 1', qrToken: 'q1', position: 1, offered: false, ...x });
const booking = (x: object) => ({ kind: 'booking' as const, locationName: 'Klub', qrToken: 'q2', tableName: 'Asztal 2', endsAt: NOW + 30 * MIN, tz: null, pending: false, ...x });
const cup = { kind: 'tournament' as const, locationName: 'Klub', eventId: 'e', tournamentId: 't', eventName: 'Kupa', name: 'Egyéni' };

describe('what goes on now', () => {
  it('nothing for a guest, or for who does nothing', () => {
    expect(statusItems(null, NOW)).toEqual([]);
    expect(statusItems(me({ activity: { overdueBalls: 0 } }), NOW)).toEqual([]);
  });

  it('the most urgent first', () => {
    const all = me({
      activity: { overdueBalls: 0, queue: queue({ offered: true, offerUntil: NOW + 2 * MIN }), ballDue: { locationName: 'Klub', tableName: 'Asztal 3', sport: 'foosball' } },
      myNow: [cup, booking({}), booking({ qrToken: 'q4', pending: true }), booking({ qrToken: 'q5', kind: 'game', endsAt: NOW + 4 * MIN }), { ...cup, tournamentId: 't2', match: { tableName: 'Asztal 1', opponent: 'Kati' } }],
    });
    expect(statusItems(all, NOW).map((x) => x.kind)).toEqual(['offer', 'ball', 'ending', 'match', 'pending', 'running', 'tournament']);
    expect(statusItems(all, NOW).map((x) => x.to)).toEqual(['/t/q1', undefined, '/t/q5', '/e/e/t/t2', '/t/q4', '/t/q2', '/e/e/t/t']);
  });

  it('what is over since the last look is not shown', () => {
    const old = me({ activity: { overdueBalls: 0, queue: queue({ offered: true, offerUntil: NOW }) }, myNow: [booking({ endsAt: NOW })] });
    expect(statusItems(old, NOW)).toEqual([]);
  });

  it('looked at often only while waiting for somebody', () => {
    const act = (x: object) => me({ activity: { overdueBalls: 0, ...x } });
    const b = { locationId: 'l', locationName: 'Klub', tableName: 'A', qrToken: 'q', endsAt: NOW + 30 * MIN, ball: 'out' as const, pending: false };
    expect(meDelay(null, NOW)).toBe(60_000);
    expect(meDelay(act({ booking: b }), NOW)).toBe(60_000);
    expect(meDelay(act({ booking: { ...b, pending: true } }), NOW)).toBe(10_000);
    expect(meDelay(act({ booking: { ...b, endsAt: NOW + 30_000 } }), NOW)).toBe(10_000);
    expect(meDelay(act({ queue: queue({}) }), NOW)).toBe(10_000);
    expect(meDelay(act({ ballDue: { locationName: 'K', tableName: 'A', sport: 'foosball' } }), NOW)).toBe(10_000);
  });
});

describe('the way back after confirming the email', () => {
  const kept = new Map<string, string>();
  beforeEach(() => vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }));
  afterEach(() => {
    vi.unstubAllGlobals();
    kept.clear();
  });

  it('only paths inside the app', () => {
    for (const ok of ['/', '/t/abc', '/e/1?tab=play']) expect(insidePath(ok)).toBe(true);
    for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', '', null, 3]) expect(insidePath(bad)).toBe(false);
    keepReturn({ path: '//evil.example' });
    keepReturn({ path: '/' });
    expect(kept.size).toBe(0);
  });

  it('is kept for a day, until it is used', () => {
    keepReturn({ path: '/t/abc', name: 'Asztal 1' });
    expect(readReturn()).toEqual({ path: '/t/abc', name: 'Asztal 1' });
    expect(readReturn(Date.now() + 25 * 60 * MIN)).toBeNull();
    forgetReturn();
    expect(readReturn()).toBeNull();
  });

  it('something else in the storage is no way back', () => {
    for (const x of ['{', 'null', '{"path":"//evil.example","at":9999999999999}', '{"path":"/t/a"}']) {
      kept.set('play_after_verify', x);
      expect(readReturn()).toBeNull();
    }
  });
});
