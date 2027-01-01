// Each player's own table type: who may choose what, and which table a match gets.
import { describe, expect, it } from 'vitest';
import { recordResult, setTables } from '../../shared/engine/tournament';
import type { ModeId } from '../../shared/engine/types';
import * as E from '../../shared/events';
import * as Q from '../../shared/events/playQueue';
import type { LocationDoc, PlayEvent, Table } from '../../shared/types';

const MIN = 60_000;
const T0 = 1_000_000_000_000;
const table = (id: string, model?: string, sport?: Table['sport']) => ({ id, name: id.toUpperCase(), active: true, model, sport });
const loc = { id: 'l', name: 'Klub', tables: [table('g1', 'Garlando'), table('g2', 'Garlando'), table('b1', 'Bonzini'), table('d1', 'Winmau', 'darts'), table('x1')] } as unknown as LocationDoc;

/** Players with what they chose: { a: 'Garlando', c: null }. */
function event(chose: Record<string, string | null>, tableIds = ['g1', 'b1']): PlayEvent {
  const ev = {
    id: 'e', locationId: 'l', name: 'Kupa', type: 'tournament', status: 'published', startsAt: T0, endsAt: T0 + 600 * MIN, updatedAt: T0, tableIds, tableChoice: true,
    participants: Object.keys(chose).map((x) => ({ userId: x, name: x.toUpperCase(), status: 'registered', at: T0 })),
  } as unknown as PlayEvent;
  for (const [id, model] of Object.entries(chose)) E.setTableModel(ev, loc, id, model);
  return ev;
}
function change(ev: PlayEvent, fn: () => void, now = T0) {
  const before = Q.tablesNow(ev);
  fn();
  Q.schedule(ev, now, before);
}
function add(ev: PlayEvent, { players = ev.participants.map((p) => p.userId), tableIds = ev.tableIds, mode = 'round_robin' as ModeId, settings = {} } = {}) {
  let id = '';
  change(ev, () => {
    const input = E.parseTournamentInput({ mode, formation: 'single', playerIds: players, tableIds, settings: { goalsToWin: 5, ...settings }, options: { seeding: 'order', thirdPlace: false } }, ev, loc);
    id = E.addTournament(ev, input, T0, Math.random, {}, loc).id;
  });
  return id;
}
const people = (ev: PlayEvent, tid: string, m: { id: string }) => [...'abcdefgh'].filter((x) => E.sideOf(E.tournamentOf(ev, tid), m.id, x) !== null).join('');
/** "ab@g1": who plays where now. */
const now = (ev: PlayEvent) =>
  (ev.tournaments ?? []).flatMap((t) => t.matches.filter((m) => m.status === 'pending' && m.tableId).map((m) => `${people(ev, t.id, m)}@${m.tableId}${m.otherTableId ? `+${m.otherTableId}` : ''}`)).sort();
const win = (ev: PlayEvent, tid: string, who: string, sets = 1) => {
  const m = E.tournamentOf(ev, tid).matches.find((x) => x.status === 'pending' && people(ev, tid, x) === who)!;
  change(ev, () => E.changeTournament(ev, tid, (t) => recordResult(t, m.id, Array.from({ length: sets }, () => ({ a: 5, b: 1 }))), T0));
};
const waiting = (ev: PlayEvent, who: string) => Q.queueView(ev, loc, 'x', true, T0)!.next.find((x) => x.sides.join('').toLowerCase().replace(/[^a-h]/g, '') === who)!;
const key = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { key?: string }).key;
  }
  return 'ok';
};

