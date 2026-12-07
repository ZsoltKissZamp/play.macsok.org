import { describe, expect, it } from 'vitest';
import { Fail } from './errors';
import * as L from './logic';
import { DEFAULT_SETTINGS, RULES_VERSION, type LocationDoc, type User } from './types';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 7, 17, 0);

function doc(): LocationDoc {
  return {
    id: 'loc',
    name: 'Klub',
    address: '',
    createdAt: 0,
    settings: { ...DEFAULT_SETTINGS },
    admins: [],
    barKeyVersion: 0,
    barOpen: true,
    barChangedAt: T0 - 60 * MIN,
    tables: [
      { id: 't1', name: 'Asztal 1', qrToken: 'q1', active: true },
      { id: 't2', name: 'Asztal 2', qrToken: 'q2', active: true },
    ],
    bookings: [],
    queue: [],
    intents: [],
  };
}

const user = (id: string, extra: Partial<User> = {}): User => ({
  id,
  email: `${id}@x.hu`,
  name: id.toUpperCase(),
  passwordHash: '',
  verified: true,
  createdAt: 0,
  rulesVersion: RULES_VERSION,
  status: 'active',
  sessionVersion: 1,
  ...extra,
});

const act = (d: LocationDoc, id: string, now: number) => L.activityOf([d], id, now);
const errKey = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Fail) return e.key;
    throw e;
  }
  return null;
};

let n = 0;
const id = () => `id${++n}`;

describe('booking', () => {
  it('takes a free table and frees it at the end', () => {
    const d = doc();
    const a = user('a');
    L.book(d, 't1', a, act(d, 'a', T0), 30, true, T0, id());
    const t1 = d.tables[0];
    expect(L.tableState(d, t1, T0 + 10 * MIN)).toBe('busy');
    expect(L.tableState(d, t1, T0 + 30 * MIN)).toBe('free');
  });

  it('refuses a busy table, a second booking, a closed bar, a locked table', () => {
    const d = doc();
    L.book(d, 't1', user('a'), act(d, 'a', T0), 60, true, T0, id());
    expect(errKey(() => L.book(d, 't1', user('b'), act(d, 'b', T0), 30, true, T0 + MIN, id()))).toBe('err_table_busy');
    expect(errKey(() => L.book(d, 't2', user('a'), act(d, 'a', T0), 30, true, T0 + MIN, id()))).toBe('err_has_booking');
    L.lockTable(d, 't2', 'repair', undefined, 'bar', T0);
    expect(errKey(() => L.book(d, 't2', user('b'), act(d, 'b', T0), 30, true, T0 + MIN, id()))).toBe('err_table_locked');
    L.setBarOpen(d, false, T0 + 2 * MIN);
    expect(L.tableState(d, d.tables[0], T0 + 3 * MIN)).toBe('closed');
    expect(errKey(() => L.book(d, 't1', user('b'), act(d, 'b', T0), 30, true, T0 + 3 * MIN, id()))).toBe('err_bar_closed');
  });

  it('needs a verified user who accepted the rules and is not banned', () => {
    const d = doc();
    expect(errKey(() => L.book(d, 't1', user('a', { verified: false }), act(d, 'a', T0), 30, true, T0, id()))).toBe('err_not_verified');
    expect(errKey(() => L.book(d, 't1', user('a', { rulesVersion: 0 }), act(d, 'a', T0), 30, true, T0, id()))).toBe('err_rules');
    expect(errKey(() => L.book(d, 't1', user('a', { status: 'banned' }), act(d, 'a', T0), 30, true, T0, id()))).toBe('err_banned');
  });
});

