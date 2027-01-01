import { describe, expect, it } from 'vitest';
import { Fail } from '../../shared/errors';
import { createTournament, finishTournament, isComplete, recordResult } from '../../shared/engine/tournament';
import { DEFAULT_OPTIONS, DEFAULT_SETTINGS as TN_SETTINGS, type Player } from '../../shared/engine/types';
import * as E from '../../shared/events';
import { OPEN_END_MS } from '../../shared/events/eventForm';
import * as L from '../../shared/logic';
import { DEFAULT_SETTINGS, RULES_VERSION, type LocationDoc, type PlayEvent, type User } from '../../shared/types';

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

const errKey = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Fail) return e.key;
    throw e;
  }
  return null;
};

const input = (extra: Record<string, unknown> = {}) => ({
  type: 'tournament',
  name: 'Kupa',
  startsAt: T0 + 120 * MIN,
  endsAt: T0 + 360 * MIN,
  tableIds: ['t1'],
  setupMin: 30,
  capacity: 2,
  teamForm: 'doubles',
  access: 'open',
  ...extra,
});

function published(d = doc(), extra: Record<string, unknown> = {}) {
  const ev = E.createEvent(E.parseEventInput(input(extra), d), d, 'org', T0, 'ev1');
  E.setStatus(ev, 'published', T0);
  return ev;
}

