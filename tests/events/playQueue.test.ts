import { describe, expect, it } from 'vitest';
import { recordResult, setTables, startNextRound } from '../../shared/engine/tournament';
import * as E from '../../shared/events';
import * as Q from '../../shared/events/playQueue';
import type { ModeId } from '../../shared/engine/types';
import type { LocationDoc, PlayEvent } from '../../shared/types';

const MIN = 60_000;
const T0 = 1_000_000_000_000;
const loc = { id: 'l', name: 'Klub', tables: ['t1', 't2', 't3'].map((id) => ({ id, name: id, active: true })) } as unknown as LocationDoc;
const event = () =>
  ({
    id: 'e', locationId: 'l', name: 'Kupa', status: 'published', startsAt: T0, endsAt: T0 + 600 * MIN, updatedAt: T0,
    participants: [...'abcdefgh'].map((x) => ({ userId: x, name: x.toUpperCase(), status: 'registered', at: T0 })),
  }) as unknown as PlayEvent;

/** A change as the server runs it. */
function change(ev: PlayEvent, now: number, fn: () => void = () => undefined) {
  const before = Q.tablesNow(ev);
  fn();
  Q.schedule(ev, now, before);
}
const add = (ev: PlayEvent, name: string, players: string, tableIds = ['t1'], mode: ModeId = 'round_robin', formation = 'single') => {
  change(ev, T0, () => {
    E.addTournament(ev, E.parseTournamentInput({ name, mode, formation, playerIds: [...players], tableIds, settings: { goalsToWin: 5 }, options: { seeding: 'order' } }, ev, loc), T0);
  });
  return ev.tournaments!.at(-1)!.id;
};
const matches = (ev: PlayEvent) => ev.tournaments!.flatMap((t) => t.matches.map((m) => ({ t, m })));
const find = (ev: PlayEvent, id: string) => matches(ev).find((x) => x.m.id === id)!;
const on = (ev: PlayEvent, table = 't1') => matches(ev).filter((x) => x.m.status === 'pending' && x.m.tableId === table);
const label = (ev: PlayEvent, id: string) => find(ev, id).t.name + Q.playersOf(find(ev, id)).join('');
const win = (ev: PlayEvent, now = T0) => {
  const { t, m } = on(ev)[0];
  change(ev, now, () => E.changeTournament(ev, t.id, (x) => recordResult(x, m.id, [{ a: 5, b: 1 }]), now));
};
const key = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { key?: string }).key;
  }
};

