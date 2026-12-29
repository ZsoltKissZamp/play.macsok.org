import { describe, expect, it } from 'vitest';
import { Fail } from '../../shared/errors';
import * as L from '../../shared/logic';
import type { Activity } from '../../shared/api';
import { DEFAULT_SETTINGS, RULES_VERSION, type BookingMinutes, type LocationDoc, type User } from '../../shared/types';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 7, 17, 0);

function doc(): LocationDoc {
  return {
    id: 'loc',
    name: 'Klub',
    address: '',
    createdAt: 0,
    settings: { ...DEFAULT_SETTINGS },
    public: true,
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

const req = (minutes: BookingMinutes, conditionOk = true): L.BookRequest => ({
  minutes,
  conditionOk,
  token: `tok${++n}`,
  newCode: () => String(1000 + (n++ % 9000)),
});

/** Asks for the table (the request waits for the bar). */
const ask = (d: LocationDoc, tableId: string, u: User, minutes: BookingMinutes, now: number) =>
  L.book(d, tableId, u, act(d, u.id, now), req(minutes), now, id());

/** Asks for the table and the bar approves right away: a running booking. */
function take(d: LocationDoc, tableId: string, u: User, a: Activity, minutes: BookingMinutes, now: number) {
  const b = L.book(d, tableId, u, a, req(minutes), now, id());
  return L.approve(d, b.id, u, act(d, u.id, now), now);
}

describe('booking', () => {
  it('takes a free table and frees it at the end', () => {
    const d = doc();
    const a = user('a');
    take(d, 't1', a, act(d, 'a', T0), 30, T0);
    const t1 = d.tables[0];
    expect(L.tableState(d, t1, T0 + 10 * MIN)).toBe('busy');
    expect(L.tableState(d, t1, T0 + 30 * MIN)).toBe('free');
  });

  it('refuses a busy table, a second booking, a closed bar, a locked table', () => {
    const d = doc();
    take(d, 't1', user('a'), act(d, 'a', T0), 60, T0);
    expect(errKey(() => take(d, 't1', user('b'), act(d, 'b', T0), 30, T0 + MIN))).toBe('err_table_busy');
    expect(errKey(() => take(d, 't2', user('a'), act(d, 'a', T0), 30, T0 + MIN))).toBe('err_has_booking');
    L.lockTable(d, 't2', 'repair', undefined, 'bar', T0);
    expect(errKey(() => take(d, 't2', user('b'), act(d, 'b', T0), 30, T0 + MIN))).toBe('err_table_locked');
    L.setBarOpen(d, false, T0 + 2 * MIN);
    expect(L.tableState(d, d.tables[0], T0 + 3 * MIN)).toBe('closed');
    expect(errKey(() => take(d, 't1', user('b'), act(d, 'b', T0), 30, T0 + 3 * MIN))).toBe('err_bar_closed');
  });

  it('needs a verified user who accepted the rules and is not banned', () => {
    const d = doc();
    expect(errKey(() => take(d, 't1', user('a', { verified: false }), act(d, 'a', T0), 30, T0))).toBe('err_not_verified');
    expect(errKey(() => take(d, 't1', user('a', { rulesVersion: 0 }), act(d, 'a', T0), 30, T0))).toBe('err_rules');
    expect(errKey(() => take(d, 't1', user('a', { status: 'banned' }), act(d, 'a', T0), 30, T0))).toBe('err_banned');
  });
});

describe('requests and the bar', () => {
  it('a request holds the table; the clock starts at approval, not before', () => {
    const d = doc();
    const t1 = d.tables[0];
    const r = ask(d, 't1', user('a'), 30, T0);
    expect(r.status).toBe('pending');
    expect(r.confirmCode).toMatch(/^\d{4}$/);
    expect(L.tableState(d, t1, T0 + MIN)).toBe('pending');
    expect(L.tableView(d, t1, T0 + MIN, 'a').mine?.pending).toMatchObject({ token: r.confirmToken, minutes: 30, expiresAt: T0 + 10 * MIN });
    expect(act(d, 'a', T0 + MIN).booking?.pending).toBe(true);
    expect(errKey(() => ask(d, 't1', user('b'), 30, T0 + MIN))).toBe('err_table_pending');
    expect(errKey(() => ask(d, 't2', user('a'), 30, T0 + MIN))).toBe('err_has_booking');
    // others can queue behind a request
    L.joinQueue(d, 't1', user('b'), act(d, 'b', T0), T0 + MIN, id());

    const approved = L.approve(d, r.id, user('a'), act(d, 'a', T0 + 4 * MIN), T0 + 4 * MIN);
    expect(approved).toMatchObject({ status: 'active', startsAt: T0 + 4 * MIN, endsAt: T0 + 34 * MIN, ball: 'out' });
    expect(approved.confirmToken).toBeUndefined();
    expect(L.tableState(d, t1, T0 + 33 * MIN)).toBe('busy');
    // single use
    expect(errKey(() => L.approve(d, r.id, user('a'), act(d, 'a', T0), T0 + 5 * MIN))).toBe('err_bad_confirm');
    expect(d.bookings.some((b) => b.confirmToken)).toBe(false);
  });

  it('a request lapses after confirmMin, which the admin sets', () => {
    const d = doc();
    d.settings.confirmMin = 5;
    const r = ask(d, 't1', user('a'), 60, T0);
    expect(L.tableState(d, d.tables[0], T0 + 4 * MIN)).toBe('pending');
    expect(L.tableState(d, d.tables[0], T0 + 5 * MIN)).toBe('free');
    expect(errKey(() => L.approve(d, r.id, user('a'), act(d, 'a', T0), T0 + 6 * MIN))).toBe('err_request_expired');
    expect(act(d, 'a', T0 + 6 * MIN).booking).toBeUndefined();
    L.prune(d, T0 + 6 * MIN);
    expect(d.bookings[0].confirmToken).toBeUndefined();
    ask(d, 't1', user('b'), 30, T0 + 6 * MIN);
  });

  it('approving with the code needs the right digits', () => {
    const d = doc();
    const r = ask(d, 't1', user('a'), 30, T0);
    const wrong = r.confirmCode === '0000' ? '0001' : '0000';
    expect(errKey(() => L.approve(d, r.id, user('a'), act(d, 'a', T0), T0, wrong))).toBe('err_bad_confirm');
    L.approve(d, r.id, user('a'), act(d, 'a', T0), T0, r.confirmCode);
    expect(L.tableState(d, d.tables[0], T0 + MIN)).toBe('busy');
  });

  it('approval checks the player again: banned, ball not brought back', () => {
    const d = doc();
    const old = take(d, 't2', user('a'), act(d, 'a', T0), 30, T0);
    L.endOwn(d, 't2', 'a', T0 + 10 * MIN);
    const r = ask(d, 't1', user('a'), 30, T0 + 11 * MIN);
    const late = T0 + 30 * MIN; // ball out, past the grace time after the early end
    expect(errKey(() => L.approve(d, r.id, user('a'), act(d, 'a', late), T0 + 12 * MIN))).toBe('err_ball_overdue');
    expect(errKey(() => L.approve(d, r.id, user('a', { status: 'banned' }), act(d, 'a', T0), T0 + 12 * MIN))).toBe('err_banned');
    L.setBall(d, old.id, 'back', T0 + 12 * MIN);
    L.approve(d, r.id, user('a'), act(d, 'a', T0 + 12 * MIN), T0 + 12 * MIN);
  });

  it('approval looks at the other locations: refused while a booking runs there, not for a request', () => {
    const [here, there, third] = [doc(), doc(), doc()];
    const r = ask(here, 't1', user('a'), 30, T0);
    const other = ask(there, 't1', user('a'), 30, T0);
    ask(third, 't1', user('a'), 30, T0);
    const everywhere = (now: number) => L.activityOf([here, there, third], 'a', now);
    L.approve(there, other.id, user('a'), everywhere(T0), T0);
    // Whatever is read after it, the running one is what counts.
    expect(everywhere(T0).booking?.pending).toBe(false);
    expect(errKey(() => L.approve(here, r.id, user('a'), everywhere(T0), T0))).toBe('err_booking_elsewhere');
    expect(r.status).toBe('pending');
    // Over there, with the ball back: here it may start.
    L.endOwn(there, 't1', 'a', T0 + MIN);
    L.setBall(there, other.id, 'back', T0 + MIN);
    expect(L.approve(here, r.id, user('a'), everywhere(T0 + MIN), T0 + MIN).status).toBe('active');
  });

  it('an approval taken back: the request waits as it did; what has ended stays ended', () => {
    const d = doc();
    const r = ask(d, 't1', user('a'), 30, T0);
    const asked = structuredClone(r);
    L.approve(d, r.id, user('a'), act(d, 'a', T0), T0 + MIN);
    L.takeBackApproval(d, asked);
    expect(d.bookings).toEqual([asked]);
    L.approve(d, r.id, user('a'), act(d, 'a', T0), T0 + MIN, asked.confirmCode);
    L.endOwn(d, 't1', 'a', T0 + 2 * MIN);
    L.takeBackApproval(d, structuredClone(asked));
    expect(d.bookings[0]).toMatchObject({ status: 'active', endedAt: T0 + 2 * MIN });
  });

  it('rejecting frees the table, offers it to the queue, and tells the player why', () => {
    const d = doc();
    const t1 = d.tables[0];
    const r = ask(d, 't1', user('a'), 30, T0);
    L.joinQueue(d, 't1', user('b'), act(d, 'b', T0), T0 + MIN, id());
    L.reject(d, r.id, 'not_here', 'nem jött a pulthoz', 'bar', T0 + 2 * MIN);
    expect(L.offerState(d, t1, T0 + 3 * MIN).offer?.entry.userId).toBe('b');
    expect(L.tableView(d, t1, T0 + 3 * MIN, 'a').myRejected).toEqual({ at: T0 + 2 * MIN, reason: 'not_here', note: 'nem jött a pulthoz' });
    expect(L.tableView(d, t1, T0 + 13 * MIN, 'a').myRejected).toBeUndefined();
    expect(errKey(() => L.approve(d, r.id, user('a'), act(d, 'a', T0), T0 + 3 * MIN))).toBe('err_bad_confirm');
    expect(errKey(() => L.reject(d, r.id, 'other', undefined, 'bar', T0 + 3 * MIN))).toBe('err_bad_confirm');
  });

  it('the player can withdraw; locking or closing withdraws it too', () => {
    const d = doc();
    ask(d, 't1', user('a'), 30, T0);
    expect(L.cancelOwn(d, 't1', 'a', T0 + MIN).status).toBe('cancelled');
    expect(L.tableState(d, d.tables[0], T0 + MIN)).toBe('free');

    const r2 = ask(d, 't1', user('a'), 30, T0 + 2 * MIN);
    expect(L.lockTable(d, 't1', 'dirty', undefined, 'bar', T0 + 3 * MIN)?.id).toBe(r2.id);
    expect(r2.status).toBe('cancelled');
    L.unlockTable(d, 't1', T0 + 4 * MIN);

    const r3 = ask(d, 't2', user('a'), 30, T0 + 5 * MIN);
    expect(L.setBarOpen(d, false, T0 + 6 * MIN).map((b) => b.id)).toEqual([r3.id]);
    expect(r3).toMatchObject({ status: 'cancelled', endedBy: 'close' });
  });

  it('older bookings without a status still count as running', () => {
    const d = doc();
    d.bookings.push({ id: 'old', tableId: 't1', userId: 'a', userName: 'A', startsAt: T0, endsAt: T0 + 30 * MIN, conditionOk: true, ball: 'none' });
    expect(L.tableState(d, d.tables[0], T0 + MIN)).toBe('busy');
    const up = L.upgradeDoc({ ...d, settings: { extendWindowMin: 5, pickupMin: 10 } as never });
    expect(up.settings).toEqual({ ...DEFAULT_SETTINGS, extendWindowMin: 5 });
  });
});

describe('extending', () => {
  it('only in the last minutes, only without a queue, up to the maximum', () => {
    const d = doc();
    take(d, 't1', user('a'), act(d, 'a', T0), 60, T0);
    expect(errKey(() => L.extend(d, 't1', 'a', 30, T0 + 30 * MIN))).toBe('err_extend_window');
    L.extend(d, 't1', 'a', 60, T0 + 55 * MIN);
    expect(d.bookings[0].endsAt).toBe(T0 + 120 * MIN);
    expect(errKey(() => L.extend(d, 't1', 'a', 30, T0 + 115 * MIN))).toBe('err_extend_max');
    expect(errKey(() => L.extend(d, 't1', 'b', 30, T0 + 115 * MIN))).toBe('err_not_yours');
  });

  it('the people already there come first: a queue blocks extending', () => {
    const d = doc();
    take(d, 't1', user('a'), act(d, 'a', T0), 30, T0);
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
    take(d, 't1', user('a'), act(d, 'a', T0), 30, T0);
    L.joinQueue(d, 't1', user('b'), act(d, 'b', T0), T0 + 5 * MIN, id());
    L.joinQueue(d, 't1', user('c'), act(d, 'c', T0), T0 + 6 * MIN, id());
    const t1 = d.tables[0];
    const free = T0 + 30 * MIN;

    // b's turn: c and outsiders must wait
    expect(L.tableState(d, t1, free + MIN)).toBe('offered');
    expect(L.offerState(d, t1, free + MIN).offer?.entry.userId).toBe('b');
    expect(L.tableView(d, t1, free + MIN, 'c').myQueue).toEqual({ position: 2, offered: false });
    expect(errKey(() => take(d, 't1', user('x'), act(d, 'x', free), 30, free + MIN))).toBe('err_table_offered');
    expect(errKey(() => take(d, 't1', user('c'), act(d, 'c', free), 30, free + MIN))).toBe('err_table_offered');

    // b missed it: c's turn
    expect(L.offerState(d, t1, free + 4 * MIN).offer?.entry.userId).toBe('c');
    expect(L.tableView(d, t1, free + 4 * MIN, 'c').myQueue).toEqual({ position: 1, offered: true });
    expect(act(d, 'c', free + 4 * MIN).queue).toMatchObject({ offered: true, offerUntil: L.tableView(d, t1, free + 4 * MIN, null).offerUntil });
    expect(act(d, 'c', free + MIN).queue).not.toHaveProperty('offerUntil');
    take(d, 't1', user('c'), act(d, 'c', free), 30, free + 4 * MIN);
    // b's lapsed place is gone with it
    expect(d.queue).toHaveLength(0);
  });

  it('after every turn has passed, the table is free for anyone', () => {
    const d = doc();
    take(d, 't1', user('a'), act(d, 'a', T0), 30, T0);
    L.joinQueue(d, 't1', user('b'), act(d, 'b', T0), T0 + 5 * MIN, id());
    const later = T0 + 40 * MIN;
    expect(L.tableState(d, d.tables[0], later)).toBe('free');
    take(d, 't1', user('x'), act(d, 'x', later), 30, later);
  });

  it('early end starts the offer right away', () => {
    const d = doc();
    take(d, 't1', user('a'), act(d, 'a', T0), 60, T0);
    L.joinQueue(d, 't1', user('b'), act(d, 'b', T0), T0 + 5 * MIN, id());
    L.endOwn(d, 't1', 'a', T0 + 10 * MIN);
    expect(L.offerState(d, d.tables[0], T0 + 11 * MIN).offer?.until).toBe(T0 + 13 * MIN);
  });

  it('a queue place lapses unless refreshed', () => {
    const d = doc();
    take(d, 't1', user('a'), act(d, 'a', T0), 60, T0);
    take(d, 't2', user('z'), act(d, 'z', T0), 60, T0);
    L.joinQueue(d, 't1', user('b'), act(d, 'b', T0), T0, id());
    expect(L.queueOf(d, 't1', T0 + 59 * MIN)).toHaveLength(1);
    expect(L.queueOf(d, 't1', T0 + 61 * MIN)).toHaveLength(0);
  });
});

describe('ball', () => {
  it('goes out when the bar approves, comes back; overdue blocks new bookings', () => {
    const d = doc();
    const b = take(d, 't1', user('a'), act(d, 'a', T0), 30, T0);
    expect(b.ball).toBe('out');
    expect(b.ballOutAt).toBe(T0);
    // While it runs there is nothing to say; after it the ball is due, then overdue.
    expect(act(d, 'a', T0 + 10 * MIN).ballDue).toBeUndefined();
    const over = act(d, 'a', T0 + 31 * MIN);
    expect(over).toMatchObject({ overdueBalls: 0, ballDue: { tableName: d.tables[0].name, sport: 'foosball' } });
    const late = T0 + 30 * MIN + 16 * MIN;
    expect(act(d, 'a', late).overdueBalls).toBe(1);
    expect(act(d, 'a', late).ballDue).toBeUndefined();
    expect(errKey(() => take(d, 't2', user('a'), act(d, 'a', late), 30, late))).toBe('err_ball_overdue');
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
    take(d, 't1', user('a'), act(d, 'a', T0), 30, T0);
    L.joinQueue(d, 't1', user('b'), act(d, 'b', T0), T0, id());
    const ended = L.setBarOpen(d, false, T0 + 5 * MIN);
    expect(ended).toHaveLength(1);
    expect(d.queue).toHaveLength(0);
    expect(d.bookings[0].endedBy).toBe('close');
  });

  it('a timed lock lifts by itself, and the queue is offered the table from then', () => {
    const d = doc();
    const t1 = d.tables[0];
    L.lockTable(d, 't1', 'dirty', undefined, 'bar', T0, 15);
    expect(L.tableState(d, t1, T0 + 14 * MIN)).toBe('locked');
    expect(L.tableView(d, t1, T0, null).lockUntil).toBe(T0 + 15 * MIN);
    expect(L.tableState(d, t1, T0 + 15 * MIN)).toBe('free');
    ask(d, 't1', user('a'), 30, T0 + 16 * MIN);
    L.prune(d, T0 + 16 * MIN);
    expect(t1.lock).toBeUndefined();
    expect(t1.unlockedAt).toBe(T0 + 15 * MIN);
  });

  it('locking ends the running booking', () => {
    const d = doc();
    take(d, 't1', user('a'), act(d, 'a', T0), 30, T0);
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
    take(d, 't1', user('b'), act(d, 'b', T0), 30, T0 + 95 * MIN);
    expect(L.locationView(d, T0 + 100 * MIN, null).intents).toHaveLength(1);
    expect(L.locationView(d, T0 + 121 * MIN, null).intents).toHaveLength(0);
    expect(errKey(() => L.addIntent(d, user('a'), T0 - 60 * MIN, 30, T0, id()))).toBe('err_intent_time');
  });

  it('booking clears the player’s own plan', () => {
    const d = doc();
    L.addIntent(d, user('a'), T0, 60, T0 - 30 * MIN, id());
    take(d, 't1', user('a'), act(d, 'a', T0), 30, T0);
    expect(d.intents).toHaveLength(0);
  });
});
