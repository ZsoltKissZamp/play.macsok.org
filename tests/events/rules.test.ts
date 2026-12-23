// The refusals and the rare turns of the event rules.
import { describe, expect, it } from 'vitest';
import { finishTournament, recordResult } from '../../shared/engine/tournament';
import { Fail } from '../../shared/errors';
import * as E from '../../shared/events';
import { checkEventForm, isMultiDay, OPEN_END_MS } from '../../shared/events/eventForm';
import { addInterest, interestOpen, MAX_INTERESTED, removeInterest, setAnnounced, signUpInterested } from '../../shared/events/interest';
import * as Q from '../../shared/events/playQueue';
import { type Participant, type PlayEvent, RULES_VERSION, type User } from '../../shared/types';
import { aLocation, anEvent, aUser } from '../helpers/docs';

const HOUR = 3_600_000;
const T = Date.UTC(2026, 11, 7, 17);
const key = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Fail) return e.key;
    throw e;
  }
};
const loc = aLocation('l', { tables: [{ id: 't1', name: 'Egy', qrToken: 'q', active: true }, { id: 't2', name: 'Kettő', qrToken: 'q2', active: false }] });
const user = (id: string, extra: Partial<User> = {}) => aUser(id, { rulesVersion: RULES_VERSION, ...extra });
const p = (id: string, extra: Partial<Participant> = {}): Participant => ({ userId: id, name: id.toUpperCase(), status: 'registered', at: T, ...extra });
const ev = (extra: Partial<PlayEvent> = {}) => anEvent('e', 'l', T + 10 * HOUR, { endsAt: T + 14 * HOUR, registrationEndsAt: T + 10 * HOUR, ...extra });
const add = (e: PlayEvent, who: string, extra = {}) =>
  E.addTournament(e, E.parseTournamentInput({ mode: 'round_robin', formation: 'single', playerIds: [...who], tableIds: ['t1'], settings: { goalsToWin: 5 }, options: { seeding: 'order' }, ...extra }, e, loc), T, () => 0);

describe('interest in a draft', () => {
  const draft = (extra = {}) => ev({ status: 'draft', announced: true, ...extra });
  it('shown ahead: only a draft, only an open one; and taken back', () => {
    const e = ev({ status: 'draft' });
    setAnnounced(e, true, T);
    expect(interestOpen(e, T)).toBe(true);
    expect(interestOpen(e, e.endsAt)).toBe(false);
    setAnnounced(e, false, T + 1);
    expect(e).not.toHaveProperty('announced');
    expect(e.updatedAt).toBe(T + 1);
    expect(key(() => setAnnounced(ev(), true, T))).toBe('err_event_closed');
    expect(key(() => setAnnounced(ev({ status: 'draft', access: 'invite' }), true, T))).toBe('err_event_invalid');
  });

  it('who may say so, once; and may change their mind', () => {
    const e = draft();
    expect([addInterest(e, user('a'), T), addInterest(e, user('a'), T)]).toEqual([true, false]);
    expect(key(() => addInterest(e, user('b', { status: 'banned' }), T))).toBe('err_banned');
    expect(key(() => addInterest(e, user('b', { verified: false }), T))).toBe('err_not_verified');
    expect(key(() => addInterest(draft({ announced: undefined }), user('b'), T))).toBe('err_event_closed');
    expect(key(() => addInterest(draft({ interested: Array.from({ length: MAX_INTERESTED }, (_, i) => ({ userId: `x${i}`, name: 'x', at: T })) }), user('b'), T))).toBe('err_interest_full');
    addInterest(e, user('b'), T);
    expect([removeInterest(e, 'a'), removeInterest(e, 'a'), removeInterest(e, 'b')]).toEqual([true, false, true]);
    expect(e).not.toHaveProperty('interested');
    expect(removeInterest(e, 'a')).toBe(false);
    expect(key(() => removeInterest(ev(), 'a'))).toBe('err_event_closed');
  });

  it('published: in the order they said so; the rest sign up themselves', () => {
    const e = draft({ capacity: 2, interested: ['late', 'barred', 'gone', 'old', 'b', 'a'].map((id, i) => ({ userId: id, name: id, at: T - i })) });
    const users = new Map([user('late'), user('barred'), user('old', { rulesVersion: 0 }), user('a'), user('b')].map((u) => [u.id, u]));
    E.setStatus(e, 'published', T);
    const { joined, skipped } = signUpInterested(e, users, T, (id) => id === 'barred');
    expect(joined.map((x) => [x.userId, x.status])).toEqual([['a', 'registered'], ['b', 'registered'], ['late', 'waitlist']]);
    expect(skipped).toEqual(['old', 'barred']);
    expect([e.interested, e.announced]).toEqual([undefined, undefined]);
    expect(signUpInterested(e, users, T, () => false)).toEqual({ joined: [], skipped: [] });
  });
});