describe('events', () => {
  it('checks the form', () => {
    const d = doc();
    expect(errKey(() => E.parseEventInput(input({ name: 'x' }), d))).toBe('err_event_name');
    expect(errKey(() => E.parseEventInput(input({ endsAt: T0 }), d))).toBe('err_event_order');
    const at = E.parseEventInput(input(), d).startsAt;
    expect(errKey(() => E.parseEventInput(input({ endsAt: at + 24 * 60 * MIN }), d))).toBeNull();
    expect(errKey(() => E.parseEventInput(input({ endsAt: at + 7 * 24 * 60 * MIN }), d))).toBeNull();
    expect(errKey(() => E.parseEventInput(input({ endsAt: at + 7 * 24 * 60 * MIN + 1 }), d))).toBe('err_event_long_public');
    // Several days only at a public location.
    const hidden = { ...d, public: false };
    expect(errKey(() => E.parseEventInput(input({ endsAt: at + 24 * 60 * MIN }), hidden))).toBeNull();
    expect(errKey(() => E.parseEventInput(input({ endsAt: at + 24 * 60 * MIN + 1 }), hidden))).toBe('err_event_long');
    expect(errKey(() => E.parseEventInput(input({ startsAt: null }), d))).toBe('err_event_start');
    expect(errKey(() => E.parseEventInput(input({ endsAt: 'x' }), d))).toBe('err_event_end');
    // No end given: it lasts until it is closed, OPEN_END_MS at most.
    // Signing up, when no time is given for it either: until it is closed.
    for (const endsAt of [null, undefined])
      expect(E.parseEventInput(input({ endsAt, registrationEndsAt: null }), d)).toMatchObject({ endsAt: at + OPEN_END_MS, endOpen: true, registrationEndsAt: at + OPEN_END_MS });
    expect(E.parseEventInput(input({ endsAt: null, registrationEndsAt: at + 60 * MIN }), d).registrationEndsAt).toBe(at + 60 * MIN);
    expect(E.parseEventInput(input({ registrationEndsAt: null }), d).registrationEndsAt).toBe(at);
    expect(E.parseEventInput(input(), d).endOpen).toBeUndefined();
    expect(errKey(() => E.parseEventInput(input({ endsAt: null, registrationEndsAt: at + OPEN_END_MS + 1 }), d))).toBe('err_event_reg');
    expect(errKey(() => E.parseEventInput(input({ registrationEndsAt: at + 1000 * MIN }), d))).toBe('err_event_reg');
    expect(errKey(() => E.createEvent(E.parseEventInput(input(), d), d, 'org', at + 1000 * MIN, 'x'))).toBe('err_event_past');
    expect(errKey(() => E.parseEventInput(input({ tableIds: ['nope'] }), d))).toBe('err_event_invalid');
    expect(errKey(() => E.parseEventInput(input({ capacity: 1 }), d))).toBe('err_event_capacity');
    expect(E.parseEventInput(input(), d).registrationEndsAt).toBe(T0 + 120 * MIN);
    // A hidden location's events are by invitation.
    expect(E.parseEventInput(input(), { ...d, public: false }).access).toBe('invite');
  });

  it('with no end given: closing it is its end; an end set later is its end', () => {
    const d = doc();
    const ev = published(d, { endsAt: null });
    const at = ev.startsAt;
    expect(ev).toMatchObject({ endsAt: at + OPEN_END_MS, endOpen: true });
    // Its tables are held until it is closed, at most OPEN_END_MS after the start.
    expect(E.holdOf(ev)?.until).toBe(at + OPEN_END_MS);
    // Changed, still with none: the latest end moves with the start.
    E.updateEvent(ev, E.parseEventInput(input({ endsAt: null, startsAt: at + 60 * MIN }), d), T0);
    expect(ev).toMatchObject({ endsAt: at + 60 * MIN + OPEN_END_MS, endOpen: true });
    // An end set: an ordinary event.
    E.updateEvent(ev, E.parseEventInput(input({ startsAt: at, endsAt: at + 180 * MIN }), d), T0);
    expect(ev.endOpen).toBeUndefined();
    E.updateEvent(ev, E.parseEventInput(input({ endsAt: null }), d), T0);
    // Started, but signing up is open until it is closed.
    E.register(ev, user('late'), at + 120 * MIN);
    // Closed three hours in: that is its end, and the tables are free.
    E.setStatus(ev, 'finished', at + 180 * MIN);
    expect(ev.endsAt).toBe(at + 180 * MIN);
    expect(ev.endOpen).toBeUndefined();
  });

  it('after the deadline new players sign up only if the organizer lets them, until the end', () => {
    const d = doc();
    const at = E.parseEventInput(input(), d).startsAt;
    const deadline = at - 30 * MIN;
    const strict = published(d, { registrationEndsAt: deadline });
    expect(errKey(() => E.register(strict, user('a'), deadline))).toBe('err_event_closed');

    const ev = published(d, { registrationEndsAt: deadline, lateSignup: true, capacity: 2 });
    for (const [i, id] of ['a', 'b'].entries()) expect(E.register(ev, user(id), deadline + i).status).toBe('registered');
    expect(E.register(ev, user('c'), at + 1).status).toBe('waitlist');
    expect(errKey(() => E.register(ev, user('d'), ev.endsAt))).toBe('err_event_closed');
    // A form opened before this setting existed does not send it: it stays. Switched off: the deadline holds.
    E.updateEvent(ev, E.parseEventInput(input({ registrationEndsAt: deadline }), d), T0);
    expect(ev.lateSignup).toBe(true);
    E.updateEvent(ev, E.parseEventInput(input({ registrationEndsAt: deadline, lateSignup: false }), d), T0);
    expect(errKey(() => E.register(ev, user('d'), deadline))).toBe('err_event_closed');
  });

  it('signs up, fills up, and moves the waiting list up', () => {
    const ev = published();
    expect(E.register(ev, user('a'), T0).status).toBe('registered');
    expect(errKey(() => E.register(ev, user('a'), T0))).toBe('err_event_joined');
    E.register(ev, user('b'), T0 + 1);
    expect(E.register(ev, user('c'), T0 + 2).status).toBe('waitlist');
    expect(E.register(ev, user('d'), T0 + 3).status).toBe('waitlist');
    expect(errKey(() => E.register(ev, user('e', { verified: false }), T0))).toBe('err_not_verified');

    const up = E.leave(ev, 'a', T0 + 10);
    expect(up.map((p) => p.userId)).toEqual(['c']);
    const v = E.eventView(ev, doc(), 'd', false, T0);
    expect(v.registered).toBe(2);
    expect(v.me?.position).toBe(1);
    // A visitor sees the counts, not the names.
    expect(E.eventView(ev, doc(), null, false, T0).participants).toBeUndefined();

    // Removed by the organizer: cannot come back alone; leaving is allowed back in.
    E.removeParticipant(ev, 'b');
    expect(errKey(() => E.register(ev, user('b'), T0 + 20))).toBe('err_forbidden');
    expect(E.register(ev, user('a'), T0 + 20).status).toBe('waitlist');
    // After the deadline, no more.
    expect(errKey(() => E.register(ev, user('x'), T0 + 120 * MIN))).toBe('err_event_closed');
    expect(errKey(() => E.leave(ev, 'c', T0 + 120 * MIN))).toBe('err_event_closed');
  });

  it('pairs are confirmed when both name each other', () => {
    const ev = published(doc(), { capacity: null });
    E.register(ev, user('a'), T0);
    E.register(ev, user('b'), T0);
    expect(errKey(() => E.setPartner(ev, 'a', 'zz'))).toBe('err_partner');
    E.setPartner(ev, 'a', 'b');
    expect(E.eventView(ev, doc(), 'a', false, T0).me?.partnerConfirmed).toBe(false);
    E.setPartner(ev, 'b', 'a');
    expect(E.eventView(ev, doc(), 'a', false, T0).me).toMatchObject({ partnerName: 'B', partnerConfirmed: true });
    // Leaving undoes the pair.
    E.leave(ev, 'b', T0);
    expect(E.eventView(ev, doc(), 'a', false, T0).me?.partnerId).toBeUndefined();
  });

  it('drafts can be published, finished early, cancelled; finished not reopened', () => {
    const d = doc();
    const ev = E.createEvent(E.parseEventInput(input(), d), d, 'org', T0, 'ev1');
    expect(E.holdOf(ev)).toBeNull();
    E.setStatus(ev, 'published', T0);
    expect(E.holdOf(ev)).toMatchObject({ from: T0 + 90 * MIN, until: T0 + 360 * MIN, tableIds: ['t1'] });
    E.register(ev, user('a'), T0);
    expect(errKey(() => E.setStatus(ev, 'draft', T0))).toBe('err_event_closed');
    E.setStatus(ev, 'finished', T0 + 200 * MIN);
    expect(ev.endsAt).toBe(T0 + 200 * MIN);
    expect(E.holdOf(ev)).toBeNull();
    expect(errKey(() => E.setStatus(ev, 'published', T0))).toBe('err_event_closed');
  });

  it('a cancelled event can be reopened before its end, with its players and invite link', () => {
    const d = doc();
    const ev = E.createEvent(E.parseEventInput(input(), d), d, 'org', T0, 'ev1');
    E.setStatus(ev, 'published', T0);
    E.register(ev, user('a'), T0);
    ev.inviteToken = 'secret';
    E.setStatus(ev, 'cancelled', T0);
    expect(E.holdOf(ev)).toBeNull();
    expect(errKey(() => E.setStatus(ev, 'draft', T0))).toBe('err_event_closed');
    E.setStatus(ev, 'published', T0 + MIN);
    expect(ev).toMatchObject({ status: 'published', inviteToken: 'secret' });
    expect(ev.participants.map((p) => p.userId)).toEqual(['a']);
    expect(E.holdOf(ev)).not.toBeNull();
    // Once over, it stays cancelled.
    E.setStatus(ev, 'cancelled', T0);
    expect(errKey(() => E.setStatus(ev, 'published', T0 + 400 * MIN))).toBe('err_event_past');
  });

  it('invitation-only: the invited and those with the link sign up; declining and inviting again', () => {
    const ev = published(doc(), { access: 'invite', capacity: null });
    expect(errKey(() => E.register(ev, user('a'), T0))).toBe('err_forbidden');
    expect(E.invite(ev, user('a'), 'org', T0)).toBe(true);
    expect(E.invite(ev, user('a'), 'org', T0)).toBe(false); // already on the list
    let v = E.eventView(ev, doc(), 'a', false, T0);
    expect(v).toMatchObject({ invited: true, registrationOpen: true, registered: 0, me: { status: 'invited' } });
    // Others do not see who is invited; organizers do.
    E.register(ev, user('a'), T0);
    E.invite(ev, user('b'), 'org', T0);
    expect(E.eventView(ev, doc(), 'a', false, T0).participants?.map((p) => p.name)).toEqual(['A']);
    expect(E.eventView(ev, doc(), 'org', true, T0).participants?.map((p) => p.status)).toEqual(['registered', 'invited']);
    // Declined: may still accept later.
    E.leave(ev, 'b', T0);
    expect(E.register(ev, user('b'), T0 + 1).status).toBe('registered');
    // With the link.
    expect(E.register(ev, user('c'), T0, true).status).toBe('registered');
    // Removed: back only when invited again.
    E.removeParticipant(ev, 'c');
    expect(errKey(() => E.register(ev, user('c'), T0, true))).toBe('err_forbidden');
    E.invite(ev, user('c'), 'org', T0);
    expect(E.register(ev, user('c'), T0).status).toBe('registered');
    v = E.eventView(ev, doc(), 'c', false, T0);
    expect(v.me?.status).toBe('registered');
  });

  it('reminds once, a day before', () => {
    const ev = published();
    expect(E.reminderDue(ev, T0)).toBe(true);
    expect(E.reminderDue(ev, T0 - 24 * 60 * MIN)).toBe(false);
    ev.remindedAt = T0;
    expect(E.reminderDue(ev, T0)).toBe(false);
  });

  it('check-in: players in the window, staff any time; walk-ins go in over the limit', () => {
    const ev = published(); // starts T0+120', capacity 2
    E.register(ev, user('a'), T0);
    E.register(ev, user('b'), T0);
    E.register(ev, user('c'), T0); // waiting
    expect(errKey(() => E.checkIn(ev, 'a', T0, false))).toBe('err_event_closed'); // too early
    expect(E.checkIn(ev, 'a', T0 + 60 * MIN, false).checkedInAt).toBe(T0 + 60 * MIN);
    E.checkIn(ev, 'b', T0, true);
    E.checkIn(ev, 'b', T0, true, false);
    expect(ev.participants.find((p) => p.userId === 'b')!.checkedInAt).toBeUndefined();
    expect(errKey(() => E.checkIn(ev, 'zz', T0 + 60 * MIN, false))).toBe('err_not_found');
    E.addWalkIn(ev, user('c'), T0 + 70 * MIN);
    E.addWalkIn(ev, user('d'), T0 + 70 * MIN);
    const v = E.eventView(ev, doc(), 'org', true, T0 + 70 * MIN);
    expect(v).toMatchObject({ registered: 4, waitlist: 0, checkedIn: 3, checkInOpen: true });
  });

  it('runs a tournament on the event: players from its list, tables from the location', () => {
    const d = doc();
    const ev = published(d, { capacity: null });
    for (const x of ['a', 'b', 'c', 'd']) E.register(ev, user(x), T0);
    const raw = { mode: 'round_robin', formation: 'single', playerIds: ['a', 'b', 'c', 'd'], tableIds: ['t1', 't2'], settings: { goalsToWin: 5 } };
    expect(errKey(() => E.parseTournamentInput({ ...raw, playerIds: ['a', 'x'] }, ev, d))).toBe('err_bad_request');
    expect(errKey(() => E.parseTournamentInput({ ...raw, tableIds: ['nope'] }, ev, d))).toBe('err_bad_request');
    const input = E.parseTournamentInput(raw, ev, d);
    expect(input).toMatchObject({ name: 'Kupa', settings: { goalsToWin: 5, scoring: 'goals' } });
    const tn = E.addTournament(ev, input, T0);
    expect(tn.matches.length).toBe(6); // everyone against everyone
    expect(tn.participants.flatMap((p) => p.playerIds).sort()).toEqual(['a', 'b', 'c', 'd']);
    const m = tn.matches.find((x) => x.tableId)!;
    const after = E.changeTournament(ev, tn.id, (x) => recordResult(x, m.id, [{ a: 5, b: 3 }]), T0);
    expect(after.matches.find((x) => x.id === m.id)!.status).toBe('done');
    expect(E.eventView(ev, d, null, false, T0).tournaments).toMatchObject([{ id: tn.id, mode: 'round_robin', status: 'running' }]);
    // Too few for the engine.
    expect(errKey(() => E.addTournament(ev, E.parseTournamentInput({ ...raw, playerIds: ['a'] }, ev, d), T0))).toBe('err_min_players');
    E.removeTournament(ev, tn.id);
    expect(errKey(() => E.tournamentOf(ev, tn.id))).toBe('err_no_tournament');
  });

  it('the coin toss before a match: once, by its players or staff; staff may toss again; not after a result', () => {
    const d = doc();
    const ev = published(d, { capacity: null });
    for (const x of ['a', 'b', 'c', 'd']) E.register(ev, user(x), T0);
    const tn = E.addTournament(
      ev,
      E.parseTournamentInput({ mode: 'swiss', formation: 'single', playerIds: ['a', 'b', 'c', 'd'], tableIds: ['t1', 't2'], options: { seeding: 'order' } }, ev, d),
      T0,
    );
    const m = tn.matches.find((x) => E.sideOf(tn, x.id, 'a') !== null)!;
    const heads = () => 0 as const;
    const tails = () => 1 as const;
    // Only its players (or staff), and a match that is there.
    expect(errKey(() => E.tossCoin(ev, tn.id, m.id, 'b', false, heads, T0))).toBe('err_not_your_match');
    expect(errKey(() => E.tossCoin(ev, tn.id, 'nope', 'a', false, heads, T0))).toBe('err_no_match');
    expect(E.tossCoin(ev, tn.id, m.id, 'a', false, tails, T0)).toEqual({ tournamentId: tn.id, matchId: m.id, winner: 1, by: 'a', at: T0 });
    // Once for the players, either of them; staff toss again.
    expect(errKey(() => E.tossCoin(ev, tn.id, m.id, 'c', false, heads, T0))).toBe('err_toss_done');
    E.tossCoin(ev, tn.id, m.id, 'org', true, heads, T0 + 1);
    expect(E.tossesOf(ev, tn.id)).toEqual([{ tournamentId: tn.id, matchId: m.id, winner: 0, by: 'org', at: T0 + 1 }]);
    // After a result was entered: no more.
    const side = E.sideOf(tn, m.id, 'a')!;
    E.reportResult(ev, tn.id, m.id, { id: 'a', name: 'A' }, side === 0 ? [{ a: 7, b: 3 }] : [{ a: 3, b: 7 }], false, T0);
    expect(errKey(() => E.tossCoin(ev, tn.id, m.id, 'org', true, heads, T0))).toBe('err_toss_late');
    // The other match has its own; the tournament gone, its tosses too.
    const m2 = tn.matches.find((x) => x.id !== m.id)!;
    E.tossCoin(ev, tn.id, m2.id, 'b', false, heads, T0);
    expect(E.tossOf(ev, tn.id, m2.id)?.winner).toBe(0);
    E.removeTournament(ev, tn.id);
    expect(ev.matchTosses).toEqual([]);
  });

  it('the coin toss rule of a tournament: none, by button, or by the server as a match gets its table', () => {
    const d = doc();
    const ev = published(d, { capacity: null });
    for (const x of ['a', 'b', 'c', 'd']) E.register(ev, user(x), T0);
    expect(E.parseTossRule(undefined)).toEqual({ mode: 'off', decides: 'choice' });
    expect(E.parseTossRule({ mode: 'auto' })).toEqual({ mode: 'auto', decides: 'choice' });
    expect(errKey(() => E.parseTossRule({ mode: 'button', decides: 'everything' }))).toBe('err_bad_request');
    // Made before the rule could be set: by button, the winner chooses.
    expect(E.tossRuleOf({})).toEqual({ mode: 'button', decides: 'choice' });
    const input = () => E.parseTournamentInput({ mode: 'swiss', formation: 'single', playerIds: ['a', 'b', 'c', 'd'], tableIds: ['t1'], options: { seeding: 'order' } }, ev, d);
    const heads = () => 0 as const;
    const off = E.addTournament(ev, input(), T0, Math.random, { toss: E.parseTossRule(undefined) });
    const om = off.matches.find((x) => E.sideOf(off, x.id, 'a') !== null)!;
    expect(errKey(() => E.tossCoin(ev, off.id, om.id, 'org', true, heads, T0))).toBe('err_toss_off');
    expect(E.autoToss(ev, heads, T0)).toBe(0);
    // By the server: only the match with a table (one table, two matches), once; the players do not toss.
    const auto = E.addTournament(ev, input(), T0, Math.random, { toss: { mode: 'auto', decides: 'side' } });
    expect(E.autoToss(ev, heads, T0)).toBe(1);
    expect(E.autoToss(ev, heads, T0)).toBe(0);
    const [withTable] = auto.matches.filter((x) => x.tableId);
    expect(E.tossesOf(ev, auto.id)).toEqual([{ tournamentId: auto.id, matchId: withTable.id, winner: 0, by: 'system', at: T0 }]);
    const playerOf = (matchId: string) => ['a', 'b', 'c', 'd'].find((x) => E.sideOf(auto, matchId, x) !== null)!;
    expect(errKey(() => E.tossCoin(ev, auto.id, withTable.id, playerOf(withTable.id), false, heads, T0))).toBe('err_toss_done');
    const waiting = auto.matches.find((x) => !x.tableId && !x.bye)!;
    expect(errKey(() => E.tossCoin(ev, auto.id, waiting.id, playerOf(waiting.id), false, heads, T0))).toBe('err_toss_late');
  });

  it('results (both sides): an entry waits for the other side, which confirms or disputes; staff decide', () => {
    const d = doc();
    const ev = published(d, { capacity: null });
    for (const x of ['a', 'b', 'c', 'd']) E.register(ev, user(x), T0);
    const tn = E.addTournament(
      ev,
      E.parseTournamentInput({ mode: 'swiss', formation: 'single', playerIds: ['a', 'b', 'c', 'd'], tableIds: ['t1', 't2'], options: { seeding: 'order' } }, ev, d),
      T0,
    );
    // Seeded order: a–c and b–d.
    const m = tn.matches.find((x) => E.sideOf(tn, x.id, 'a') !== null)!;
    const [sa, sc] = [E.sideOf(tn, m.id, 'a'), E.sideOf(tn, m.id, 'c')];
    expect([sa, sc].sort()).toEqual([0, 1]);
    const win = (side: 0 | 1) => (side === 0 ? [{ a: 7, b: 3 }] : [{ a: 3, b: 7 }]);
    const name = (x: string) => ({ id: x, name: x.toUpperCase() });

    expect(errKey(() => E.reportResult(ev, tn.id, m.id, name('b'), win(0), false, T0))).toBe('err_not_your_match');
    // A enters a win: it waits for C.
    expect(E.reportResult(ev, tn.id, m.id, name('a'), win(sa!), false, T0)).toBe('recorded');
    expect(E.tournamentOf(ev, tn.id).matches.find((x) => x.id === m.id)!.status).toBe('pending');
    // A may correct before C answers.
    expect(E.reportResult(ev, tn.id, m.id, name('a'), [{ a: 7, b: 5 }].map((s) => (sa === 0 ? s : { a: s.b, b: s.a })), false, T0)).toBe('recorded');
    // C says otherwise: disputed; the next round waits.
    expect(E.reportResult(ev, tn.id, m.id, name('c'), win(sc!), false, T0)).toBe('disputed');
    expect(E.disputedMatches(ev, tn.id)).toEqual([m.id]);
    expect(errKey(() => E.checkNoDisputes(ev, tn.id))).toBe('err_disputed');
    // Staff decide; then players cannot change it.
    expect(E.reportResult(ev, tn.id, m.id, name('org'), win(sa!), true, T0)).toBe('recorded');
    expect(E.disputedMatches(ev, tn.id)).toEqual([]);
    expect(errKey(() => E.reportResult(ev, tn.id, m.id, name('c'), win(sc!), false, T0))).toBe('err_result_confirmed');

    // The other match: B enters, D confirms with the same score; then locked for players.
    const m2 = tn.matches.find((x) => x.id !== m.id)!;
    const sb = E.sideOf(tn, m2.id, 'b')!;
    expect(E.reportResult(ev, tn.id, m2.id, name('b'), win(sb), false, T0)).toBe('recorded');
    expect(E.myMatch(ev, d, 'd')).toMatchObject({ matchId: m2.id }); // D still has to confirm
    expect(E.reportResult(ev, tn.id, m2.id, name('d'), win(sb), false, T0)).toBe('confirmed');
    expect(E.tournamentOf(ev, tn.id).matches.find((x) => x.id === m2.id)!.status).toBe('done');
    expect(errKey(() => E.reportResult(ev, tn.id, m2.id, name('d'), win(sb === 0 ? 1 : 0), false, T0))).toBe('err_result_confirmed');
    expect(E.myMatch(ev, d, 'a')).toBeUndefined(); // round 1 is over for A

    // Staff take one back: open again, entries gone.
    E.clearMatch(ev, tn.id, m2.id, T0);
    expect(E.reportsOf(ev, tn.id, m2.id)).toEqual([]);
    expect(E.myMatch(ev, d, 'b')).toMatchObject({ matchId: m2.id, opponent: 'D' });
  });

  it('results (one entry is enough), and switching the rule any time', () => {
    const d = doc();
    const ev = published(d, { capacity: null });
    for (const x of ['a', 'b', 'c', 'd']) E.register(ev, user(x), T0);
    ev.inviteToken = 'tok';
    const tn = E.addTournament(
      ev,
      E.parseTournamentInput({ mode: 'swiss', formation: 'single', playerIds: ['a', 'b', 'c', 'd'], tableIds: ['t1', 't2'], options: { seeding: 'order' } }, ev, d),
      T0,
    );
    const name = (x: string) => ({ id: x, name: x.toUpperCase() });
    const win = (side: 0 | 1) => (side === 0 ? [{ a: 7, b: 3 }] : [{ a: 3, b: 7 }]);
    const status = (mid: string) => E.tournamentOf(ev, tn.id).matches.find((x) => x.id === mid)!.status;
    const m = tn.matches.find((x) => E.sideOf(tn, x.id, 'a') !== null)!;
    const m2 = tn.matches.find((x) => x.id !== m.id)!;
    expect(E.eventView(ev, d, 'a', false, T0).resultConfirm).toBe('both');

    // Under the default rule B's entry waits…
    const sb = E.sideOf(tn, m2.id, 'b')!;
    E.reportResult(ev, tn.id, m2.id, name('b'), win(sb), false, T0);
    expect(status(m2.id)).toBe('pending');
    // …and counts once the rule becomes "one entry"; nothing else about the event changes.
    expect(E.setResultConfirm(ev, 'single', T0 + 1)).toBe(1);
    expect(status(m2.id)).toBe('done');
    expect(ev.inviteToken).toBe('tok');
    expect(errKey(() => E.reportResult(ev, tn.id, m2.id, name('d'), win(sb === 0 ? 1 : 0), false, T0))).toBe('err_result_confirmed');

    // One entry is enough, and final for players.
    const sa = E.sideOf(tn, m.id, 'a')!;
    expect(E.reportResult(ev, tn.id, m.id, name('c'), win(sa), false, T0)).toBe('recorded');
    expect(status(m.id)).toBe('done');
    expect(errKey(() => E.reportResult(ev, tn.id, m.id, name('a'), win(sa === 0 ? 1 : 0), false, T0))).toBe('err_result_confirmed');
    expect(errKey(() => E.reportResult(ev, tn.id, m.id, name('c'), win(sa === 0 ? 1 : 0), false, T0))).toBe('err_result_confirmed');
    // Staff can still change it.
    expect(E.reportResult(ev, tn.id, m.id, name('org'), win(sa === 0 ? 1 : 0), true, T0)).toBe('recorded');

    // Back to both sides: no-op when unchanged.
    expect(E.setResultConfirm(ev, 'both', T0 + 2)).toBe(0);
    expect(E.resultConfirmOf(ev)).toBe('both');
    expect(E.setResultConfirm(ev, 'both', T0 + 3)).toBe(0);
  });

  it('the holds that are not as the events say: missing, left behind, out of date; not what is over', () => {
    const d = doc();
    const ev = published(d);
    expect(E.wrongHolds(d, [ev], T0)).toEqual(['ev1']);
    E.applyHold(d, ev, T0);
    expect(E.wrongHolds(d, [ev], T0)).toEqual([]);
    expect(E.wrongHolds(d, [{ ...ev, setupMin: ev.setupMin + 5 }], T0)).toEqual(['ev1']);
    expect(E.wrongHolds(d, [{ ...ev, status: 'cancelled' }], T0)).toEqual(['ev1']);
    expect(E.wrongHolds({ ...d, eventHolds: [] }, [ev], ev.endsAt)).toEqual([]);
    // Tournaments at a booking: the table is the booking's.
    expect(E.wrongHolds({ ...d, eventHolds: [] }, [{ ...ev, booking: { id: 'b1', tableId: 't1' } }], T0)).toEqual([]);
  });

  it('two events cannot hold the same table at once', () => {
    const d = doc();
    E.applyHold(d, published(d), T0);
    const other = published(d, { startsAt: T0 + 300 * MIN, endsAt: T0 + 400 * MIN });
    other.id = 'ev2';
    expect(errKey(() => E.checkHoldFree(d, E.holdOf(other)!))).toBe('err_event_table_taken');
    other.tableIds = ['t2'];
    expect(errKey(() => E.checkHoldFree(d, E.holdOf(other)!))).toBeNull();
  });
});

