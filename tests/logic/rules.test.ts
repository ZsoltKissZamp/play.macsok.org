// The turns of the queue, and what the rules of a table refuse.
import { describe, expect, it } from 'vitest';
import { Fail } from '../../shared/errors';
import * as L from '../../shared/logic';
import { type LocationDoc, RULES_VERSION, type User } from '../../shared/types';
import { aLocation, aUser } from '../helpers/docs';

const MIN = 60_000;
const T = Date.UTC(2026, 11, 7, 17);
const user = (id: string, extra: Partial<User> = {}) => aUser(id, { rulesVersion: RULES_VERSION, ...extra });
const doc = (extra: Partial<LocationDoc> = {}) => aLocation('l', { barChangedAt: T - 60 * MIN, ...extra });
const key = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Fail) return e.key;
    throw e;
  }
};
let n = 0;
const book = (d: LocationDoc, u: User, now: number, code = () => String(1000 + n++)) =>
  L.book(d, 'l-t1', u, L.activityOf([d], u.id, now), { minutes: 30, conditionOk: true, token: `t${n}`, newCode: code }, now, `b${n++}`);
/** The table was given back at T; these wait for it. */
function waiting(...who: string[]) {
  const d = doc();
  const b = book(d, user('owner'), T - 10 * MIN);
  L.approve(d, b.id, user('owner'), { overdueBalls: 0 }, T - 10 * MIN);
  who.forEach((x, i) => L.joinQueue(d, 'l-t1', user(x), { overdueBalls: 0 }, T - 5 * MIN + i, `q-${x}`));
  L.endOwn(d, 'l-t1', 'owner', T);
  L.setBall(d, b.id, 'back', T);
  return d;
}
const turn = (d: LocationDoc, now: number) => {
  const o = L.offerState(d, d.tables[0], now).offer;
  return o && [o.entry.userId, (o.from - T) / MIN, (o.until - T) / MIN];
};

describe('the turns of the queue', () => {
  it('whoever comes back after their turn goes to the end; the one whose turn it is keeps it', () => {
    const d = waiting('a', 'b');
    expect(turn(d, T + 4 * MIN)).toEqual(['b', 3, 6]);
    L.joinQueue(d, 'l-t1', user('a'), L.activityOf([d], 'a', T + 4 * MIN), T + 4 * MIN, 'again');
    expect(turn(d, T + 4 * MIN)).toEqual(['b', 3, 6]);
    expect(turn(d, T + 6 * MIN)).toEqual(['a', 6, 9]);
  });

  it('the one whose turn it is gives up: the next has a whole turn from then', () => {
    const d = waiting('a', 'b', 'c');
    L.leaveQueue(d, 'a', T + 2 * MIN);
    expect(turn(d, T + 2 * MIN)).toEqual(['b', 2, 5]);
    // Somebody further back leaves: nothing changes for the others.
    L.leaveQueue(d, 'c', T + 3 * MIN);
    expect(turn(d, T + 3 * MIN)).toEqual(['b', 2, 5]);
    expect(L.leaveQueue(d, 'c', T + 3 * MIN)).toBe(false);
  });

  it('a place run out is tidied away: the next one’s turn stays whole', () => {
    const d = waiting('a', 'b');
    d.queue[0].refreshedAt = T + MIN - d.settings.queueTtlMin * MIN; // a’s place runs out a minute into the turn
    expect(turn(d, T + 2 * MIN)).toEqual(['b', 1, 4]);
    L.prune(d, T + 2 * MIN);
    expect(d.queue.map((e) => e.userId)).toEqual(['b']);
    expect(turn(d, T + 2 * MIN)).toEqual(['b', 1, 4]);
  });

  it('“unlock” on a table that is not locked: the turns go on', () => {
    const d = waiting('a', 'b');
    expect(L.unlockTable(d, 'l-t1', T + 4 * MIN)).toBe(false);
    expect(turn(d, T + 4 * MIN)).toEqual(['b', 3, 6]);
    L.lockTable(d, 'l-t1', 'dirty', undefined, 'bar', T + 5 * MIN);
    expect(L.unlockTable(d, 'l-t1', T + 6 * MIN)).toBe(true);
    expect(d.tables[0]).toMatchObject({ unlockedAt: T + 6 * MIN });
  });

  it('joined in the same moment: always in the same order', () => {
    const d = waiting();
    for (const id of ['b', 'a']) d.queue.push({ id, tableId: 'l-t1', userId: id, userName: id, joinedAt: T, refreshedAt: T });
    expect(L.queueOf(d, 'l-t1', T).map((e) => e.id)).toEqual(['a', 'b']);
  });
});

describe('what is refused', () => {
  it('a table out of use; more time when the bar is closed', () => {
    const d = doc();
    d.tables[0].active = false;
    expect(key(() => book(d, user('a'), T))).toBe('err_not_found');
    const e = doc();
    const b = book(e, user('a'), T);
    L.approve(e, b.id, user('a'), { overdueBalls: 0 }, T);
    e.barOpen = false;
    expect(key(() => L.extend(e, 'l-t1', 'a', 30, T + 25 * MIN))).toBe('err_bar_closed');
  });

  it('a plan: confirmed address, rules accepted', () => {
    const plan = (u: User) => key(() => L.addIntent(doc(), u, T, 60, T, 'i'));
    expect([plan(user('a')), plan(user('a', { verified: false })), plan(user('a', { rulesVersion: 0 }))]).toEqual([undefined, 'err_not_verified', 'err_rules']);
  });

  it('two requests never have the same code', () => {
    const d = doc({ tables: ['l-t1', 'l-t2'].map((id) => ({ id, name: id, qrToken: id, active: true })) });
    d.bookings.push({ ...book(doc(), user('b'), T, () => '1111'), tableId: 'l-t2' });
    const codes = ['1111', '1111', '2222'];
    expect(book(d, user('a'), T, () => codes.shift()!).confirmCode).toBe('2222');
  });

  it('of two events ahead the nearer one counts', () => {
    const hold = (id: string, from: number) => ({ eventId: id, name: id, tableIds: ['l-t1'], from: T + from * MIN, until: T + (from + 60) * MIN });
    const d = doc({ eventHolds: [hold('later', 300), hold('soon', 20)] });
    expect(key(() => book(d, user('a'), T))).toBe('err_event_soon');
    expect(L.tableView(d, d.tables[0], T, null).eventSoon?.eventId).toBe('soon');
  });

  it('a deleted location tells nobody anything, and does not open by itself', () => {
    const d = waiting('a');
    expect(L.noticesDue(d, T)).toBe(true);
    d.deletedAt = T;
    expect([L.noticesDue(d, T), L.dueByHours(d, T)]).toEqual([false, null]);
  });

  it('a location from before the “public” switch is public', () => {
    expect(L.upgradeDoc({ ...doc(), public: undefined as unknown as boolean }).public).toBe(true);
    expect(L.upgradeDoc(doc({ public: false })).public).toBe(false);
  });
});