describe('extending', () => {
  it('only in the last minutes, only without a queue, up to the maximum', () => {
    const d = doc();
    L.book(d, 't1', user('a'), act(d, 'a', T0), 60, true, T0, id());
    expect(errKey(() => L.extend(d, 't1', 'a', 30, T0 + 30 * MIN))).toBe('err_extend_window');
    L.extend(d, 't1', 'a', 60, T0 + 55 * MIN);
    expect(d.bookings[0].endsAt).toBe(T0 + 120 * MIN);
    expect(errKey(() => L.extend(d, 't1', 'a', 30, T0 + 115 * MIN))).toBe('err_extend_max');
    expect(errKey(() => L.extend(d, 't1', 'b', 30, T0 + 115 * MIN))).toBe('err_not_yours');
  });

  it('the people already there come first: a queue blocks extending', () => {
    const d = doc();
    L.book(d, 't1', user('a'), act(d, 'a', T0), 30, true, T0, id());
    L.joinQueue(d, 't1', user('b'), act(d, 'b', T0), T0 + 5 * MIN, id());
    expect(errKey(() => L.extend(d, 't1', 'a', 30, T0 + 25 * MIN))).toBe('err_extend_queue');
  });
});

describe('queue', () => {
  it('cannot queue for a free table', () => {
    const d = doc();
    expect(errKey(() => L.joinQueue(d, 't1', user('b'), act(d, 'b', T0), T0, id()))).toBe('err_queue_free');
  });

  it('offers the freed table to the queue in order, each for a few minutes', () => {
    const d = doc();
    L.book(d, 't1', user('a'), act(d, 'a', T0), 30, true, T0, id());
    L.joinQueue(d, 't1', user('b'), act(d, 'b', T0), T0 + 5 * MIN, id());
    L.joinQueue(d, 't1', user('c'), act(d, 'c', T0), T0 + 6 * MIN, id());
    const t1 = d.tables[0];
    const free = T0 + 30 * MIN;

    // b's turn: c and outsiders must wait
    expect(L.tableState(d, t1, free + MIN)).toBe('offered');
    expect(L.offerState(d, t1, free + MIN).offer?.entry.userId).toBe('b');
    expect(L.tableView(d, t1, free + MIN, 'c').myQueue).toEqual({ position: 2, offered: false });
    expect(errKey(() => L.book(d, 't1', user('x'), act(d, 'x', free), 30, true, free + MIN, id()))).toBe('err_table_offered');
    expect(errKey(() => L.book(d, 't1', user('c'), act(d, 'c', free), 30, true, free + MIN, id()))).toBe('err_table_offered');

    // b missed it: c's turn
    expect(L.offerState(d, t1, free + 4 * MIN).offer?.entry.userId).toBe('c');
    expect(L.tableView(d, t1, free + 4 * MIN, 'c').myQueue).toEqual({ position: 1, offered: true });
    L.book(d, 't1', user('c'), act(d, 'c', free), 30, true, free + 4 * MIN, id());
    // b's lapsed place is gone with it
    expect(d.queue).toHaveLength(0);
  });

  it('after every turn has passed, the table is free for anyone', () => {
    const d = doc();
    L.book(d, 't1', user('a'), act(d, 'a', T0), 30, true, T0, id());
    L.joinQueue(d, 't1', user('b'), act(d, 'b', T0), T0 + 5 * MIN, id());
    const later = T0 + 40 * MIN;
    expect(L.tableState(d, d.tables[0], later)).toBe('free');
    L.book(d, 't1', user('x'), act(d, 'x', later), 30, true, later, id());
  });

  it('early end starts the offer right away', () => {
    const d = doc();
    L.book(d, 't1', user('a'), act(d, 'a', T0), 60, true, T0, id());
    L.joinQueue(d, 't1', user('b'), act(d, 'b', T0), T0 + 5 * MIN, id());
    L.endOwn(d, 't1', 'a', T0 + 10 * MIN);
    expect(L.offerState(d, d.tables[0], T0 + 11 * MIN).offer?.until).toBe(T0 + 13 * MIN);
  });

  it('a queue place lapses unless refreshed', () => {
    const d = doc();
    L.book(d, 't1', user('a'), act(d, 'a', T0), 60, true, T0, id());
    L.book(d, 't2', user('z'), act(d, 'z', T0), 60, true, T0, id());
    L.joinQueue(d, 't1', user('b'), act(d, 'b', T0), T0, id());
    expect(L.queueOf(d, 't1', T0 + 59 * MIN)).toHaveLength(1);
    expect(L.queueOf(d, 't1', T0 + 61 * MIN)).toHaveLength(0);
  });
});

