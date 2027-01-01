// The start of a match: who may, from when a result can be entered, and how long it took.
import { describe, expect, it } from 'vitest';
import { playedMs } from '../../shared/engine/result';
import type { Match, ModeId } from '../../shared/engine/types';
import * as E from '../../shared/events';
import * as Q from '../../shared/events/playQueue';
import type { LocationDoc, PlayEvent } from '../../shared/types';

const MIN = 60_000;
const T0 = 1_000_000_000_000;
const loc = { id: 'l', name: 'Klub', tables: ['t1', 't2'].map((id) => ({ id, name: id, active: true })) } as unknown as LocationDoc;
const org = { id: 'org', name: 'Org' };

/** Four players, one table, each step as the server runs it. */
function start(mode: ModeId = 'round_robin', startsByButton = true) {
  const ev = {
    id: 'e', locationId: 'l', name: 'Kupa', status: 'published', startsAt: T0, endsAt: T0 + 600 * MIN, updatedAt: T0,
    participants: [...'abcd'].map((x) => ({ userId: x, name: x, status: 'registered', at: T0 })),
  } as unknown as PlayEvent;
  const change = <R>(fn: () => R, now = T0): R => {
    const before = Q.tablesNow(ev);
    const r = fn();
    Q.schedule(ev, now, before);
    return r;
  };
  const input = E.parseTournamentInput({ mode, formation: 'single', playerIds: [...'abcd'], tableIds: ['t1'], settings: { goalsToWin: 5 }, options: { seeding: 'order' } }, ev, loc);
  const tid = change(() => E.addTournament(ev, input, T0, Math.random, startsByButton ? { startsByButton } : {})).id;
  const match = (id: string): Match => E.tournamentOf(ev, tid).matches.find((m) => m.id === id)!;
  const playing = () => E.tournamentOf(ev, tid).matches.find((m) => m.status === 'pending' && m.tableId)!;
  const players = (m: Match) => [...'abcd'].filter((x) => E.sideOf(E.tournamentOf(ev, tid), m.id, x) !== null);
  const begin = (id: string, who: string, at = T0, { staff = false, again = false } = {}) => change(() => E.startMatch(ev, tid, id, who, staff, again, at), at);
  const report = (id: string, who: string, at: number, staff = false) => change(() => E.reportResult(ev, tid, id, staff ? org : { id: who, name: who }, [{ a: 5, b: 2 }], staff, at), at);
  return { ev, tid, change, match, playing, players, begin, report };
}
const key = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { key?: string }).key;
  }
  return 'ok';
};

