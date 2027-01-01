// Every endpoint of the API: who may use it, and a request that works for them (in world.ts).
// access.test.ts asks each of them as everybody, badInput.test.ts with broken bodies. A new
// endpoint has to be added here: a test compares this list with the app's routes.
import { PASSWORD, signer, T, type Who, type World } from './world';
import { RULES_VERSION } from '../../shared/types';
import { TERMS_VERSION } from '../../shared/account/legal';
import { makeJpeg, toBase64 } from '../helpers/jpeg';
import { pushService } from '../helpers/push';

type Statuses = Record<Who, number>;
const by = (guest: number, player: number, banned: number, bar: number, otherBar: number, manager: number, otherManager: number, admin: number): Statuses => ({
  guest, player, banned, bar, otherBar, manager, otherManager, admin,
});

/** Who gets what. Bar: the bar users of this location, its local admins, the admins. */
const ANYONE = by(200, 200, 200, 200, 200, 200, 200, 200);
const USER = by(401, 200, 200, 200, 200, 200, 200, 200);
const ACTIVE = by(401, 200, 403, 200, 200, 200, 200, 200);
const BAR = by(401, 403, 403, 200, 403, 200, 403, 200);
const LOCAL_ADMIN = by(401, 403, 403, 403, 403, 200, 403, 200);
const ADMIN = by(401, 403, 403, 403, 403, 403, 403, 200);
/** The organizers of an event everybody sees: a visitor is refused like a player is. */
const ORGANIZER = { ...BAR, guest: 403 };
const all = (n: number) => by(n, n, n, n, n, n, n, n);

export interface Endpoint {
  who: Statuses;
  path?: string | ((w: World) => string);
  body?: unknown | ((w: World) => unknown);
  /** Something to change in the world first. */
  first?: (w: World) => Promise<unknown>;
}

const jpeg = toBase64(makeJpeg());
const HOUR = 3600_000;
/** I have no booking, request or queue place. */
const idle = (w: World) =>
  w.storage.updateLocation('l1', (d) => {
    d.bookings = d.bookings.filter((b) => b.userId !== w.me);
    d.queue = [];
  });
/** The game I joined at someone's table. */
const inTheirGame = (w: World) =>
  w.storage.updateLocation('l1', (d) => void d.bookings.find((b) => b.id === 'b-theirs')!.game!.players.push({ key: `u:${w.me}`, userId: w.me, name: w.me, at: T }));
const onBreak = (id: (w: World) => string) => (w: World) =>
  w.storage.updatePlayEvent('today', (ev) => void (ev.breaks = [{ userId: id(w), at: T, until: T + 600_000, tournamentIds: [w.cupId] }]));
const checkinTime = (w: World) => w.storage.updatePlayEvent('joined', (ev) => void (ev.startsAt = T + HOUR / 2));
const anEventForm = { type: 'tournament', name: 'Kupa', startsAt: T + 48 * HOUR, endsAt: T + 50 * HOUR, tableIds: ['free'], teamForm: 'single', access: 'open' };
const aTournament = { mode: 'round_robin', formation: 'single', playerIds: ['mate', 'rival'], tableIds: ['free'], settings: { goalsToWin: 5 } };
const result = (w: World) => ({ matchId: w.mine, sets: [{ a: 5, b: 2 }] });
const cup = (w: World) => `/api/events/today/tournaments/${w.cupId}`;
const openingHours = {
  hours: { days: Array.from({ length: 7 }, () => ({ open: 600, close: 1380 })), tz: 'Europe/Bucharest', auto: true },
  exceptions: [{ from: '2026-12-24', to: '2026-12-26', hours: { open: 720, close: 1080 }, note: 'karácsony' }],
};
const device = pushService().browser('mine');

