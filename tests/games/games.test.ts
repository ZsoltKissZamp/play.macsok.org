import { describe, expect, it } from 'vitest';
import { Fail } from '../../shared/errors';
import * as G from '../../shared/games/games';
import { DEFAULT_SETTINGS, RULES_VERSION, type Booking, type Game, type LocationDoc, type User } from '../../shared/types';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 10, 18, 0);

const errKey = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Fail) return e.key;
    throw e;
  }
};

const user = (id: string, extra: Partial<User> = {}): User => ({
  id,
  name: id.toUpperCase(),
  email: `${id}@x.hu`,
  passwordHash: '',
  verified: true,
  rulesVersion: RULES_VERSION,
  role: 'user',
  status: 'active',
  createdAt: 0,
  sessionVersion: 1,
  ...extra,
} as User);

function doc(): LocationDoc {
  return {
    id: 'loc',
    name: 'Klub',
    address: '',
    createdAt: 0,
    settings: { ...DEFAULT_SETTINGS },
    public: true,
    barOpen: true,
    barChangedAt: 0,
    tables: [{ id: 't1', name: '#1', qrToken: 'q1', active: true }],
    bookings: [],
    queue: [],
    intents: [{ id: 'i1', userId: 'a', userName: 'A', at: T0, minutes: 60, createdAt: T0 }],
  };
}

/** A running booking of A's, with the game on. */
function running(format: 'singles' | 'doubles' | 'dyp' = 'singles'): Booking {
  const b: Booking = {
    id: 'b1',
    tableId: 't1',
    userId: 'a',
    userName: 'A',
    status: 'active',
    startsAt: T0,
    endsAt: T0 + 60 * MIN,
    conditionOk: true,
    ball: 'out',
  };
  G.setGame(b, format, T0);
  return b;
}

describe('joining a plan', () => {
  it('others join, once; not one’s own; at most seven; leaving', () => {
    const d = doc();
    expect(errKey(() => G.joinIntent(d, user('a'), 'i1', T0))).toBe('err_intent_own');
    expect(errKey(() => G.joinIntent(d, user('b', { verified: false }), 'i1', T0))).toBe('err_not_verified');
    G.joinIntent(d, user('b'), 'i1', T0);
    G.joinIntent(d, user('b'), 'i1', T0);
    expect(d.intents[0].joiners).toEqual([{ userId: 'b', userName: 'B', at: T0 }]);
    for (const id of ['c', 'd', 'e', 'f', 'g', 'h']) G.joinIntent(d, user(id), 'i1', T0);
    expect(errKey(() => G.joinIntent(d, user('z'), 'i1', T0))).toBe('err_intent_full');
    expect(G.leaveIntent(d, 'b', 'i1')).toBe(true);
    expect(G.leaveIntent(d, 'b', 'i1')).toBe(false);
    expect(d.intents[0].joiners).toHaveLength(6);
    d.bans = [{ userId: 'x', note: '', by: 'boss', at: 0 }];
    expect(errKey(() => G.joinIntent(d, user('x'), 'i1', T0))).toBe('err_banned_here');
  });
});