describe('ball', () => {
  it('goes out with a running booking, comes back; overdue blocks new bookings', () => {
    const d = doc();
    const b = L.book(d, 't1', user('a'), act(d, 'a', T0), 30, true, T0, id());
    L.setBall(d, b.id, 'out', T0 + MIN);
    expect(errKey(() => L.setBall(d, b.id, 'out', T0 + MIN))).toBe('err_ball_state');
    const late = T0 + 30 * MIN + 16 * MIN;
    expect(act(d, 'a', late).overdueBalls).toBe(1);
    expect(errKey(() => L.book(d, 't2', user('a'), act(d, 'a', late), 30, true, late, id()))).toBe('err_ball_overdue');
    // pruning keeps a booking while its ball is out
    L.prune(d, T0 + 24 * 60 * MIN);
    expect(d.bookings).toHaveLength(1);
    L.setBall(d, b.id, 'back', late);
    expect(act(d, 'a', late).overdueBalls).toBe(0);
    L.prune(d, T0 + 24 * 60 * MIN);
    expect(d.bookings).toHaveLength(0);
  });
});

describe('bar and locks', () => {
  it('closing the bar ends bookings and empties queues', () => {
    const d = doc();
    L.book(d, 't1', user('a'), act(d, 'a', T0), 30, true, T0, id());
    L.joinQueue(d, 't1', user('b'), act(d, 'b', T0), T0, id());
    const ended = L.setBarOpen(d, false, T0 + 5 * MIN);
    expect(ended).toHaveLength(1);
    expect(d.queue).toHaveLength(0);
    expect(d.bookings[0].endedBy).toBe('close');
  });

  it('locking ends the running booking', () => {
    const d = doc();
    L.book(d, 't1', user('a'), act(d, 'a', T0), 30, true, T0, id());
    const ended = L.lockTable(d, 't1', 'damage', 'kiömlött sör', 'bar', T0 + 5 * MIN);
    expect(ended?.endedBy).toBe('lock');
    expect(L.tableState(d, d.tables[0], T0 + 6 * MIN)).toBe('locked');
    L.unlockTable(d, 't1', T0 + 10 * MIN);
    expect(L.tableState(d, d.tables[0], T0 + 11 * MIN)).toBe('free');
  });
});

describe('intents', () => {
  it('one plan per user, never blocks a table, expires', () => {
    const d = doc();
    L.addIntent(d, user('a'), T0 + 60 * MIN, 60, T0, id());
    L.addIntent(d, user('a'), T0 + 90 * MIN, 30, T0, id());
    expect(d.intents).toHaveLength(1);
    expect(L.tableState(d, d.tables[0], T0 + 95 * MIN)).toBe('free');
    L.book(d, 't1', user('b'), act(d, 'b', T0), 30, true, T0 + 95 * MIN, id());
    expect(L.locationView(d, T0 + 100 * MIN, null).intents).toHaveLength(1);
    expect(L.locationView(d, T0 + 121 * MIN, null).intents).toHaveLength(0);
    expect(errKey(() => L.addIntent(d, user('a'), T0 - 60 * MIN, 30, T0, id()))).toBe('err_intent_time');
  });

  it('booking clears the player’s own plan', () => {
    const d = doc();
    L.addIntent(d, user('a'), T0, 60, T0 - 30 * MIN, id());
    L.book(d, 't1', user('a'), act(d, 'a', T0), 30, true, T0, id());
    expect(d.intents).toHaveLength(0);
  });
});