describe('the start of a match', () => {
  it('the event tells its player whether the match waits for it, and since when it has been played', () => {
    const s = start();
    const m = s.playing();
    const [one] = s.players(m);
    const waits = [...'abcd'].find((x) => !s.players(m).includes(x))!;
    expect(E.myMatch(s.ev, loc, one)).toMatchObject({ matchId: m.id, toStart: true });
    expect(E.myMatch(s.ev, loc, waits)).not.toHaveProperty('toStart');
    s.begin(m.id, one, T0 + MIN);
    expect(E.myMatch(s.ev, loc, one)).toMatchObject({ startedAt: T0 + MIN });
    expect(E.myMatch(s.ev, loc, one)).not.toHaveProperty('toStart');
    const old = start('round_robin', false);
    expect(E.myMatch(old.ev, loc, old.players(old.playing())[0])).not.toHaveProperty('toStart');
  });

  it('its players enter the result only after it; the first entry stops the clock', () => {
    const s = start();
    const m = s.playing();
    const [one, two] = s.players(m);
    expect(key(() => s.report(m.id, one, T0))).toBe('err_match_not_started');
    s.begin(m.id, one);
    // The other side's press a moment later changes nothing.
    s.begin(m.id, two, T0 + MIN);
    expect(s.match(m.id).startedAt).toBe(T0);
    expect(playedMs(s.match(m.id))).toBeNull();
    expect(Q.queueView(s.ev, loc, one, false, T0)!.now).toMatchObject([{ matchId: m.id, startedAt: T0 }]);
    s.report(m.id, one, T0 + 8 * MIN);
    // Over, though it waits for the other side.
    expect(Q.queueView(s.ev, loc, one, false, T0)!.now[0].startedAt).toBeUndefined();
    s.report(m.id, two, T0 + 20 * MIN);
    expect(s.match(m.id)).toMatchObject({ status: 'done', startedAt: T0 });
    expect(playedMs(s.match(m.id))).toBe(8 * MIN);
  });

  it('only its players and staff, and only one that is at a table', () => {
    const s = start();
    const m = s.playing();
    const stranger = [...'abcd'].find((x) => !s.players(m).includes(x))!;
    expect(key(() => s.begin(m.id, stranger))).toBe('err_not_your_match');
    expect(key(() => s.begin('nope', 'a'))).toBe('err_no_match');
    const waiting = E.tournamentOf(s.ev, s.tid).matches.find((x) => !x.tableId)!;
    expect(key(() => s.begin(waiting.id, 'org', T0, { staff: true }))).toBe('err_match_no_table');
    expect(key(() => s.begin(m.id, 'org', T0, { staff: true }))).toBe('ok');
  });

  it('staff enter a result without a start: then nobody knows how long it took', () => {
    const s = start();
    const m = s.playing();
    s.report(m.id, 'org', T0 + MIN, true);
    expect(s.match(m.id).status).toBe('done');
    expect(playedMs(s.match(m.id))).toBeNull();
    expect(key(() => s.begin(m.id, 'org', T0, { staff: true }))).toBe('err_locked');
  });

  it('staff start the clock anew when they ask for it; a player cannot', () => {
    const s = start();
    const m = s.playing();
    const [one] = s.players(m);
    s.begin(m.id, one);
    s.begin(m.id, one, T0 + MIN, { again: true });
    s.begin(m.id, 'org', T0 + MIN, { staff: true });
    expect(s.match(m.id).startedAt).toBe(T0);
    s.begin(m.id, 'org', T0 + MIN, { staff: true, again: true });
    expect(s.match(m.id).startedAt).toBe(T0 + MIN);
  });

  it('a started match keeps its table when a player asks for a break; put back in the queue, it starts again later', () => {
    const s = start();
    const m = s.playing();
    const [one] = s.players(m);
    s.begin(m.id, one);
    s.change(() => Q.takeBreak(s.ev, one, 5, T0));
    expect(s.match(m.id)).toMatchObject({ tableId: 't1', startedAt: T0 });
    s.change(() => Q.endBreak(s.ev, one, T0));
    s.change(() => Q.postponeMatch(s.ev, m.id, T0));
    expect(s.match(m.id).tableId).toBeNull();
    expect(s.match(m.id).startedAt).toBeUndefined();
  });

  it('a result taken back: the match was played, so the right one is entered without a new start', () => {
    const s = start();
    const m = s.playing();
    const [one] = s.players(m);
    s.begin(m.id, one);
    s.report(m.id, one, T0 + 8 * MIN);
    s.report(m.id, 'org', T0 + 9 * MIN, true);
    s.change(() => E.clearMatch(s.ev, s.tid, m.id, T0 + 10 * MIN));
    s.report(m.id, one, T0 + 11 * MIN);
    expect(playedMs(s.match(m.id))).toBe(8 * MIN);
  });

  it.each(['elimination', 'double_elimination'] as const)('%s: a started match whose player changes begins anew', (mode) => {
    const s = start(mode);
    const first: string[] = [];
    while (s.playing().round === 1 && first.length < 2) {
      const m = s.playing();
      first.push(m.id);
      s.report(m.id, 'org', T0, true);
    }
    const next = s.playing();
    s.begin(next.id, s.players(next)[0]);
    // The other side won an earlier match after all.
    const earlier = first.find((id) => s.players(s.match(id)).some((x) => s.players(next).includes(x)))!;
    s.change(() => E.reportResult(s.ev, s.tid, earlier, org, [{ a: 2, b: 5 }], true, T0));
    expect(s.match(next.id).startedAt).toBeUndefined();
  });

  it('a tournament from before: as it was, the result needs no start', () => {
    const s = start('round_robin', false);
    const m = s.playing();
    expect(key(() => s.report(m.id, s.players(m)[0], T0))).toBe('ok');
  });
});