describe('the form of an event', () => {
  const good = { type: 'tournament', name: 'Kupa', startsAt: T + HOUR, endsAt: T + 3 * HOUR, tableIds: ['t1'], teamForm: 'single', access: 'open' };
  it('what the server refuses', () => {
    expect(E.parseEventInput(good, loc)).toMatchObject({ registrationEndsAt: T + HOUR, setupMin: 30, capacity: null, access: 'open' });
    for (const bad of [null, { ...good, type: 'x' }, { ...good, setupMin: 181 }, { ...good, setupMin: -1 }, { ...good, setupMin: 'x' }, { ...good, mode: 'x' }, { ...good, teamForm: 'x' }, { ...good, access: 'x' }, { ...good, tableIds: ['t2'] }, { ...good, tableIds: 't1' }])
      expect(key(() => E.parseEventInput(bad, loc))).toBe('err_event_invalid');
    expect(E.parseEventInput({ ...good, mode: 'swiss' }, { ...loc, public: false })).toMatchObject({ mode: 'swiss', access: 'invite' });
  });

  it('a new one may not be over already; more than a day only in public', () => {
    const f = { name: 'Kupa', startsAt: T - 2 * HOUR, endsAt: T - HOUR, registrationEndsAt: null, capacity: null };
    expect(checkEventForm(f, true, T)).toEqual({ endsAt: 'err_event_past' });
    expect(checkEventForm(f, true)).toEqual({});
    expect(checkEventForm({ ...f, endsAt: T + 30 * HOUR }, false, T)).toEqual({ endsAt: 'err_event_long' });
    expect([isMultiDay(T, T + 24 * HOUR), isMultiDay(T, T + 25 * HOUR)]).toEqual([false, true]);
    // No end given: over OPEN_END_MS after the start; the start is what is wrong then.
    expect(checkEventForm({ ...f, endsAt: null }, true, T)).toEqual({});
    expect(checkEventForm({ ...f, endsAt: null, startsAt: T - OPEN_END_MS }, true, T)).toEqual({ startsAt: 'err_event_past' });
  });

  it('changed: the pairs go when it is for single players; not after its end', () => {
    const e = ev({ teamForm: 'doubles', participants: [p('a', { partnerId: 'b' }), p('b', { partnerId: 'a' })] });
    E.updateEvent(e, E.parseEventInput({ ...good, teamForm: 'doubles' }, loc), T);
    expect(e.participants[0].partnerId).toBe('b');
    E.updateEvent(e, E.parseEventInput(good, loc), T);
    expect(e.participants.map((x) => x.partnerId)).toEqual([undefined, undefined]);
    for (const status of ['finished', 'cancelled'] as const) expect(key(() => E.updateEvent(ev({ status }), E.parseEventInput(good, loc), T))).toBe('err_event_closed');
  });
});