describe('the hold on the tables', () => {
  /** An event has t1 from T0+90' on; somebody waits for the table since T0, and is still here `at`. */
  const waiting = (at: number) => {
    const d = doc();
    const ev = published(d);
    E.applyHold(d, ev, T0);
    d.queue.push({ id: 'q1', tableId: 't1', userId: 'q', userName: 'Q', joinedAt: T0, refreshedAt: at });
    return { d, ev };
  };
  const request = (minutes: 30 | 60) => ({ minutes, conditionOk: true, token: `tok${minutes}`, newCode: () => '1234' });

  it('bookings must end before the setup; the table is locked during the event', () => {
    const d = doc();
    E.applyHold(d, published(d), T0); // t1 held from T0+90' to T0+360'
    const a = user('a');
    const act = () => L.activityOf([d], 'a', T0);
    expect(errKey(() => L.book(d, 't1', a, act(), request(60), T0 + 40 * MIN, 'b1'))).toBe('err_event_soon');
    // t2 is not held.
    expect(errKey(() => L.book(d, 't2', a, act(), request(60), T0 + 40 * MIN, 'b0'))).toBeNull();
    L.cancelOwn(d, 't2', 'a', T0 + 40 * MIN);
    // Asked in time, approved too late: an hour from then runs into the event.
    const late = L.book(d, 't1', a, act(), request(60), T0 + 25 * MIN, 'b1');
    expect(errKey(() => L.approve(d, late.id, a, L.activityOf([d], 'a', T0 + 31 * MIN), T0 + 31 * MIN))).toBe('err_event_soon');
    L.cancelOwn(d, 't1', 'a', T0 + 31 * MIN);
    const b = L.book(d, 't1', a, L.activityOf([d], 'a', T0), request(60), T0, 'b3');
    L.approve(d, b.id, a, act(), T0 + 5 * MIN);
    expect(L.tableView(d, d.tables[0], T0 + 10 * MIN, 'a').mine?.maxEndsAt).toBe(T0 + 90 * MIN);
    expect(errKey(() => L.extend(d, 't1', 'a', 30, T0 + 60 * MIN))).toBe('err_event_soon');

    const during = L.tableView(d, d.tables[0], T0 + 100 * MIN, null);
    expect(during).toMatchObject({ state: 'locked', lockReason: 'event', eventId: 'ev1', lockNote: 'Kupa' });
    expect(L.tableView(d, d.tables[0], T0, null).eventSoon).toMatchObject({ eventId: 'ev1', at: T0 + 90 * MIN });
    expect(errKey(() => L.book(d, 't1', user('c'), L.activityOf([d], 'c', T0 + 100 * MIN), request(30), T0 + 100 * MIN, 'b2'))).toBe(
      'err_table_locked',
    );
    // After the event the table is free; prune drops the hold.
    expect(L.tableState(d, d.tables[0], T0 + 361 * MIN)).toBe('free');
    L.prune(d, T0 + 361 * MIN);
    expect(d.eventHolds).toEqual([]);
  });

  it('whoever waits as an event takes the table gets their whole turn after it, tidied up in between or not', () => {
    const d = doc();
    const at = T0 + 60 * MIN;
    const b = L.book(d, 't1', user('a'), L.activityOf([d], 'a', at), request(60), at, 'b1');
    L.approve(d, b.id, user('a'), L.activityOf([d], 'a', at), at);
    L.joinQueue(d, 't1', user('q'), L.activityOf([d], 'q', at), at, 'q1');
    const ev = published(d, { endsAt: T0 + 130 * MIN });
    E.applyHold(d, ev, T0); // t1 held from T0+90'
    expect(E.cutForEvent(d, ev, at).map((x) => x.id)).toEqual(['b1']);
    expect(b.endsAt).toBe(T0 + 90 * MIN);

    const now = ev.endsAt + MIN;
    d.queue[0].refreshedAt = ev.endsAt - MIN; // still here
    const offer = L.offerState(d, d.tables[0], now).offer;
    expect(offer).toMatchObject({ entry: { userId: 'q' }, from: ev.endsAt });
    L.prune(d, now);
    expect(L.offerState(d, d.tables[0], now).offer).toEqual(offer);
  });

  it('whoever waits gets their whole turn also when the event gives the table back early', () => {
    const at = T0 + 200 * MIN; // the table was last played on hours ago
    const early: Array<[string, (ev: PlayEvent) => void]> = [
      ['called off', (ev) => E.setStatus(ev, 'cancelled', at)],
      ['closed', (ev) => E.setStatus(ev, 'finished', at)],
      ['put off', (ev) => void Object.assign(ev, { startsAt: T0 + 400 * MIN, endsAt: T0 + 500 * MIN })],
      ['on another table', (ev) => void (ev.tableIds = ['t2'])],
    ];
    for (const [how, change] of early) {
      const { d, ev } = waiting(at);
      change(ev);
      E.applyHold(d, ev, at);
      expect(L.offerState(d, d.tables[0], at).offer, how).toMatchObject({ entry: { userId: 'q' }, from: at });
    }
  });

  it('an event that did not have the table yet, or still has it, does not start the turns again', () => {
    const { d, ev } = waiting(T0 + 200 * MIN);
    ev.name = 'Kupa 2';
    E.applyHold(d, ev, T0 + 200 * MIN);
    expect(d.tables[0].unlockedAt).toBeUndefined();
    const ahead = waiting(T0 + 10 * MIN);
    E.setStatus(ahead.ev, 'cancelled', T0 + 10 * MIN);
    E.applyHold(ahead.d, ahead.ev, T0 + 10 * MIN);
    expect(ahead.d.tables[0].unlockedAt).toBeUndefined();
  });
});

