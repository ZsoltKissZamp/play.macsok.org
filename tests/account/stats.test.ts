import { describe, expect, it } from 'vitest';
import { canEditMatch, canStartNextRound, isComplete, startNextRound } from '../../shared/engine/tournament';
import * as E from '../../shared/events';
import { computeUserStats, placeOf, sessionsOf } from '../../shared/account/stats';
import { DEFAULT_SETTINGS, RULES_VERSION, type LocationDoc, type LogEvent, type User } from '../../shared/types';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 7, 17, 0);

const doc = (): LocationDoc => ({
  id: 'loc',
  name: 'Klub',
  address: '',
  createdAt: 0,
  settings: { ...DEFAULT_SETTINGS },
  public: true,
  barOpen: true,
  barChangedAt: 0,
  tables: [
    { id: 't1', name: 'Asztal 1', qrToken: 'q1', active: true },
    { id: 't2', name: 'Asztal 2', qrToken: 'q2', active: true },
  ],
  bookings: [],
  queue: [],
  intents: [],
});
const user = (id: string): User => ({
  id,
  email: `${id}@x.hu`,
  name: id.toUpperCase(),
  passwordHash: '',
  verified: true,
  createdAt: 0,
  rulesVersion: RULES_VERSION,
  status: 'active',
  sessionVersion: 1,
});
const names = { location: (id: string) => (id === 'loc' ? 'Klub' : undefined), table: (_l: string, t: string) => (t === 't1' ? 'Asztal 1' : 'Asztal 2') };
const ev = (kind: LogEvent['kind'], at: number, extra: Partial<LogEvent> = {}): LogEvent => ({
  kind,
  at,
  userId: 'a',
  locationId: 'loc',
  tableId: 't1',
  bookingId: 'b1',
  ...extra,
});

describe('the player summary', () => {
  it('table time: ended early, ran out with an extension, still running, someone else', () => {
    const log: LogEvent[] = [
      // 30 minutes booked, ended after 20.
      ev('approve', T0, { data: { minutes: 30 } }),
      ev('end', T0 + 20 * MIN),
      // 30 + 30 extension, ran out (no end in the log).
      ev('approve', T0 + DAYS(1), { bookingId: 'b2', tableId: 't2', data: { minutes: 30 } }),
      ev('extend', T0 + DAYS(1) + 25 * MIN, { bookingId: 'b2', tableId: 't2', data: { minutes: 30 } }),
      // Running now: counts until now.
      ev('approve', T0 + DAYS(2), { bookingId: 'b3', data: { minutes: 60 } }),
      // A request that was never approved, and another player's booking.
      ev('request', T0, { bookingId: 'b4' }),
      ev('approve', T0, { bookingId: 'b5', userId: 'z', data: { minutes: 60 } }),
    ];
    const s = sessionsOf(log, 'a', T0 + DAYS(2) + 10 * MIN);
    expect(s.map((x) => [x.bookingId, x.minutes])).toEqual([
      ['b3', 10],
      ['b2', 60],
      ['b1', 20],
    ]);

    const st = computeUserStats('a', log, [], names, T0 + DAYS(3));
    expect(st.tables).toMatchObject({ sessions: 3, minutes: 140, locations: [{ id: 'loc', name: 'Klub', sessions: 3, minutes: 140 }] });
    expect(st.tables.top[0]).toMatchObject({ tableName: 'Asztal 1', sessions: 2, minutes: 80 });
    // A period counts what started in it.
    expect(computeUserStats('a', log, [], names, T0 + DAYS(3), { from: T0 + DAYS(1) }).tables.sessions).toBe(2);
  });

  it('tournament matches, team goals, places and events', () => {
    const d = doc();
    const e = E.createEvent(
      E.parseEventInput(
        { type: 'tournament', name: 'Kupa', startsAt: T0 + 60 * MIN, endsAt: T0 + 300 * MIN, tableIds: ['t1', 't2'], capacity: null, teamForm: 'single', access: 'open' },
        d,
      ),
      d,
      'org',
      T0,
      'ev1',
    );
    E.setStatus(e, 'published', T0);
    for (const x of ['a', 'b', 'c']) E.register(e, user(x), T0);
    E.checkIn(e, 'a', T0 + 30 * MIN, true);
    const tn = E.addTournament(
      e,
      E.parseTournamentInput({ mode: 'round_robin', formation: 'single', playerIds: ['a', 'b', 'c'], tableIds: ['t1', 't2'], settings: { goalsToWin: 5 } }, e, d),
      T0,
      () => 0.5,
    );
    // A wins all their games 5:2; the rest as it comes. Round by round, as on the day.
    for (let round = 0; round < 10; round++) {
      const t = E.tournamentOf(e, tn.id);
      for (const m of t.matches.filter((x) => !x.bye && x.status === 'pending' && canEditMatch(t, x))) {
        const sa = E.sideOf(t, m.id, 'a');
        const sets = sa === null ? [{ a: 5, b: 3 }] : sa === 0 ? [{ a: 5, b: 2 }] : [{ a: 2, b: 5 }];
        E.reportResult(e, tn.id, m.id, { id: 'org', name: 'Org' }, sets, true, T0);
      }
      const now = E.tournamentOf(e, tn.id);
      if (isComplete(now) || !canStartNextRound(now)) break;
      E.changeTournament(e, tn.id, (x) => startNextRound(x, () => 0.5), T0);
    }
    let st = computeUserStats('a', [], [e], names, T0);
    expect(st.matches).toEqual({ played: 2, won: 2, lost: 0, drawn: 0, goalsFor: 10, goalsAgainst: 4 });
    expect(st.tournaments).toMatchObject({ played: 1, wins: 0, podiums: 0, best: null, list: [{ name: 'Kupa', finished: false, place: null, of: 3 }] });
    expect(st.events).toEqual({ joined: 1, attended: 1 });

    E.changeTournament(e, tn.id, (t) => ({ ...t, status: 'finished', finishedAt: T0 }), T0);
    expect(placeOf(E.tournamentOf(e, tn.id), 'a')).toBe(1);
    st = computeUserStats('a', [], [e], names, T0);
    expect(st.tournaments).toMatchObject({ wins: 1, podiums: 1, best: 1 });
    expect(st.lastPlayedAt).toBe(e.startsAt);
    // Someone who was not there.
    expect(computeUserStats('z', [], [e], names, T0)).toMatchObject({ matches: { played: 0 }, tournaments: { played: 0 }, events: { joined: 0 } });
    // By type; one the organizer left out is only an event they were at.
    expect(st.byType).toEqual([{ type: 'tournament', played: 2, won: 2 }]);
    expect(computeUserStats('a', [], [{ ...e, type: 'practice' }, { ...e, type: 'private', booking: { id: 'b', tableId: 't1' } }], names, T0).byType).toEqual([
      { type: 'practice', played: 2, won: 2 },
      { type: 'other', played: 2, won: 2 },
    ]);
    expect(computeUserStats('a', [], [{ ...e, type: 'practice', inStats: false }], names, T0)).toMatchObject({
      matches: { played: 0 }, byType: [], tournaments: { played: 0 }, events: { joined: 1, attended: 1 }, tables: { top: st.tables.top },
    });
    // Cancelled events do not count.
    e.status = 'cancelled';
    expect(computeUserStats('a', [], [e], names, T0).matches.played).toBe(0);
  });
});