describe('choosing a table type', () => {
  it('follows when its make is renamed, in a running tournament too', () => {
    const ev = event({ a: 'Bonzini', b: 'Bonzini', c: 'Garlando', d: null });
    const tid = add(ev);
    const renamed = { ...loc, tables: loc.tables.map((x) => (x.model === 'Bonzini' ? { ...x, model: 'Bonzini B90' } : x)) } as LocationDoc;
    expect([E.hasTableModel(ev, 'Bonzini'), E.hasTableModel(ev, 'Tornado')]).toEqual([true, false]);
    const places = now(ev);
    change(ev, () => E.renameTableModel(ev, renamed, { sport: 'foosball', from: 'Bonzini', to: 'Bonzini B90' }));
    expect(ev.participants.map((p) => p.tableModel)).toEqual(['Bonzini B90', 'Bonzini B90', 'Garlando', undefined]);
    expect(E.tournamentOf(ev, tid).tableModels).toEqual({ g1: 'Garlando', b1: 'Bonzini B90' });
    expect(now(ev)).toEqual(places);
  });

  it('is left alone while another sport’s table here is still called the same', () => {
    const two = { ...loc, tables: [table('g1', 'Garlando'), table('b1', 'Tornado B'), table('h1', 'Tornado', 'air_hockey'), table('h2', 'Buffalo', 'air_hockey')] } as unknown as LocationDoc;
    const ev = event({ a: null }, ['g1', 'b1', 'h1', 'h2']);
    E.setTableModel(ev, two, 'a', 'Tornado');
    E.renameTableModel(ev, two, { sport: 'foosball', from: 'Tornado', to: 'Tornado B' });
    expect(ev.participants[0].tableModel).toBe('Tornado');
  });

  it('of the makes at the event, where a sport has more than one', () => {
    expect(E.modelsToChoose(loc.tables)).toEqual(['Bonzini', 'Garlando']);
    expect(E.modelsToChoose(loc.tables.filter((x) => x.id !== 'b1'))).toEqual([]);
    const ev = event({ a: null });
    expect(key(() => E.setTableModel(ev, loc, 'a', 'Winmau'))).toBe('err_bad_request');
    expect(key(() => E.setTableModel(ev, loc, 'nobody', 'Bonzini'))).toBe('err_not_found');
    E.setTableModel(ev, loc, 'a', 'Bonzini');
    expect(ev.participants[0].tableModel).toBe('Bonzini');
    expect(E.eventView(ev, loc, 'a', false, T0)).toMatchObject({ tableModels: ['Bonzini', 'Garlando'], me: { tableModel: 'Bonzini' } });
    E.setTableModel(ev, loc, 'a', null);
    expect(ev.participants[0]).not.toHaveProperty('tableModel');
    // Not asked for: nothing to choose.
    ev.tableChoice = false;
    expect(E.eventView(ev, loc, 'a', false, T0).tableModels).toEqual([]);
    expect(key(() => E.setTableModel(ev, loc, 'a', 'Bonzini'))).toBe('err_bad_request');
    expect(key(() => E.setTableModel({ ...ev, status: 'finished' }, loc, 'a', null))).toBe('err_event_closed');
  });
});

describe('the table a match gets', () => {
  it('one at least one side chose; the other stays free meanwhile', () => {
    const ev = event({ a: 'Garlando', b: 'Garlando', c: 'Garlando', d: null });
    const t = add(ev);
    expect(now(ev)).toHaveLength(1);
    expect(now(ev)[0]).toMatch(/@g1$/);
    const row = Q.queueView(ev, loc, 'x', true, T0)!.next[0];
    expect(row.tableModels).toEqual(['Garlando']);
    expect(E.tournamentOf(ev, t).tableModels).toEqual({ g1: 'Garlando', b1: 'Bonzini' });
  });

  it('either side’s will do, and any for who chose none', () => {
    const ev = event({ a: 'Garlando', b: 'Bonzini', c: null, d: null }, ['b1', 'g1']);
    add(ev, { players: ['a', 'b'] });
    add(ev, { players: ['c', 'd'] });
    expect(now(ev)).toEqual(['ab@b1', 'cd@g1']);
  });

  it('a choice the tournament has no table for does not hold the match back', () => {
    const ev = event({ a: 'Bonzini', b: 'Bonzini' });
    add(ev, { tableIds: ['g1'] });
    expect(now(ev)).toEqual(['ab@g1']);
  });

  it('the organizer calls it to another table, if none of its own is free', () => {
    const ev = event({ a: 'Garlando', b: 'Garlando', c: 'Garlando', d: 'Garlando' });
    add(ev, { players: ['a', 'b'] });
    add(ev, { players: ['c', 'd'] });
    expect(now(ev)).toEqual(['ab@g1']);
    change(ev, () => Q.callMatch(ev, waiting(ev, 'cd').matchId, T0));
    expect(now(ev)).toEqual(['ab@g1', 'cd@b1']);

    const two = event({ a: 'Garlando', b: 'Garlando' }, ['b1', 'g1']);
    const t = add(two, { tableIds: ['b1'] });
    expect(now(two)).toEqual(['ab@b1']); // nothing to choose from there
    change(two, () => E.changeTournament(two, t, (x) => E.withTableModels(setTables(x, ['b1', 'g1']), loc), T0));
    expect(now(two)).toEqual(['ab@b1']); // where it is being played it stays
  });

  it('put off: only one that may be played there takes over', () => {
    const ev = event({ a: 'Garlando', b: null, c: 'Bonzini', d: 'Bonzini', e: 'Bonzini', f: null });
    for (const players of ['ab', 'cd', 'ef']) add(ev, { players: [...players] });
    expect(now(ev)).toEqual(['ab@g1', 'cd@b1']);
    const id = Q.queueView(ev, loc, 'x', true, T0)!.now.find((x) => x.sides[0] === 'A' || x.sides[1] === 'A')!.matchId;
    expect(key(() => Q.postponeMatch(ev, id, T0))).toBe('err_queue_no_other');
  });
});