export const ENDPOINTS: Record<string, Endpoint> = {
  // ---------------------------------------------------------------- the account
  'GET /api/health': { who: ANYONE },
  'POST /api/auth/register': { who: ANYONE, body: { name: 'Új Ember', email: 'uj@x.hu', password: PASSWORD, acceptTerms: true, ageOk: true, lang: 'hu', source: 't:qr-free' } },
  'POST /api/auth/login': { who: ANYONE, body: { email: 'mate@x.hu', password: PASSWORD } },
  'GET /api/auth/google/start': { who: all(302), path: '/api/auth/google/start?next=/l/klub&lang=hu&src=d' },
  'POST /api/auth/google/callback': { who: all(303), body: {} },
  'GET /api/auth/google/callback': { who: all(302) },
  'POST /api/auth/logout': { who: ANYONE, body: {} },
  'POST /api/auth/verify': { who: ANYONE, body: () => ({ token: signer.emailToken('verify', 'mate', HOUR, '', T) }) },
  'POST /api/auth/resend': { who: USER, body: {} },
  'POST /api/auth/forgot': { who: ANYONE, body: { email: 'mate@x.hu' } },
  'POST /api/auth/reset': {
    who: ANYONE,
    body: async (w: World) => ({ token: signer.emailToken('reset', 'mate', HOUR, (await w.storage.getUser('mate'))!.passwordHash, T), password: 'masikjelszo' }),
  },
  'GET /api/me': { who: ANYONE },
  'PATCH /api/me': { who: USER, body: { lang: 'en', theme: 'dark', ranking: true, rankingShown: false } },
  'GET /api/me/stats': { who: USER },
  'POST /api/terms/accept': { who: USER, body: { version: TERMS_VERSION, ageOk: true } },
  'GET /api/me/export': { who: USER },
  // Banned: the club may need who it was; they write to the club.
  'DELETE /api/me': { who: ACTIVE, body: { password: PASSWORD }, first: idle },
  'POST /api/rules/accept': { who: USER, body: { version: RULES_VERSION } },
  // A banned user may write too (to object, say).
  'POST /api/feedback': { who: USER, body: { kind: 'bug', text: 'Nem működik a gomb', images: [jpeg], page: '/', device: 'teszt' } },
  'GET /api/admin/feedback': { who: ADMIN },
  'PATCH /api/admin/feedback/:id': { who: ADMIN, path: '/api/admin/feedback/f1', body: { done: true } },
  'DELETE /api/admin/feedback/:id': { who: ADMIN, path: '/api/admin/feedback/f1', body: {} },
  'POST /api/problems': { who: ANYONE, body: { text: 'TypeError: x is undefined', stack: 'at a (index-a1.js:1:2)', page: '#/rules' } },
  'GET /api/push/key': { who: ANYONE },
  'POST /api/me/push': { who: ACTIVE, body: device },
  'DELETE /api/me/push': { who: USER, body: { endpoint: device.endpoint } },
  'POST /api/me/avatar': { who: ACTIVE, body: { data: jpeg } },
  'DELETE /api/me/avatar': { who: USER, body: {} },

  // ---------------------------------------------------------------- locations and tables
  'GET /api/locations': { who: ANYONE },
  'GET /api/where/:key': { who: ANYONE, path: '/api/where/klub' },
  'GET /api/locations/:id': { who: ANYONE, path: '/api/locations/l1' },
  'GET /api/ranking': { who: USER, path: '/api/ranking?period=all' },
  'GET /api/locations/:id/ranking': { who: USER, path: '/api/locations/l1/ranking?period=all' },
  'POST /api/locations/:id/intents': { who: ACTIVE, path: '/api/locations/l1/intents', body: { at: T + HOUR, minutes: 60 } },
  'DELETE /api/locations/:id/intents/:intentId': { who: USER, path: '/api/locations/l1/intents/i-mine', body: {} },
  'POST /api/locations/:id/intents/:intentId/join': { who: ACTIVE, path: '/api/locations/l1/intents/i-mate/join', body: {} },
  'DELETE /api/locations/:id/intents/:intentId/join': { who: USER, path: '/api/locations/l1/intents/i-mate/join', body: {} },
  'GET /api/t/:qr': { who: ANYONE, path: '/api/t/qr-free' },
  'POST /api/t/:qr/book': { who: ACTIVE, path: '/api/t/qr-free/book', body: { minutes: 30, conditionOk: false, note: 'kopott', game: 'singles', data: jpeg }, first: idle },
  'DELETE /api/t/:qr/book': { who: USER, path: '/api/t/qr-asked/book', body: {} },
  'POST /api/t/:qr/extend': { who: USER, path: '/api/t/qr-mine/extend', body: { minutes: 30 } },
  'POST /api/t/:qr/end': { who: USER, path: '/api/t/qr-mine/end', body: {} },
  'POST /api/t/:qr/queue': { who: ACTIVE, path: '/api/t/qr-theirs/queue', body: {}, first: idle },
  'DELETE /api/t/:qr/queue': { who: USER, path: '/api/t/qr-theirs/queue', body: {} },
  'POST /api/t/:qr/report': { who: ACTIVE, path: '/api/t/qr-free/report', body: { note: 'eltört egy rúd', data: jpeg } },
  'GET /api/t/:qr/game': { who: ACTIVE, path: '/api/t/qr-mine/game' },
  'PATCH /api/t/:qr/game': { who: ACTIVE, path: '/api/t/qr-mine/game', body: { format: 'doubles' } },
  'POST /api/t/:qr/game/join': { who: ACTIVE, path: '/api/t/qr-theirs/game/join', body: {} },
  'DELETE /api/t/:qr/game/join': { who: ACTIVE, path: '/api/t/qr-theirs/game/join', body: {}, first: inTheirGame },
  'POST /api/t/:qr/game/cup': { who: ACTIVE, path: '/api/t/qr-mine/game/cup', body: {} },
  'POST /api/t/:qr/game/locals': { who: ACTIVE, path: '/api/t/qr-mine/game/locals', body: { name: 'Béla' } },
  'DELETE /api/t/:qr/game/players/:key': { who: ACTIVE, path: '/api/t/qr-mine/game/players/u:mate', body: {} },
  'POST /api/t/:qr/game/toss': { who: ACTIVE, path: '/api/t/qr-mine/game/toss', body: (w: World) => ({ sides: [[`u:${w.me}`], ['u:mate']] }) },
  'POST /api/t/:qr/game/results': { who: ACTIVE, path: '/api/t/qr-mine/game/results', body: (w: World) => ({ sides: [[`u:${w.me}`], ['u:mate']], score: [10, 7] }) },
  'POST /api/games/:id/confirm': { who: ACTIVE, path: '/api/games/g-tome/confirm', body: { ok: true } },
  'DELETE /api/games/:id': { who: ACTIVE, path: '/api/games/g-mine', body: {} },
  'GET /api/me/games': { who: USER },

  // ---------------------------------------------------------------- the bar
  'GET /api/bar/:id': { who: BAR, path: '/api/bar/l1' },
  'POST /api/bar/:id/open': { who: BAR, path: '/api/bar/l1/open', body: { open: false } },
  'POST /api/bar/:id/bookings/:bid/ball': { who: BAR, path: '/api/bar/l1/bookings/b-theirs/ball', body: { ball: 'back' } },
  'POST /api/bar/:id/bookings/:bid/end': { who: BAR, path: '/api/bar/l1/bookings/b-theirs/end', body: {} },
  'POST /api/bar/:id/tables/:tid/lock': { who: BAR, path: '/api/bar/l1/tables/theirs/lock', body: { reason: 'repair', note: 'rúd', minutes: 30 } },
  'POST /api/bar/:id/tables/:tid/unlock': { who: BAR, path: '/api/bar/l1/tables/locked/unlock', body: {} },
  'GET /api/bar/:id/confirm/:token': { who: BAR, path: '/api/bar/l1/confirm/token-b-wait' },
  'POST /api/bar/:id/confirm/:token': { who: BAR, path: '/api/bar/l1/confirm/token-b-wait', body: { approve: true } },
  'POST /api/bar/:id/bookings/:bid/approve': { who: BAR, path: '/api/bar/l1/bookings/b-wait/approve', body: { code: '1234' } },
  'POST /api/bar/:id/bookings/:bid/reject': { who: BAR, path: '/api/bar/l1/bookings/b-wait/reject', body: { reason: 'other', note: 'zárunk' } },
  'GET /api/confirm/:token': { who: BAR, path: '/api/confirm/token-b-wait' },

  // ---------------------------------------------------------------- pictures
  // Nobody learns that there is such a picture: a profile picture is for those logged in.
  'GET /api/img/:id': { who: { ...ANYONE, guest: 404, banned: 404 }, path: '/api/img/img-mate' },
  'GET /api/locations/:id/photos': { who: BAR, path: '/api/locations/l1/photos' },
  'POST /api/locations/:id/photos': { who: BAR, path: '/api/locations/l1/photos', body: { data: jpeg, small: jpeg, tableId: 'free' } },
  'POST /api/locations/:id/photos/:img/small': { who: BAR, path: '/api/locations/l1/photos/img-place/small', body: { data: jpeg } },
  'PATCH /api/locations/:id/photos': { who: BAR, path: '/api/locations/l1/photos', body: { photosPublic: true, cover: 'img-place' } },
  'DELETE /api/locations/:id/photos/:img': { who: BAR, path: '/api/locations/l1/photos/img-table', body: {} },

  // ---------------------------------------------------------------- setting up locations
  'GET /api/admin/locations/:id/users': { who: LOCAL_ADMIN, path: '/api/admin/locations/l1/users' },
  'GET /api/admin/locations/:id/usage': { who: LOCAL_ADMIN, path: '/api/admin/locations/l1/usage?days=30' },
  'POST /api/admin/locations/:id/users/:uid/ban': { who: LOCAL_ADMIN, path: '/api/admin/locations/l1/users/mate/ban', body: { banned: true, note: 'verekedett' } },
  'GET /api/admin/locations': { who: ADMIN },
  // A local admin deletes their own location only, while it is not official.
  'POST /api/admin/locations/:id/delete': { who: LOCAL_ADMIN, path: '/api/admin/locations/own/delete', body: {} },
  'POST /api/admin/locations/:id/restore': { who: ADMIN, path: '/api/admin/locations/gone/restore', body: {} },
  'POST /api/admin/locations': { who: ADMIN, body: { name: 'Új hely', address: 'Fő tér 1.', barEmail: 'mate@x.hu', public: true, tables: 2 } },
  // One own location each (the manager has it), the admins have their own form.
  'POST /api/locations': { who: { ...ACTIVE, manager: 400, admin: 403 }, body: { name: 'Saját hely', address: 'Fő tér 2.', tables: 2 } },
  'POST /api/admin/locations/:id/official-request': { who: LOCAL_ADMIN, path: '/api/admin/locations/own/official-request', body: { note: 'egy kocsma' } },
  'POST /api/admin/locations/:id/official': { who: ADMIN, path: '/api/admin/locations/asking/official', body: { decision: 'approve', public: true } },
  'GET /api/admin/locations/:id': { who: LOCAL_ADMIN, path: '/api/admin/locations/l1' },
  'PATCH /api/admin/locations/:id': {
    who: LOCAL_ADMIN,
    path: '/api/admin/locations/l1',
    body: { name: 'Új név', address: 'Fő tér 3.', public: true, settings: { confirmMin: 5 }, features: { usage: false }, ...openingHours },
  },
  'POST /api/admin/locations/:id/bar-users': { who: LOCAL_ADMIN, path: '/api/admin/locations/l1/bar-users', body: { email: 'mate@x.hu' } },
  'DELETE /api/admin/locations/:id/bar-users/:uid': { who: LOCAL_ADMIN, path: '/api/admin/locations/l1/bar-users/barTwo', body: {} },
  'POST /api/admin/locations/:id/managers': { who: ADMIN, path: '/api/admin/locations/l1/managers', body: { email: 'mate@x.hu' } },
  'DELETE /api/admin/locations/:id/managers/:uid': { who: ADMIN, path: '/api/admin/locations/l1/managers/managerTwo', body: {} },
  'POST /api/admin/locations/:id/tables': { who: LOCAL_ADMIN, path: '/api/admin/locations/l1/tables', body: { name: 'B1', sport: 'darts', note: 'új', equipment: [{ name: 'nyíl', count: 6 }] } },
  'PATCH /api/admin/locations/:id/tables/:tid': { who: LOCAL_ADMIN, path: '/api/admin/locations/l1/tables/free', body: { name: 'B2', active: false, model: 'Nagy Mester' } },
  'POST /api/admin/locations/:id/tables/:tid/qr': { who: LOCAL_ADMIN, path: '/api/admin/locations/l1/tables/free/qr', body: {} },
  'GET /api/admin/locations/:id/events': { who: LOCAL_ADMIN, path: '/api/admin/locations/l1/events?limit=10&from=0' },
  // The catalog is for whoever sets up tables anywhere.
  'GET /api/table-types': { who: { ...LOCAL_ADMIN, otherManager: 200 } },
  'POST /api/table-types': { who: LOCAL_ADMIN, body: { sport: 'foosball', brand: 'Házi', model: 'Egyedi', note: 'mi építettük', locationId: 'l1' } },
  'POST /api/admin/table-types/:id': { who: ADMIN, path: '/api/admin/table-types/type-asked', body: { decision: 'reject', reason: 'nincs ilyen' } },
  'PATCH /api/admin/table-types/:id': { who: ADMIN, path: '/api/admin/table-types/type-own', body: { brand: 'Nagy', model: 'Bajnok' } },
  'DELETE /api/admin/table-types/:id': { who: ADMIN, path: '/api/admin/table-types/type-own', body: {} },
  'POST /api/admin/sports': { who: ADMIN, body: { name: 'Bowling', icon: '🎳' } },
  'PATCH /api/admin/sports/:id': { who: ADMIN, path: '/api/admin/sports/x_sakk', body: { name: 'Gyorssakk', icon: '♟️' } },
  'DELETE /api/admin/sports/:id': { who: ADMIN, path: '/api/admin/sports/x_sakk', body: {} },
  'GET /api/admin/users': { who: ADMIN, path: '/api/admin/users?q=m&filter=all&sort=name&limit=5&offset=0' },
  'GET /api/admin/users/:uid/events': { who: ADMIN, path: '/api/admin/users/mate/events' },
  'GET /api/admin/signups': { who: ADMIN, path: '/api/admin/signups?days=30' },
  'POST /api/admin/users/:uid/role': { who: ADMIN, path: '/api/admin/users/mate/role', body: { role: 'bar', barOf: ['l1'] } },
  'POST /api/admin/users/:uid/ban': { who: ADMIN, path: '/api/admin/users/mate/ban', body: { banned: true, note: 'csalt' } },
  'DELETE /api/admin/users/:uid/avatar': { who: ADMIN, path: '/api/admin/users/mate/avatar', body: {} },

  // ---------------------------------------------------------------- events
  'GET /api/events': { who: ANYONE, path: '/api/events?locationId=l1' },
  'GET /api/events/:id': { who: ANYONE, path: '/api/events/ahead' },
  'POST /api/events': { who: BAR, body: { locationId: 'l1', ...anEventForm } },
  // Organizers' steps on an event that only they see: to the others there is no such event.
  'PATCH /api/events/:id': { who: { ...all(404), bar: 200, manager: 200, admin: 200 }, path: '/api/events/draft', body: { ...anEventForm, status: 'published' } },
  'POST /api/events/:id/delete': { who: LOCAL_ADMIN, path: '/api/events/ahead/delete', body: {} },
  // What a local admin deleted, they may restore; what an admin did, only an admin (below).
  'POST /api/events/:id/restore': { who: LOCAL_ADMIN, path: '/api/events/deletedLocally/restore', body: {} },
  'GET /api/admin/deleted-events': { who: LOCAL_ADMIN, path: '/api/admin/deleted-events?locationId=l1' },
  'POST /api/events/:id/result-confirm': { who: LOCAL_ADMIN, path: '/api/events/ahead/result-confirm', body: { mode: 'single' } },
  'POST /api/events/:id/register': { who: ACTIVE, path: '/api/events/ahead/register', body: {} },
  'DELETE /api/events/:id/register': { who: USER, path: '/api/events/joined/register', body: {} },
  'POST /api/events/:id/interest': {
    who: ACTIVE,
    path: '/api/events/announced/interest',
    body: {},
    first: (w) => w.storage.updatePlayEvent('announced', (ev) => void (ev.interested = [])),
  },
  'DELETE /api/events/:id/interest': { who: USER, path: '/api/events/announced/interest', body: {} },
  'POST /api/events/:id/partner': { who: USER, path: '/api/events/joined/partner', body: { partnerId: 'mate' } },
  'POST /api/events/:id/table-type': { who: USER, path: '/api/events/joined/table-type', body: { tableModel: null } },
  'DELETE /api/events/:id/participants/:uid': { who: ORGANIZER, path: '/api/events/ahead/participants/mate', body: {} },
  'GET /api/events/:id/candidates': { who: ORGANIZER, path: '/api/events/ahead/candidates?q=riv' },
  'POST /api/events/:id/invite': { who: ORGANIZER, path: '/api/events/ahead/invite', body: { userIds: ['rival'], emails: ['nincs@x.hu'] } },
  'POST /api/events/:id/invite-link': { who: ORGANIZER, path: '/api/events/ahead/invite-link', body: {} },
  'POST /api/events/:id/checkin': { who: USER, path: '/api/events/joined/checkin', body: {}, first: checkinTime },
  'POST /api/events/:id/participants/:uid/checkin': { who: ORGANIZER, path: '/api/events/ahead/participants/mate/checkin', body: { checkedIn: true } },
  'POST /api/events/:id/participants': { who: ORGANIZER, path: '/api/events/ahead/participants', body: { userId: 'rival' } },
  'POST /api/events/:id/break': { who: ACTIVE, path: '/api/events/today/break', body: { minutes: 5 } },
  'DELETE /api/events/:id/break': { who: USER, path: '/api/events/today/break', body: {}, first: onBreak((w) => w.me) },
  'POST /api/events/:id/participants/:uid/break': { who: ORGANIZER, path: '/api/events/today/participants/mate/break', body: { minutes: 5 } },
  'DELETE /api/events/:id/participants/:uid/break': { who: ORGANIZER, path: '/api/events/today/participants/mate/break', body: {}, first: onBreak(() => 'mate') },
  'POST /api/events/:id/queue': {
    who: ORGANIZER,
    path: '/api/events/today/queue',
    body: async (w: World) => ({ matchId: (await w.storage.getPlayEvent('today'))!.tournaments![0].matches.find((m) => !m.tableId && !m.bye)!.id, move: 'next' }),
    first: (w) => w.storage.updatePlayEvent('today', (ev) => void (ev.queue = ev.tournaments![0].matches.filter((m) => !m.tableId && !m.bye).map((m) => m.id))),
  },
  'GET /api/events/:id/screen': { who: ANYONE, path: '/api/events/today/screen' },
  'POST /api/events/:id/tournaments': { who: ORGANIZER, path: '/api/events/today/tournaments', body: aTournament },
  'GET /api/events/:id/tournaments/:tid': { who: ANYONE, path: cup },
  // A player's result of their own match.
  'POST /api/events/:id/tournaments/:tid/report': { who: ACTIVE, path: (w) => `${cup(w)}/report`, body: result },
  // The coin toss before a player's own match.
  'POST /api/events/:id/tournaments/:tid/toss': { who: ACTIVE, path: (w) => `${cup(w)}/toss`, body: (w: World) => ({ matchId: w.mine }) },
  // Its start, once it has its table.
  'POST /api/events/:id/tournaments/:tid/start': { who: ACTIVE, path: (w) => `${cup(w)}/start`, body: (w: World) => ({ matchId: w.mine }) },
  'POST /api/events/:id/tournaments/:tid/:action': { who: ORGANIZER, path: (w) => `${cup(w)}/result`, body: result },
  'DELETE /api/events/:id/tournaments/:tid': { who: ORGANIZER, path: cup, body: {} },

  // With its key only (chores.test.ts): without it there is no such page.
  'GET /api/cron': { who: all(404) },
};

/** The request of an endpoint, in this world. */
export async function requestOf(name: string, w: World) {
  const e = ENDPOINTS[name];
  const [method, route] = name.split(' ');
  await e.first?.(w);
  const body = typeof e.body === 'function' ? await (e.body as (w: World) => unknown)(w) : e.body;
  return { method, path: typeof e.path === 'function' ? e.path(w) : (e.path ?? route), body };
}