describe('the common queue', () => {
  it('one table, two tournaments: one match at a time, taking turns, to the end', () => {
    const ev = event();
    add(ev, '1', 'abc');
    add(ev, '2', 'defg');
    const played: string[] = [];
    for (let i = 0; i < 9; i++) {
      expect(on(ev)).toHaveLength(1);
      played.push(on(ev)[0].t.name);
      win(ev);
    }
    expect(on(ev)).toHaveLength(0);
    expect(played.join('')).toBe('121212222');
    expect(ev.queue).toEqual([]);
  });

  it('nobody is called to two tables at once', () => {
    const ev = event();
    add(ev, '1', 'abcd', ['t1', 't2']);
    add(ev, '2', 'abcd', ['t2', 't3']);
    for (let i = 0; i < 12; i++) {
      const now = matches(ev).filter((x) => x.m.status === 'pending' && x.m.tableId);
      const people = now.flatMap(Q.playersOf);
      expect(new Set(people).size).toBe(people.length);
      expect(new Set(now.map((x) => x.m.tableId)).size).toBe(now.length);
      for (const x of now) expect(x.t.tableIds).toContain(x.m.tableId);
      const { t, m } = now[0];
      change(ev, T0, () => E.changeTournament(ev, t.id, (x) => recordResult(x, m.id, [{ a: 5, b: 1 }]), T0));
    }
    expect(matches(ev).every((x) => x.m.status === 'done')).toBe(true);
  });

  it('an event from before the common queue, two matches on one table: sorted out on the first look', () => {
    const ev = event();
    add(ev, '1', 'ab');
    add(ev, '2', 'cd');
    for (const x of matches(ev)) x.m.tableId = 't1';
    delete ev.queue;
    expect(Q.scheduleDue(ev, T0)).toBe(true);
    change(ev, T0);
    expect(on(ev)).toHaveLength(1);
    expect(ev.queue).toHaveLength(1);
  });

  it('a break: the match on the table steps back, the next one that can be played goes on', () => {
    const ev = event();
    const tid = add(ev, '1', 'ab');
    add(ev, '2', 'acde', ['t1'], 'elimination');
    add(ev, '3', 'fg');
    expect(label(ev, on(ev)[0].m.id)).toBe('1ab');
    change(ev, T0, () => Q.takeBreak(ev, 'a', 10, T0));
    // Not a's other match either.
    expect(Q.playersOf(on(ev)[0])).not.toContain('a');
    expect(find(ev, ev.queue![0]).t.id).toBe(tid);
    const v = Q.queueView(ev, loc, 'a', false, T0)!;
    expect(v).toMatchObject({ several: true, plays: true, breakUntil: T0 + 10 * MIN, breaksLeft: 1, breaks: [{ name: 'A' }], people: undefined });
    expect(v.next[0]).toMatchObject({ away: ['A'], overdue: false, mine: true, position: 1 });
    // Back earlier: the front of the queue, so the next free table.
    change(ev, T0 + MIN, () => Q.endBreak(ev, 'a', T0 + MIN));
    expect(Q.playersOf(on(ev)[0])).not.toContain('a');
    win(ev, T0 + 2 * MIN);
    expect(label(ev, on(ev)[0].m.id)).toBe('1ab');
  });

  it('nothing else to play: the table waits, and the match goes on when the break runs out', () => {
    const ev = event();
    add(ev, '1', 'ab');
    change(ev, T0, () => Q.takeBreak(ev, 'a', 5, T0));
    expect(on(ev)).toHaveLength(0);
    expect(Q.scheduleDue(ev, T0 + 4 * MIN)).toBe(false);
    expect(Q.scheduleDue(ev, T0 + 5 * MIN)).toBe(true);
    change(ev, T0 + 5 * MIN);
    expect(on(ev)).toHaveLength(1);
    expect(Q.scheduleDue(ev, T0 + 6 * MIN)).toBe(false);
  });

  it('limits: three turns, then it is on whoever is missing; two breaks of one’s own', () => {
    const ev = event();
    add(ev, '1', 'ab');
    add(ev, '2', 'cdefg');
    change(ev, T0, () => Q.takeBreak(ev, 'a', 15, T0));
    expect(key(() => Q.takeBreak(ev, 'a', 5, T0))).toBe('err_break_on');
    for (let i = 0; i < 3; i++) {
      expect(on(ev)[0].t.name).toBe('2');
      win(ev, T0 + i);
    }
    expect(on(ev)[0].t.name).toBe('1');
    expect(Q.queueView(ev, loc, 'c', false, T0 + 3)!.now[0]).toMatchObject({ away: ['A'], overdue: true });
    change(ev, T0 + MIN, () => Q.endBreak(ev, 'a', T0 + MIN));
    change(ev, T0 + MIN, () => Q.takeBreak(ev, 'a', 5, T0 + MIN));
    change(ev, T0 + 2 * MIN, () => Q.endBreak(ev, 'a', T0 + 2 * MIN));
    expect(key(() => Q.takeBreak(ev, 'a', 5, T0 + 3 * MIN))).toBe('err_break_limit');
    change(ev, T0 + 3 * MIN, () => Q.takeBreak(ev, 'a', 5, T0 + 3 * MIN, true)); // the organizer may
    expect(key(() => Q.takeBreak(ev, 'h', 5, T0))).toBe('err_break_none');
    expect(key(() => Q.takeBreak(ev, 'c', 60, T0))).toBe('err_bad_request');
  });

  it('a match one side has reported stays on its table', () => {
    const ev = event();
    const tid = add(ev, '1', 'ab');
    add(ev, '2', 'cd');
    const id = on(ev)[0].m.id;
    change(ev, T0, () => E.reportResult(ev, tid, id, { id: 'a', name: 'A' }, [{ a: 5, b: 1 }], false, T0));
    change(ev, T0, () => Q.takeBreak(ev, 'a', 5, T0));
    expect(on(ev)[0].m.id).toBe(id);
  });

  it('the organizer: later, next, and calling someone back from a break', () => {
    const ev = event();
    add(ev, '1', 'ab');
    expect(key(() => Q.postponeMatch(ev, on(ev)[0].m.id, T0))).toBe('err_queue_no_other');
    add(ev, '2', 'cdef');
    const first = on(ev)[0].m.id;
    const second = ev.queue![0];
    change(ev, T0, () => Q.postponeMatch(ev, first, T0));
    expect(on(ev)[0].m.id).toBe(second);
    expect(ev.queue![0]).toBe(first);
    const third = ev.queue![1];
    change(ev, T0, () => Q.postponeMatch(ev, first, T0));
    expect(ev.queue!.slice(0, 2)).toEqual([third, first]);
    const last = ev.queue!.at(-1)!;
    expect(key(() => Q.postponeMatch(ev, last, T0))).toBe('err_queue_no_other');
    change(ev, T0, () => Q.callMatch(ev, last, T0));
    expect(ev.queue![0]).toBe(last);
    // Called although its player has a break: it goes on.
    const p = Q.playersOf(find(ev, last))[0];
    change(ev, T0, () => Q.takeBreak(ev, p, 5, T0));
    while (on(ev)[0].m.id !== last) win(ev);
    expect(Q.queueView(ev, loc, 'a', true, T0)!.now[0].overdue).toBe(true);
    expect(key(() => Q.callMatch(ev, last, T0))).toBe('err_queue_gone');
  });

  it('rounds, changed tables, a finished tournament', () => {
    const ev = event();
    const swiss = add(ev, '1', 'abcd', ['t1'], 'swiss');
    const other = add(ev, '2', 'ef', ['t1']);
    const total = () => ev.queue!.length + matches(ev).filter((x) => x.m.status === 'pending' && x.m.tableId).length;
    expect(total()).toBe(3);
    // Its table taken away: the match goes to the new one.
    change(ev, T0, () => E.changeTournament(ev, swiss, (t) => setTables(t, ['t2']), T0));
    expect(on(ev, 't2')[0].t.id).toBe(swiss);
    expect(on(ev, 't1')[0].t.id).toBe(other);
    for (let i = 0; i < 2; i++) {
      const { m } = on(ev, 't2')[0];
      change(ev, T0, () => E.changeTournament(ev, swiss, (t) => recordResult(t, m.id, [{ a: 5, b: 1 }]), T0));
    }
    expect(on(ev, 't2')).toHaveLength(0);
    change(ev, T0, () => E.changeTournament(ev, swiss, (t) => startNextRound(t), T0));
    expect(on(ev, 't2')).toHaveLength(1);
    change(ev, T0, () => Q.takeBreak(ev, 'e', 5, T0));
    for (const t of ev.tournaments!) change(ev, T0, () => E.changeTournament(ev, t.id, (x) => ({ ...x, status: 'finished' }), T0));
    expect([ev.queue, ev.skips, ev.breaks]).toEqual([undefined, undefined, undefined]);
    expect(Q.queueView(ev, loc, 'a', true, T0)).toBeUndefined();
  });
});