describe('podium', () => {
  const players: Player[] = ['A', 'B', 'C', 'D'].map((n) => ({ id: n, name: n, level: null, position: 'any', archived: false, createdAt: 0 }));
  const play = (thirdPlace: boolean) => {
    let t = createTournament(
      {
        name: 'K',
        eventId: 'e',
        mode: 'elimination',
        formation: 'single',
        players,
        tableIds: ['t1', 't2'],
        settings: TN_SETTINGS,
        options: { ...DEFAULT_OPTIONS, seeding: 'order', thirdPlace },
      },
      () => 0.5,
      T0,
    );
    for (let i = 0; i < 10 && !isComplete(t); i++) {
      const m = t.matches.find((x) => x.status !== 'done' && x.tableId);
      if (!m) break;
      t = recordResult(t, m.id, [{ a: TN_SETTINGS.goalsToWin, b: 0 }]);
    }
    return t;
  };

  it('is empty while the tournament runs, places 1–3 once it is finished', () => {
    const t = play(true);
    expect(E.podiumOf(t)).toEqual([]);
    expect(E.podiumOf(finishTournament(t, T0)).map((p) => p.place)).toEqual([1, 2, 3]);
  });

  it('shows shared third places without a third-place match', () => {
    const podium = E.podiumOf(finishTournament(play(false), T0));
    expect(podium.map((p) => p.place)).toEqual([1, 2, 3, 3]);
  });
});