describe('people', () => {
  it('inviting, taking off, walking in: not at a closed event, not the banned', () => {
    const banned = user('x', { status: 'banned' });
    expect(key(() => E.removeParticipant(ev({ status: 'finished', participants: [p('a')] }), 'a', T))).toBe('err_event_closed');
    expect(key(() => E.invite(ev(), banned, 'o', T))).toBe('err_banned');
    expect(key(() => E.invite(ev({ status: 'draft' }), user('a'), 'o', T))).toBe('err_event_closed');
    expect(key(() => E.addWalkIn(ev({ status: 'draft' }), user('a'), T))).toBe('err_event_closed');
    expect(key(() => E.addWalkIn(ev(), banned, T))).toBe('err_banned');
    expect(key(() => E.removeParticipant(ev(), 'nobody', T))).toBe('err_not_found');
  });

  it('who left can still be taken off, so that they do not come back; the invitation stays with a walk-in', () => {
    const e = ev({ participants: [p('a')] });
    E.leave(e, 'a', T);
    E.removeParticipant(e, 'a', T + 1);
    expect(e.participants[0]).toMatchObject({ status: 'removed', leftFrom: 'registered', leftAt: T + 1 });
    expect(key(() => E.register(e, user('a'), T))).toBe('err_forbidden');
    expect(key(() => E.removeParticipant(e, 'a', T))).toBe('err_not_found');
    E.invite(e, user('b'), 'o', T);
    expect(E.addWalkIn(e, user('b'), T + 5)).toMatchObject({ status: 'registered', invitedAt: T, invitedBy: 'o', checkedInAt: T + 5 });
    expect(E.eventView(e, loc, 'o', true, T).gone).toEqual([{ userId: 'a', name: 'A', status: 'removed', from: 'registered', at: T + 1 }]);
  });
});