describe('the game at a booking', () => {
  it('on with the booker in it; players join while the ball is out; locals; the booker takes people off', () => {
    const d = doc();
    const b = running();
    expect(b.game?.players.map((p) => p.key)).toEqual(['u:a']);
    G.joinGame(d, b, user('b'), T0);
    G.joinGame(d, b, user('b'), T0);
    G.addLocal(b, '  Feri  bá ', T0, 'x1');
    expect(b.game?.players.map((p) => [p.key, p.name, !!p.local])).toEqual([
      ['u:a', 'A', false],
      ['u:b', 'B', false],
      ['l:x1', 'Feri bá', true],
    ]);
    expect(errKey(() => G.addLocal(b, 'F', T0, 'x2'))).toBe('err_bad_name');
    expect(errKey(() => G.removePlayer(b, 'u:a', T0))).toBe('err_bad_request');
    G.removePlayer(b, 'l:x1', T0);
    G.leaveGame(b, 'b', T0);
    expect(b.game?.players.map((p) => p.key)).toEqual(['u:a']);
    // Not before the bar approved it, nor after it ended.
    expect(errKey(() => G.joinGame(d, { ...b, status: 'pending' }, user('c'), T0))).toBe('err_no_game');
    expect(errKey(() => G.joinGame(d, b, user('c'), T0 + 61 * MIN))).toBe('err_no_game');
    expect(errKey(() => G.joinGame(d, { ...b, game: undefined }, user('c'), T0))).toBe('err_no_game');
    // At most eight.
    for (const id of ['c', 'd', 'e', 'f', 'g', 'h', 'i']) G.joinGame(d, b, user(id), T0);
    expect(errKey(() => G.joinGame(d, b, user('j'), T0))).toBe('err_game_full');
    G.setGame(b, null, T0);
    expect(b.game).toBeUndefined();
  });

  it('the coin toss before a game: its sides chosen, once until its result; the booker may toss again', () => {
    const d = doc();
    const b = running();
    G.joinGame(d, b, user('b'), T0);
    G.joinGame(d, b, user('c'), T0);
    const heads = () => 0 as const;
    const tails = () => 1 as const;
    const toss = (sides: [string[], string[]], decides?: unknown) => G.parseToss({ sides, decides });
    expect(errKey(() => G.parseToss({ sides: [['u:a'], ['u:b']], decides: 'sometimes' }))).toBe('err_bad_request');
    expect(errKey(() => G.tossGame(b, 'b', toss([['u:a'], ['u:a']]), heads, T0))).toBe('err_game_players');
    expect(errKey(() => G.tossGame(b, 'z', toss([['u:a'], ['u:b']]), heads, T0))).toBe('err_game_not_yours');
    expect(G.tossGame(b, 'b', toss([['u:a'], ['u:b']], 'kickoff'), tails, T0)).toEqual({ sides: [['u:a'], ['u:b']], winner: 1, decides: 'kickoff', by: 'b', at: T0 });
    // Once for the players; the booker may toss again (pressed by mistake).
    expect(errKey(() => G.tossGame(b, 'c', toss([['u:a'], ['u:c']]), heads, T0))).toBe('err_toss_done');
    expect(G.tossGame(b, 'a', toss([['u:a'], ['u:c']]), heads, T0 + 1)).toMatchObject({ winner: 0, decides: 'choice', by: 'a' });
    // Its game played: gone; a player of it leaves, or the format changes: gone.
    G.recordResult(d, b, 'a', { sides: [['u:a'], ['u:c']], score: [10, 7] }, T0 + 2, 'g1');
    expect(b.game?.toss).toBeUndefined();
    G.tossGame(b, 'b', toss([['u:b'], ['u:c']]), heads, T0 + 3);
    G.leaveGame(b, 'a' === b.userId ? 'c' : 'a', T0 + 3);
    expect(b.game?.toss).toBeUndefined();
    G.tossGame(b, 'a', toss([['u:a'], ['u:b']]), heads, T0 + 4);
    G.setGame(b, 'singles', T0 + 4);
    expect(b.game?.toss).toBeDefined();
    G.setGame(b, 'doubles', T0 + 4);
    expect(b.game?.toss).toBeUndefined();
  });

  it('results: the right sizes, players of the booking; a registered opponent confirms', () => {
    const d = doc();
    const b = running();
    G.joinGame(d, b, user('b'), T0);
    G.addLocal(b, 'Feri', T0, 'x1');
    const res = (sides: [string[], string[]], score: [number, number] = [10, 7]) => ({ sides, score });
    expect(errKey(() => G.recordResult(d, b, 'a', res([['u:a'], ['u:b', 'l:x1']]), T0, 'g'))).toBe('err_game_players');
    expect(errKey(() => G.recordResult(d, b, 'a', res([['u:a'], ['u:a']]), T0, 'g'))).toBe('err_game_players');
    expect(errKey(() => G.recordResult(d, b, 'a', res([['u:a'], ['u:zz']]), T0, 'g'))).toBe('err_game_players');
    expect(errKey(() => G.recordResult(d, b, 'c', res([['u:a'], ['u:b']]), T0, 'g'))).toBe('err_game_not_yours');
    const g = G.recordResult(d, b, 'a', res([['u:a'], ['u:b']]), T0, 'g1');
    expect(g).toMatchObject({ status: 'pending', winLoss: true, userIds: ['a', 'b'], bookingId: 'b1', score: [10, 7] });
    expect(G.confirmers(g)).toEqual(['b']);
    expect(errKey(() => G.confirmGame(g, 'a', true, T0))).toBe('err_game_not_yours');
    G.confirmGame(g, 'b', true, T0);
    expect(g.status).toBe('confirmed');
    expect(errKey(() => G.confirmGame(g, 'b', false, T0))).toBe('err_game_state');
    // Against a local player only: counts at once, not as a win.
    const l = G.recordResult(d, b, 'a', res([['u:a'], ['l:x1']], [10, 2]), T0, 'g2');
    expect(l).toMatchObject({ status: 'final', winLoss: false, userIds: ['a'] });
    expect(l.sides[1]).toEqual([{ key: 'l:x1', name: 'Feri', local: true }]);
  });

  it('the booker who does not play enters it: any registered player of the game confirms', () => {
    const d = doc();
    const b = running();
    for (const id of ['b', 'c']) G.joinGame(d, b, user(id), T0);
    const g = G.recordResult(d, b, 'a', { sides: [['u:b'], ['u:c']], score: [5, 10] }, T0, 'g');
    expect(G.confirmers(g).sort()).toEqual(['b', 'c']);
  });

  it('stats: played and goals always, wins only against a registered side; not pending or disputed ones', () => {
    const g = (score: [number, number], status: Game['status'], winLoss = true): Game => ({
      id: 'g',
      locationId: 'loc',
      tableId: 't1',
      bookingId: 'b1',
      format: 'singles',
      at: T0,
      sides: [[{ key: 'u:a', userId: 'a', name: 'A' }], [{ key: 'u:b', userId: 'b', name: 'B' }]],
      score,
      reportedBy: 'a',
      status,
      winLoss,
      userIds: ['a', 'b'],
    });
    const list = [g([10, 7], 'confirmed'), g([3, 10], 'final', false), g([10, 0], 'pending'), g([10, 1], 'disputed'), g([5, 5], 'confirmed')];
    expect(G.casualStats(list, 'a')).toEqual({ played: 3, won: 1, lost: 0, drawn: 1, goalsFor: 18, goalsAgainst: 22, lastAt: T0 });
    expect(G.casualStats(list, 'b')).toMatchObject({ played: 3, won: 0, lost: 1, drawn: 1, goalsFor: 22, goalsAgainst: 18 });
    expect(G.casualStats(list, 'a', T0 + 1).played).toBe(0);
  });

  it('a game keeps its table’s sport: only goals count as goals', () => {
    const d = doc();
    const b = running();
    G.joinGame(d, b, user('b'), T0);
    const play = (id: string) => G.recordResult(d, b, 'a', { sides: [['u:a'], ['u:b']], score: [11, 6] }, T0, id);
    expect(play('g1')).not.toHaveProperty('sport');
    d.tables.find((t) => t.id === b.tableId)!.sport = 'table_tennis';
    const g = { ...play('g2'), status: 'confirmed' as const };
    expect(g.sport).toBe('table_tennis');
    expect(G.casualStats([g], 'a')).toMatchObject({ played: 1, won: 1, goalsFor: 0, goalsAgainst: 0 });
    expect([G.targetOf('foosball'), G.targetOf('table_tennis'), G.targetOf('darts')]).toEqual([10, 11, 3]);
  });

  it('DYP: four who played least, not the same pairs twice running', () => {
    const players = ['p1', 'p2', 'p3', 'p4', 'p5'].map((key) => ({ key }));
    expect(errKey(() => G.drawDyp(players.slice(0, 3), []))).toBe('err_game_players');
    const side = (ks: string[]) => ks.map((key) => ({ key, name: key }));
    const games = [{ sides: [side(['p1', 'p2']), side(['p3', 'p4'])] as Game['sides'] }];
    for (let i = 0; i < 20; i++) {
      const [a, b] = G.drawDyp(players, games);
      const all = [...a, ...b];
      expect(all).toContain('p5'); // sat out: plays now
      expect(new Set(all).size).toBe(4);
    }
    const four = players.slice(0, 4);
    for (let i = 0; i < 20; i++) {
      const pairs = G.drawDyp(four, games).map((s) => [...s].sort().join('+'));
      expect(pairs).not.toContain('p1+p2');
    }
  });

  it('privacy: local names go, a deleted player’s name and id go', () => {
    const d = doc();
    const b = running();
    G.joinGame(d, b, user('b'), T0);
    G.addLocal(b, 'Feri', T0, 'x1');
    const g = G.recordResult(d, b, 'b', { sides: [['u:b'], ['l:x1']], score: [10, 3] }, T0, 'g');
    expect(G.clearLocalNames(g)).toBe(true);
    expect(g.sides[1][0].name).toBe('');
    expect(G.clearLocalNames(g)).toBe(false);
    expect(G.anonymizeGame(g, 'b', '—')).toBe(true);
    expect(g).toMatchObject({ reportedBy: '', userIds: [], sides: [[{ key: 'u:b', name: '—' }], [{ local: true }]] });
  });

  it('who may not join; a full game; a format that is none', () => {
    const d = doc();
    const b = running();
    expect(errKey(() => G.joinGame(d, b, user('b', { rulesVersion: 0 }), T0))).toBe('err_rules');
    expect(errKey(() => G.joinGame(d, b, user('b', { status: 'banned' }), T0))).toBe('err_banned');
    expect(errKey(() => G.setGame(b, 'chess' as 'dyp', T0))).toBe('err_bad_request');
    for (let i = 1; i < G.MAX_GAME_PLAYERS; i++) G.joinGame(d, b, user(`p${i}`), T0);
    expect(errKey(() => G.joinGame(d, b, user('late'), T0))).toBe('err_game_full');
    expect(G.joinGame(d, b, user('p1'), T0)).toMatchObject({ userId: 'p1' }); // in already
    expect(errKey(() => G.addLocal(b, 'Feri', T0, 'x'))).toBe('err_game_full');
  });

  it('a game disputed does not count; one they had no part in is left alone', () => {
    const d = doc();
    const b = running();
    G.joinGame(d, b, user('b'), T0);
    const g = G.recordResult(d, b, 'a', { sides: [['u:a'], ['u:b']], score: [10, 3] }, T0, 'g');
    G.confirmGame(g, 'b', false, T0 + 1);
    expect(g).toMatchObject({ status: 'disputed', decidedBy: 'b' });
    expect(G.casualStats([g], 'a').played).toBe(0);
    expect(G.anonymizeGame(g, 'z', '—')).toBe(false);
  });
});