describe('a final of several sets', () => {
  const sets = { winningSets: 2 };
  /** A knockout up to its final, where a and b (or who the choices put there) meet. */
  function final(chose: Record<string, string | null>, settings: object = sets, tableIds?: string[]) {
    const ev = event(chose, tableIds);
    return { ev, t: add(ev, { mode: 'elimination', settings }) };
  }

  it('alternates between the two sides’ tables: it takes both, the first side’s first', () => {
    const { ev, t } = final({ a: 'Garlando', b: 'Bonzini' });
    expect(now(ev)).toEqual(['ab@g1+b1']);
    expect(Q.queueView(ev, loc, 'a', false, T0)!.now[0].tableName).toBe('G1 + B1');
    expect(E.myMatch(ev, loc, 'a')).toMatchObject({ tableName: 'G1 + B1', firstTable: 'G1' });
    // Another tournament gets neither of them until it is over.
    const other = add(ev, { players: ['a', 'b'], mode: 'round_robin' });
    change(ev, () => E.removeTournament(ev, other));
    expect(now(ev)).toEqual(['ab@g1+b1']);
    win(ev, t, 'ab', 2);
    expect(now(ev)).toEqual([]);
  });

  it('waits for both, unless the organizer calls it', () => {
    const ev = event({ a: 'Garlando', b: 'Bonzini', c: 'Bonzini', d: null });
    const first = add(ev, { players: ['c', 'd'] });
    add(ev, { players: ['a', 'b'], mode: 'elimination', settings: sets });
    expect(now(ev)).toEqual(['cd@b1']);
    win(ev, first, 'cd');
    expect(now(ev)).toEqual(['ab@g1+b1']);

    const called = event({ a: 'Garlando', b: 'Bonzini', c: 'Bonzini', d: null });
    add(called, { players: ['c', 'd'] });
    add(called, { players: ['a', 'b'], mode: 'elimination', settings: sets });
    change(called, () => Q.callMatch(called, waiting(called, 'ab').matchId, T0));
    expect(now(called)).toEqual(['ab@g1', 'cd@b1']);
  });

  it('one table is enough: of one set, of the same choice, or before the final', () => {
    expect(now(final({ a: 'Garlando', b: 'Bonzini' }, { winningSets: 1 }).ev)).toEqual(['ab@g1']);
    expect(now(final({ a: 'Bonzini', b: 'Bonzini' }).ev)).toEqual(['ab@b1']);
    const { ev } = final({ a: 'Garlando', b: 'Garlando', c: 'Bonzini', d: 'Bonzini' });
    expect(now(ev).every((x) => !x.includes('+'))).toBe(true);
  });

  it('its second table taken out of the tournament: it goes on at the first', () => {
    const { ev, t } = final({ a: 'Garlando', b: 'Bonzini' });
    change(ev, () => E.changeTournament(ev, t, (x) => E.withTableModels(setTables(x, ['g1']), loc), T0));
    expect(now(ev)).toEqual(['ab@g1']);
  });

  it('the final of a double elimination too', () => {
    const ev = event({ a: 'Garlando', b: 'Bonzini', c: null });
    const t = add(ev, { mode: 'double_elimination', settings: sets });
    for (let i = 0; i < 10 && !now(ev).some((x) => x.includes('+')); i++) {
      // a beats everybody, b everybody but a.
      const m = E.tournamentOf(ev, t).matches.find((x) => x.status === 'pending' && x.tableId)!;
      const who = people(ev, t, m);
      const better = E.sideOf(E.tournamentOf(ev, t), m.id, who[0])!;
      const set = better === 0 ? { a: 5, b: 0 } : { a: 0, b: 5 };
      change(ev, () => E.changeTournament(ev, t, (x) => recordResult(x, m.id, [set, set]), T0));
    }
    expect(now(ev)[0]).toMatch(/^ab@(g1\+b1|b1\+g1)$/);
  });
});