describe('the tournaments of an event', () => {
  const four = () => ev({ participants: [...'abcd'].map((x) => p(x)) });
  it('what the wizard may not send', () => {
    const e = four();
    const good = { mode: 'round_robin', formation: 'single', playerIds: ['a', 'b'], tableIds: ['t1'] };
    for (const bad of [null, { ...good, mode: 'x' }, { ...good, formation: 'x' }, { ...good, playerIds: ['a', 'z'] }, { ...good, tableIds: ['t2'] }, { ...good, pairs: 'x' }, { ...good, pairs: [['a']] }, { ...good, pairs: [['a', 'z']] }])
      expect(key(() => E.parseTournamentInput(bad, e, loc)), JSON.stringify(bad)).toBe('err_bad_request');
    expect(E.parseTournamentInput({ ...good, settings: { scoring: 'quick', goalsToWin: 99 }, options: { lives: 0 } }, e, loc)).toMatchObject({ name: 'e', settings: { scoring: 'quick' } });
    expect(key(() => add(ev({ status: 'draft', participants: [p('a'), p('b')] }), 'ab'))).toBe('err_event_closed');
    // Somebody in two pairs is no pairing.
    expect(key(() => add(e, 'abcd', { formation: 'fixed_pairs', pairs: [['a', 'b'], ['a', 'c'], ['c', 'd']] }))).toBe('err_all_paired');
  });

  it('no places while it is played, nor in groups; removed with what was entered', () => {
    const e = four();
    const t = add(e, 'abcd', { options: { seeding: 'order', groups: 2 } });
    expect(E.podiumOf(t)).toEqual([]);
    expect(E.podiumOf(finishTournament(t))).toEqual([]);
    E.reportResult(e, t.id, t.matches[0].id, { id: 'o', name: 'O' }, [{ a: 5, b: 1 }], true, T);
    const other = add(e, 'ab');
    E.reportResult(e, other.id, other.matches[0].id, { id: 'o', name: 'O' }, [{ a: 5, b: 1 }], true, T);
    E.removeTournament(e, t.id);
    expect(e.matchReports!.map((r) => r.tournamentId)).toEqual([other.id]);
    expect(key(() => E.removeTournament(e, t.id))).toBe('err_no_tournament');
  });

  it('whose match it is', () => {
    const e = four();
    const t = add(e, 'abc');
    const of = (x: string) => t.matches.find((m) => E.sideOf(t, m.id, x) === null)!;
    expect(E.sideOf(t, 'x', 'a')).toBeNull();
    expect(key(() => E.reportResult(e, t.id, of('a').id, { id: 'a', name: 'A' }, [{ a: 5, b: 1 }], false, T))).toBe('err_not_your_match');
    expect(key(() => E.reportResult(e, t.id, 'x', { id: 'a', name: 'A' }, [{ a: 5, b: 1 }], true, T))).toBe('err_no_match');
    // In two tournaments at once: the one called to a table goes first.
    const two = add(e, 'ad');
    E.changeTournament(e, t.id, (x) => ({ ...x, matches: x.matches.map((m) => ({ ...m, tableId: null })) }), T);
    expect(E.myMatch(e, loc, 'a')).toMatchObject({ tournamentId: two.id, tableName: 'Egy', opponent: 'D' });
    E.changeTournament(e, two.id, (x) => ({ ...x, matches: x.matches.map((m) => ({ ...m, tableId: null })) }), T);
    e.queue = [two.matches[0].id, ...t.matches.map((m) => m.id)];
    expect(E.myMatch(e, loc, 'a')).toMatchObject({ tournamentId: two.id, tableName: null });
    expect(E.tournamentsNow({ ...e, status: 'published' }, loc, 'd', T)).toMatchObject([{ tournamentId: two.id, match: { opponent: 'A' } }]);
    E.changeTournament(e, two.id, (x) => recordResult(x, x.matches[0].id, [{ a: 5, b: 0 }]), T);
    expect(E.tournamentsNow(e, loc, 'd', T)[0]).not.toHaveProperty('match');
  });

  it('one entry is enough from now on: what waits counts, what is disputed or over does not', () => {
    const e = four();
    const t = add(e, 'abcd');
    const over = add(e, 'ab');
    const enter = (mid: string, who: string, a: number, b: number) => E.reportResult(e, t.id, mid, { id: who, name: who }, [{ a, b }], false, T);
    const side = (m: (typeof t.matches)[number], i: 0 | 1) => t.participants.find((x) => x.id === m.sides[i].participantIds[0])!.playerIds[0];
    const [one, two] = t.matches;
    enter(one.id, side(one, 0), 5, 1);
    enter(two.id, side(two, 0), 5, 1);
    expect(enter(two.id, side(two, 1), 1, 5)).toBe('disputed');
    E.changeTournament(e, over.id, (x) => finishTournament(x), T);
    expect(E.setResultConfirm(e, 'both', T)).toBe(0);
    expect(E.setResultConfirm(e, 'single', T)).toBe(1);
    const now = E.tournamentOf(e, t.id).matches;
    expect([now.find((m) => m.id === one.id)!.status, now.find((m) => m.id === two.id)!.status]).toEqual(['done', 'pending']);
    expect(E.setResultConfirm(e, 'both', T)).toBe(0);
    expect(E.setResultConfirm(ev({ status: 'cancelled' }), 'single', T)).toBe(0);
  });

  it('the common queue: what is gone cannot be moved; a called match is an ordinary one again', () => {
    const e = four();
    add(e, 'abcd');
    Q.schedule(e, T);
    const done = e.tournaments![0].matches.find((m) => m.tableId)!;
    expect(key(() => Q.callMatch(e, done.id, T))).toBe('err_queue_gone'); // it is on a table already
    expect(key(() => Q.postponeMatch(e, 'x', T))).toBe('err_queue_gone');
    expect(key(() => Q.postponeMatch({ ...e, queue: [] }, e.queue![0], T))).toBe('err_queue_gone');
    const next = e.queue!.at(-1)!;
    Q.callMatch(e, next, T);
    expect(e.skips![next].called).toBe(true);
    const before = Q.tablesNow(e);
    E.changeTournament(e, e.tournaments![0].id, (x) => recordResult(x, done.id, [{ a: 5, b: 0 }]), T);
    Q.schedule(e, T, before);
    expect(e.tournaments![0].matches.find((m) => m.id === next)!.tableId).toBe('t1');
    expect(e.skips![next].called).toBeUndefined();
  });
});
