// A tournament at a booking: what is left when its table, its players or its booking are gone.
import { describe, expect, it } from 'vitest';
import { finishTournament } from '../../shared/engine/tournament';
import { Fail } from '../../shared/errors';
import * as E from '../../shared/events';
import * as C from '../../shared/games/cup';
import type { Booking } from '../../shared/types';
import { aLocation } from '../helpers/docs';

const MIN = 60_000;
const T = Date.UTC(2026, 11, 7, 17);
const key = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Fail) return e.key;
    throw e;
  }
};
const booking = (id: string, extra: Partial<Booking> = {}): Booking => ({
  id, tableId: 'l-t1', userId: 'a', userName: 'Anna', status: 'active', startsAt: T, endsAt: T + 60 * MIN, conditionOk: true, ball: 'out',
  game: { format: 'singles', players: [{ key: 'u:a', userId: 'a', name: 'Anna', at: T }, { key: 'l:1', name: 'Feri', local: true, at: T }, { key: 'u:b', userId: 'b', name: 'Béla', at: T }] }, ...extra,
});
function cup() {
  const b = booking('b1');
  const loc = aLocation('l', { bookings: [b] });
  const ev = C.createCup(loc, b, T, 'e');
  const t = E.addTournament(ev, E.parseTournamentInput({ mode: 'round_robin', formation: 'single', playerIds: ['a', 'l:1', 'b'], tableIds: ['l-t1'], settings: { goalsToWin: 5 } }, ev, loc), T);
  return { b, loc, ev, t };
}

describe('a tournament at a booking', () => {
  it('needs a running booking with the game on', () => {
    const loc = aLocation('l');
    expect(key(() => C.createCup(loc, booking('b', { game: undefined }), T, 'e'))).toBe('err_no_game');
    expect(key(() => C.createCup(loc, booking('b'), T + 61 * MIN, 'e'))).toBe('err_no_game');
  });

  it('who left the game stays while a tournament has them; a game turned off leaves the form', () => {
    const { b, ev } = cup();
    expect(C.syncCup(ev, b, T)).toBe(false);
    b.game = undefined;
    expect(C.syncCup(ev, b, T)).toBe(true);
    expect(ev.teamForm).toBe('single');
    expect(ev.participants.map((p) => [p.userId, p.checkedInAt])).toEqual([['a', undefined], ['l:1', undefined], ['b', undefined]]);
  });

  it('goes on at the next booking: not while its own runs, not a finished one, not on another sport’s table', () => {
    const { loc, ev, t } = cup();
    const next = booking('b2', { startsAt: T + 70 * MIN, endsAt: T + 130 * MIN });
    expect(C.canResume(ev, next, loc, T + 30 * MIN)).toBe(false);
    const later = T + 75 * MIN;
    expect(C.canResume(ev, next, loc, later)).toBe(true);
    expect(C.canResume(ev, next, loc, T + 60 * MIN + C.CUP_RESUME_MS)).toBe(false);
    expect(C.canResume(ev, next, { ...loc, tables: [{ ...loc.tables[0], sport: 'darts' }] }, later)).toBe(false);
    expect(key(() => C.resumeCup(ev, booking('b2', { ...next, game: undefined }), loc, later))).toBe('err_cup_resume');
    C.resumeCup(ev, next, loc, later);
    expect(ev.booking).toEqual({ id: 'b2', tableId: 'l-t1' });
    E.changeTournament(ev, t.id, (x) => finishTournament(x), later);
    expect(C.canResume(ev, booking('b3'), loc, later)).toBe(false);
  });

  it('its table is gone since; an ordinary event has no such view', () => {
    const { loc, ev } = cup();
    expect(C.cupView(ev, loc, T)).toMatchObject({ tableName: 'A1', active: true, until: T + 60 * MIN });
    expect(C.cupView(ev, { ...loc, tables: [], bookings: [] }, T)).toEqual({ tableName: '?', qrToken: '', active: false });
    expect(C.cupView({ ...ev, booking: undefined }, loc, T)).toBeUndefined();
  });

  it('the nicknames go: from the list and from the tournaments, the others’ names stay', () => {
    const { ev, t } = cup();
    expect(C.clearCupLocals(ev, '—')).toBe(true);
    expect(ev.participants.map((p) => p.name)).toEqual(['Anna', '—', 'Béla']);
    expect(t.participants.map((p) => p.name).sort()).toEqual(['Anna', 'Béla', '—'].sort());
    expect(C.clearCupLocals(ev, '—')).toBe(false);
    const plain = cup().ev;
    expect(C.clearCupLocals({ ...plain, booking: undefined }, '—')).toBe(false);
    expect(C.clearCupLocals({ ...plain, tournaments: undefined }, '—')).toBe(true);
  });
});