describe('what does not fit', () => {
  it('log entries without a start, a table or a length; names gone since', () => {
    const log = [
      ev('end', T0, { bookingId: 'only-end', userId: 'a' }),
      ev('approve', T0, { bookingId: 'no-table', userId: 'a', tableId: undefined, data: { minutes: 30 } }),
      ev('approve', T0, { bookingId: 'b', userId: 'a', locationId: 'old', data: { minutes: 'x' } }),
    ];
    const st = computeUserStats('a', log, [], { location: () => undefined, table: () => undefined }, T0 + DAYS(1));
    expect(st.tables).toMatchObject({ sessions: 1, minutes: 0, locations: [{ name: '?' }], top: [{ locationName: '?', tableName: '?' }] });
    expect(computeUserStats('a', log, [], names, T0 + DAYS(1), { to: T0 }).tables.sessions).toBe(0);
  });

  it('places: in a bracket, in groups, of somebody who did not play; a draw', () => {
    const people = ['a', 'b', 'c', 'd'];
    const e = { ...E.createEvent({ type: 'tournament', name: 'Kupa', description: '', prizes: '', fee: '', startsAt: T0, endsAt: T0 + DAYS(1), registrationEndsAt: T0, tableIds: ['t1'], setupMin: 0, capacity: null, teamForm: 'single', access: 'open' }, doc(), 'o', T0, 'e'), status: 'published' as const };
    e.participants = people.map((id) => ({ userId: id, name: id, status: 'registered', at: T0 }));
    const add = (name: string, mode: string, options = {}) =>
      E.addTournament(e, E.parseTournamentInput({ name, mode, formation: 'single', playerIds: people, tableIds: ['t1'], settings: { goalsToWin: 5, allowDraw: true }, options: { seeding: 'order', ...options } }, e, doc()), T0, () => 0);
    const cup = add('B kupa', 'elimination');
    const groups = add('A csoport', 'round_robin', { groups: 2 });
    for (const t of [cup, groups])
      for (;;) {
        const m = E.tournamentOf(e, t.id).matches.find((x) => x.status === 'pending' && x.sides.every((s) => s.participantIds.length));
        if (!m) break;
        const own = E.sideOf(E.tournamentOf(e, t.id), m.id, 'a');
        E.reportResult(e, t.id, m.id, { id: 'o', name: 'O' }, [t === groups ? { a: 4, b: 4 } : own === 1 ? { a: 0, b: 5 } : { a: 5, b: 0 }], true, T0);
      }
    for (const t of [cup, groups]) E.changeTournament(e, t.id, (x) => ({ ...x, status: 'finished' }), T0);
    expect([placeOf(E.tournamentOf(e, cup.id), 'a'), placeOf(E.tournamentOf(e, cup.id), 'z'), placeOf(E.tournamentOf(e, groups.id), 'a')]).toEqual([1, null, null]);
    const st = computeUserStats('a', [], [e], names, T0);
    expect(st.matches).toMatchObject({ won: 2, drawn: 1, lost: 0 });
    expect(computeUserStats('d', [], [e], names, T0).matches.lost).toBeGreaterThan(0);
    // On the same day: by name.
    expect(st.tournaments.list.map((t) => t.name)).toEqual(['A csoport', 'B kupa']);
  });
});

function DAYS(n: number) {
  return n * 24 * 60 * MIN;
}
