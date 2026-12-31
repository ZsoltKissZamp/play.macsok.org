// A small world for the tests that go through every endpoint (endpoints.ts): two locations with
// their people, bookings, games, events and pictures, written straight into a memory storage.
// `me` is who asks: the player's own things (booking, plan, games, sign-ups) are theirs.
import { type AppConfig, createApp } from '../../server/app';
import { Signer } from '../../server/auth';
import type { Mail } from '../../server/mail';
import { memoryStorage } from '../../server/storage';
import * as E from '../../shared/events';
import { TERMS_VERSION } from '../../shared/account/legal';
import { type Booking, type Participant, type PlayEvent, RULES_VERSION, type User } from '../../shared/types';
import { aGame, aLocation, anEvent, aUser } from '../helpers/docs';
import { makeJpeg } from '../helpers/jpeg';
import { askCron, CRON_KEY } from './setup';

export const ROLES = ['guest', 'player', 'banned', 'bar', 'otherBar', 'manager', 'otherManager', 'admin'] as const;
export type Who = (typeof ROLES)[number];

const SECRET = 'test-secret-test-secret';
export const signer = new Signer(SECRET);
/** A Monday, seven in the evening in Bucharest. */
export const T = Date.UTC(2026, 11, 7, 17, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;
/** The password of everybody ("jelszo123"): hashed once. */
export const PASSWORD = 'jelszo123';
export const PASSWORD_HASH = 'scrypt$c2FsdHNhbHRzYWx0c2FsdA$QqVTXezgVrQBAoPvP7h-5IDh3gK6-jdBIZP1ZyXnGoY';

/** Everybody's name; not their id, so a test can look for where one is left. */
export const nameOf = (id: string) => `${id} Teszt`;

export async function world(who: Who, extra: Partial<AppConfig> = {}) {
  const me = who === 'guest' ? 'player' : who;
  const storage = memoryStorage();
  const user = (id: string, extra: Partial<User> = {}) =>
    storage.createUser(
      aUser(id, { name: nameOf(id), rulesVersion: RULES_VERSION, termsVersion: TERMS_VERSION, passwordHash: PASSWORD_HASH, createdAt: T - 100 * 24 * HOUR, rankingAt: 1, ...extra }),
    );
  await user('player');
  await user('banned', { status: 'banned' });
  await user('bar', { role: 'bar', barOf: ['l1'] });
  await user('otherBar', { role: 'bar', barOf: ['l2'] });
  await user('manager', { managerOf: ['l1', 'own'] });
  await user('otherManager', { managerOf: ['l2'] });
  await user('admin', { role: 'admin' });
  // The others: who the things are done to.
  await user('mate', { avatarId: 'img-mate' });
  await user('rival');
  await user('barTwo', { role: 'bar', barOf: ['l1'] });
  await user('managerTwo', { managerOf: ['l1'] });

  const booking = (id: string, tableId: string, userId: string, extra: Partial<Booking> = {}): Booking => ({
    id, tableId, userId, userName: nameOf(userId), status: 'active', startsAt: T - 25 * MIN, endsAt: T + 5 * MIN, minutes: 30, conditionOk: true, ball: 'out', ballOutAt: T - 25 * MIN, ...extra,
  });
  const asked = (id: string, tableId: string, userId: string, extra: Partial<Booking> = {}) =>
    booking(id, tableId, userId, { status: 'pending', startsAt: T - MIN, endsAt: T + 9 * MIN, requestedAt: T - MIN, confirmToken: `token-${id}`, confirmCode: '1234', ball: 'none', ballOutAt: undefined, ...extra });
  const inGame = (...ids: string[]) => ({ format: 'singles' as const, players: ids.map((id) => ({ key: `u:${id}`, userId: id, name: nameOf(id), at: T })) });
  const table = (id: string, extra = {}) => ({ id, name: id.toUpperCase(), qrToken: `qr-${id}`, active: true, ...extra });

  await storage.createLocation(
    aLocation('l1', {
      slug: 'klub',
      features: { ranking: true, usage: true },
      photos: ['img-place'],
      tables: [
        table('free'),
        table('mine', { photos: ['img-table'] }), // my running booking
        table('asked'), // my request
        table('theirs'), // a mate's running game
        table('wait'), // a mate's request
        table('locked', { lock: { reason: 'dirty', at: T - HOUR, by: 'bar' } }),
      ],
      bookings: [
        booking('b-mine', 'mine', me, { game: inGame(me, 'mate') }),
        asked('b-asked', 'asked', me),
        booking('b-theirs', 'theirs', 'rival', { game: inGame('rival') }),
        asked('b-wait', 'wait', 'mate'),
      ],
      queue: [{ id: 'q1', tableId: 'theirs', userId: me, userName: nameOf(me), joinedAt: T - MIN, refreshedAt: T - MIN }],
      intents: [
        { id: 'i-mine', userId: me, userName: nameOf(me), at: T + HOUR, minutes: 60, createdAt: T },
        { id: 'i-mate', userId: 'mate', userName: nameOf('mate'), at: T + HOUR, minutes: 60, createdAt: T },
      ],
      visitors: { mate: T - HOUR, [me]: T - HOUR },
    }),
  );
  await storage.createLocation(aLocation('l2', { name: 'Másik' }));
  await storage.createLocation(aLocation('gone', { deletedAt: T - HOUR, deletedBy: 'admin' }));
  await storage.createLocation(aLocation('own', { address: 'Fő tér 5.', public: false, createdBy: 'manager', official: { state: 'none' } }));
  await storage.createLocation(aLocation('asking', { public: false, createdBy: 'rival', official: { state: 'pending', requestedAt: T - HOUR, requestedBy: 'rival' } }));

  for (const [id, kind, ownerId] of [
    ['img-mate', 'avatar', 'mate'],
    ['img-place', 'location', 'l1'],
    ['img-table', 'table', 'l1'],
    ['img-feedback', 'feedback', 'mate'],
  ] as const)
    await storage.putImage({ id, kind, ownerId, data: makeJpeg(), createdAt: T });

  // Games: one waits for me, one of mine waits for a mate.
  await storage.createGame(aGame('g-tome', ['mate'], T - HOUR, { tableId: 'mine', sides: [[{ key: 'u:mate', userId: 'mate', name: nameOf('mate') }], [{ key: `u:${me}`, userId: me, name: nameOf(me) }]], userIds: ['mate', me], reportedBy: 'mate', status: 'pending', winLoss: true }));
  await storage.createGame(aGame('g-mine', [me], T - HOUR, { tableId: 'mine', sides: [[{ key: `u:${me}`, userId: me, name: nameOf(me) }], [{ key: 'u:mate', userId: 'mate', name: nameOf('mate') }]], userIds: [me, 'mate'], reportedBy: me, status: 'pending', winLoss: true }));

  const p = (id: string): Participant => ({ userId: id, name: nameOf(id), status: 'registered', at: T });
  const put = (ev: PlayEvent) => storage.createPlayEvent(ev);
  await put(anEvent('ahead', 'l1', T + 24 * HOUR, { endsAt: T + 28 * HOUR, teamForm: 'doubles', participants: [p('mate')] }));
  await put(anEvent('joined', 'l1', T + 24 * HOUR, { endsAt: T + 28 * HOUR, teamForm: 'doubles', participants: [p(me), p('mate')] }));
  await put(anEvent('draft', 'l1', T + 24 * HOUR, { endsAt: T + 28 * HOUR, status: 'draft' }));
  await put(anEvent('announced', 'l1', T + 24 * HOUR, { endsAt: T + 28 * HOUR, status: 'draft', announced: true, interested: [{ userId: me, name: nameOf(me), at: T }] }));
  await put(anEvent('private', 'l1', T + 24 * HOUR, { endsAt: T + 28 * HOUR, access: 'invite', inviteToken: 'secret-link' }));
  await put(anEvent('deleted', 'l1', T + 24 * HOUR, { endsAt: T + 28 * HOUR, status: 'cancelled', deletedAt: T - HOUR }));
  await put(anEvent('deletedLocally', 'l1', T + 24 * HOUR, { endsAt: T + 28 * HOUR, status: 'cancelled', deletedAt: T - HOUR, deletedLocally: true }));
  // Being played: two tables, four players, the first matches called. Nobody is drawn: the order is as given.
  const today = anEvent('today', 'l1', T - HOUR, { endsAt: T + 4 * HOUR, tableIds: ['free', 'locked'], participants: [p(me), p('mate'), p('rival'), p('barTwo')] });
  const cup = E.addTournament(
    today,
    E.parseTournamentInput(
      { mode: 'round_robin', formation: 'single', playerIds: [me, 'mate', 'rival', 'barTwo'], tableIds: ['free'], settings: { goalsToWin: 5 }, options: { seeding: 'order' } },
      today,
      (await storage.getLocation('l1'))!,
    ),
    T,
    () => 0,
  );
  await put(today);

  await storage.createFeedback({ id: 'f1', userId: 'mate', kind: 'bug', text: 'hiba', imageIds: ['img-feedback'], createdAt: T });
  await storage.putTableType({ id: 'type-asked', brand: 'Kis', model: 'Kézműves', status: 'pending', createdAt: T, requestedBy: 'rival', locationId: 'l2' });
  await storage.putTableType({ id: 'type-own', brand: 'Nagy', model: 'Mester', status: 'approved', createdAt: T });
  await storage.putSport({ id: 'x_sakk', name: 'Sakk', icon: '♟️', createdAt: T, createdBy: 'admin' });

  const failing = { mail: false, push: false };
  const mails: Mail[] = [];
  let clock = T;
  const app = createApp({
    storage,
    secret: SECRET,
    mailer: async (m) => {
      if (failing.mail) throw new Error('the mail server is away');
      mails.push(m);
    },
    push: async () => {
      if (failing.push) throw new Error('the push service is away');
      return 201;
    },
    publicUrl: 'https://play.test',
    adminEmails: ['boss@x.hu'],
    secureCookies: false,
    cronSecret: CRON_KEY,
    google: { clientId: 'client', clientSecret: 'secret' },
    now: () => clock,
    ...extra,
  });

  /** A request by someone; `raw`: the body as it is, not made JSON. */
  async function as(id: string, method: string, path: string, body?: unknown, raw?: string) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (id !== 'guest') headers.cookie = `play_s=${signer.session(id, 1, clock + 60_000)}`;
    const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    const res = await app.request(path, { method, headers, body: method === 'GET' ? undefined : payload });
    const text = await res.text();
    return { status: res.status, text, error: /^\{"error":"(\w+)"/.exec(text)?.[1] };
  }

  const open = cup.matches.filter((m) => m.tableId && m.status === 'pending');
  const myId = cup.participants.find((x) => x.playerIds.includes(me))!.id;
  return { me, storage, app, as, cron: () => askCron(app), failing, mails, tick: (ms: number) => (clock += ms), cupId: cup.id, matchId: open[0].id, mine: cup.matches.find((m) => m.sides.some((s) => s.participantIds.includes(myId)))!.id };
}

export type World = Awaited<ReturnType<typeof world>>;
