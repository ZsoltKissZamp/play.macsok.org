import { describe, expect, it } from 'vitest';
import type { AdminFeedbackView, AdminLocationRes, AdminLocationSummary, AdminUserView, BarRes, SignupStatsRes, ConfirmView, LocationSummary, LocationView, MeRes, PlayEventRes, PlayEventSummary, TableRes, TableTypesRes, GameRes, GameRowView, MyGamesRes, TournamentRes, UserStatsRes } from '../shared/api';
import { TERMS_VERSION } from '../shared/legal';
import { DEFAULT_SETTINGS, INTENT_MINUTES, RULES_VERSION } from '../shared/types';
import { createHash } from 'node:crypto';
import { createApp } from './app';
import type { Mail } from './mail';
import { memoryStorage } from './storage';
import { makeJpeg, toBase64 } from '../shared/test/jpeg';

/** What signing up sends with the boxes ticked. */
const TERMS = { acceptTerms: true, ageOk: true };

function setup(extra: Partial<Parameters<typeof createApp>[0]> = {}) {
  let clock = Date.UTC(2026, 11, 7, 17, 0);
  const mails: Mail[] = [];
  const storage = memoryStorage();
  const app = createApp({
    storage,
    secret: 'test-secret-test-secret',
    mailer: async (m) => void mails.push(m),
    publicUrl: 'https://play.test',
    adminEmails: ['boss@x.hu'],
    secureCookies: false,
    cronSecret: 'cron-secret-cron-secret',
    now: () => clock,
    ...extra,
  });

  /** A browser: keeps its cookies. */
  function client() {
    const jar = new Map<string, string>();
    return async function req<T = unknown>(method: string, path: string, body?: unknown): Promise<{ status: number; json: T; headers: Headers }> {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
      const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      for (const sc of res.headers.getSetCookie()) {
        const [kv] = sc.split(';');
        const [k, ...v] = kv.split('=');
        if (/Max-Age=0/.test(sc)) jar.delete(k);
        else jar.set(k, v.join('='));
      }
      const json = (res.headers.get('content-type') ?? '').includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer());
      return { status: res.status, json: json as T, headers: res.headers };
    };
  }

  async function player(name: string) {
    const c = client();
    await c('POST', '/api/auth/register', { name, email: `${name}@x.hu`, password: 'jelszo123', ...TERMS });
    const token = decodeURIComponent(mails.at(-1)!.text.match(/verify=([^\s]+)/)![1]);
    await c('POST', '/api/auth/verify', { token });
    await c('POST', '/api/rules/accept', { version: RULES_VERSION });
    return c;
  }

  type Req = ReturnType<typeof client>;
  /** An admin gives a registered user a role. */
  async function setRole(admin: Req, name: string, role: string, barOf?: string[]) {
    const u = (await admin<AdminUserView[]>('GET', `/api/admin/users?q=${name}`)).json.find((x) => x.name === name)!;
    return admin<AdminUserView & { error?: string }>('POST', `/api/admin/users/${u.id}/role`, { role, barOf });
  }

  return { app, mails, storage, client, player, setRole, tick: (ms: number) => (clock += ms) };
}

describe('API', () => {
  it('a whole evening: setup, bar, booking, ball, queue', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const me = await boss<MeRes>('GET', '/api/me');
    expect(me.json.user?.role).toBe('admin');

    // A new location's bar: a registered user who is not blocked, an admin (no role needed), or nobody.
    const bar = await s.player('pult');
    expect((await boss<{ error: string }>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'nincs@x.hu' })).json.error).toBe(
      'err_bar_user',
    );
    expect((await boss('POST', '/api/admin/locations', { name: 'Klub', tables: 31 })).status).toBe(400);
    expect((await boss('POST', '/api/admin/locations', { name: 'Klub', tables: 1.5 })).status).toBe(400);
    type Made = { location: { tables: Array<{ name: string; qrToken: string }> }; barUsers: unknown[] };
    const empty = await boss<Made>('POST', '/api/admin/locations', { name: 'Üres hely' });
    expect(empty.status).toBe(200);
    expect(empty.json.location.tables).toEqual([]);
    expect(empty.json.barUsers).toEqual([]);
    const byAdmin = await boss<Made>('POST', '/api/admin/locations', { name: 'Admin pultja', barEmail: 'boss@x.hu', tables: 3 });
    expect(byAdmin.json.location.tables.map((x) => x.name)).toEqual(['#1', '#2', '#3']);
    expect(new Set(byAdmin.json.location.tables.map((x) => x.qrToken)).size).toBe(3);
    expect(byAdmin.json.barUsers).toEqual([]);
    expect((await boss<MeRes>('GET', '/api/me')).json.user?.role).toBe('admin'); // still an admin
    const loc = await boss<{ location: { id: string }; barUsers: Array<{ name: string }> }>('POST', '/api/admin/locations', {
      name: 'Klub',
      barEmail: 'pult@x.hu',
      public: true,
    });
    const locId = loc.json.location.id;
    expect(loc.json.barUsers.map((u) => u.name)).toEqual(['pult']);
    // The admin has no bar button; the bar user's leads to this bar.
    expect((await boss<MeRes>('GET', '/api/me')).json.barOf).toEqual([]);
    const withTable = await boss<{ location: { tables: Array<{ id: string; qrToken: string }> } }>(
      'POST',
      `/api/admin/locations/${locId}/tables`,
      { name: 'Asztal 1' },
    );
    const qr = withTable.json.location.tables[0].qrToken;
    // The bar user logs in and opens. A bar role needs at least one location.
    expect((await s.setRole(boss, 'pult', 'bar', [])).status).toBe(400);
    const barMe = (await bar<MeRes>('GET', '/api/me')).json;
    expect(barMe.user?.role).toBe('bar');
    expect(barMe.barOf).toEqual([locId]);
    // A bar user is no admin.
    expect((await bar('GET', `/api/admin/locations/${locId}`)).status).toBe(403);
    expect((await bar('GET', '/api/admin/users')).status).toBe(403);

    const anna = await s.player('anna');
    expect((await anna<{ error: string }>('POST', `/api/t/${qr}/book`, { minutes: 30, conditionOk: true })).json.error).toBe(
      'err_bar_closed',
    );
    await bar('POST', `/api/bar/${locId}/open`, { open: true });

    // Anonymous visitors see the state.
    const anon = s.client();
    expect((await anon<TableRes>('GET', `/api/t/${qr}`)).json.table.state).toBe('free');

    // Anna asks for the table: it waits for the bar, with a QR code on her phone.
    const booked = await anna<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 30, conditionOk: true });
    expect(booked.json.table.state).toBe('pending');
    const pending = booked.json.table.mine!.pending!;
    expect(pending.code).toMatch(/^\d{4}$/);
    expect((await anon<TableRes>('GET', `/api/t/${qr}`)).json.table.state).toBe('pending');

    // Only the bar can approve it.
    expect((await anna('POST', `/api/bar/${locId}/confirm/${pending.token}`, { approve: true })).status).toBe(403);
    expect((await anna('GET', `/api/confirm/${pending.token}`)).status).toBe(403);
    expect((await bar<{ locationId: string }>('GET', `/api/confirm/${pending.token}`)).json.locationId).toBe(locId);

    // The bar scans it, sees who it is, approves: the clock starts now and the ball is out.
    s.tick(2 * 60_000);
    const seen = (await bar<ConfirmView>('GET', `/api/bar/${locId}/confirm/${pending.token}`)).json;
    expect(seen).toMatchObject({ player: 'anna', tableName: 'Asztal 1', minutes: 30, overdueBalls: 0, banned: false });
    let barView = (await bar<BarRes>('POST', `/api/bar/${locId}/confirm/${pending.token}`, { approve: true })).json;
    const bookingId = seen.bookingId;
    expect(barView.location.tables[0]).toMatchObject({ state: 'busy', player: 'anna', ball: 'out' });
    expect(barView.ballsOut).toHaveLength(1);
    const running = (await anna<TableRes>('GET', `/api/t/${qr}`)).json.table.mine!;
    expect(running.pending).toBeUndefined();
    expect(running.endsAt - running.startsAt).toBe(30 * 60_000);
    // The QR code works once.
    expect((await bar<{ error: string }>('POST', `/api/bar/${locId}/confirm/${pending.token}`, { approve: true })).json.error).toBe(
      'err_bad_confirm',
    );

    // Béla queues; Anna cannot extend.
    const bela = await s.player('bela');
    const q = await bela<TableRes>('POST', `/api/t/${qr}/queue`);
    expect(q.json.table.myQueue).toEqual({ position: 1, offered: false });
    s.tick(25 * 60_000);
    expect((await anna<{ error: string }>('POST', `/api/t/${qr}/extend`, { minutes: 30 })).json.error).toBe('err_extend_queue');

    // Time is up: offered to Béla.
    s.tick(6 * 60_000);
    expect((await anna<{ error: string }>('POST', `/api/t/${qr}/book`, { minutes: 30, conditionOk: true })).json.error).toBe(
      'err_table_offered',
    );
    const belaBook = await bela<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 60, conditionOk: false, note: 'laza rúd' });
    const belaCode = belaBook.json.table.mine!.pending!.code;
    // No camera at the bar: approved from the list with the four digits on Béla's screen.
    const belaId = (await bar<BarRes>('GET', `/api/bar/${locId}`)).json.location.tables[0].bookingId!;
    const wrong = belaCode === '0000' ? '0001' : '0000';
    expect((await bar<{ error: string }>('POST', `/api/bar/${locId}/bookings/${belaId}/approve`, { code: wrong })).json.error).toBe(
      'err_bad_confirm',
    );
    barView = (await bar<BarRes>('POST', `/api/bar/${locId}/bookings/${belaId}/approve`, { code: belaCode })).json;
    expect(barView.location.tables[0]).toMatchObject({ state: 'busy', player: 'bela' });

    // Anna's ball is overdue after the grace time: no new booking for her.
    s.tick(20 * 60_000);
    const annaMe = (await anna<MeRes>('GET', '/api/me')).json;
    expect(annaMe.activity?.overdueBalls).toBe(1);
    await bar('POST', `/api/bar/${locId}/bookings/${bookingId}/ball`, { ball: 'back' });
    expect((await anna<MeRes>('GET', '/api/me')).json.activity?.overdueBalls).toBe(0);

    // The log has it all, and the report shows at the bar.
    const events = (await boss<Array<{ kind: string }>>('GET', `/api/admin/locations/${locId}/events`)).json.map((e) => e.kind);
    expect(events).toEqual(expect.arrayContaining(['request', 'approve', 'ball_back', 'queue_join', 'report', 'bar_open']));
    barView = (await bar<BarRes>('GET', `/api/bar/${locId}`)).json;
    // The bar sees its tables' QR codes (to show or reprint the stickers).
    expect(barView.location.tables.every((x) => !!x.qrToken)).toBe(true);
    expect(barView.reports[0].note).toBe('laza rúd');

    // Others cannot reach the bar or admin.
    expect((await anna('GET', `/api/bar/${locId}`)).status).toBe(403);
    expect((await anna('GET', `/api/admin/locations/${locId}`)).status).toBe(403);
    expect((await anon('GET', `/api/bar/${locId}`)).status).toBe(401);

    // The bar's actions are logged by name.
    const log = (await boss<Array<{ kind: string; byName?: string }>>('GET', `/api/admin/locations/${locId}/events`)).json;
    expect(log.find((e) => e.kind === 'approve')?.byName).toBe('pult');

    // Back to a plain user: no more bar.
    await s.setRole(boss, 'pult', 'user');
    expect((await bar('GET', `/api/bar/${locId}`)).status).toBe(403);
  });

  it('admins promote others; the server’s admins and oneself cannot be changed', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const kati = await s.player('kati');
    await s.player('zoli');
    expect((await kati('GET', '/api/admin/users')).status).toBe(403);
    expect((await s.setRole(boss, 'kati', 'admin')).json.role).toBe('admin');
    // Kati is an admin now: she can promote, and create locations.
    expect((await s.setRole(kati, 'zoli', 'admin')).json.role).toBe('admin');
    expect((await kati('POST', '/api/admin/locations', { name: 'Új hely', barEmail: 'zoli@x.hu' })).status).toBe(200); // an admin: no role change
    await s.player('pista');
    expect((await kati('POST', '/api/admin/locations', { name: 'Új hely', barEmail: 'pista@x.hu' })).status).toBe(200);
    // ...but not demote or ban the ADMIN_EMAILS admin, nor change herself.
    expect((await s.setRole(kati, 'boss', 'user')).json.error).toBe('err_role_locked');
    const bossId = (await boss<MeRes>('GET', '/api/me')).json.user!.id;
    expect((await kati<{ error: string }>('POST', `/api/admin/users/${bossId}/ban`, { banned: true })).json.error).toBe('err_role_locked');
    expect((await s.setRole(kati, 'kati', 'user')).json.error).toBe('err_role_locked');
    // Demoted: Kati is a plain user again.
    await s.setRole(boss, 'kati', 'user');
    expect((await kati<MeRes>('GET', '/api/me')).json.user?.role).toBe('user');
    expect((await kati('GET', '/api/admin/users')).status).toBe(403);
  });

  it('a location that is not public exists only for admins and its bar', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const bar = await s.player('pult');
    const other = await s.player('masik');
    type Res = { location: { id: string; public: boolean; tables: Array<{ qrToken: string }> } };
    const created = await boss<Res>('POST', '/api/admin/locations', { name: 'Titkos', barEmail: 'pult@x.hu' });
    const id = created.json.location.id;
    expect(created.json.location.public).toBe(false); // new locations start hidden
    const qr = (await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'A1' })).json.location.tables[0].qrToken;
    const anna = await s.player('anna');
    const anon = s.client();
    const names = async (c: typeof anon) => (await c<LocationSummary[]>('GET', '/api/locations')).json.map((l) => l.name);

    // Admin and its bar see it; players, visitors and other bar users do not, not even by its links.
    expect(await names(boss)).toEqual(['Titkos']);
    expect(await names(bar)).toEqual(['Titkos']);
    for (const c of [anna, anon]) {
      expect(await names(c)).toEqual([]);
      expect((await c('GET', `/api/locations/${id}`)).status).toBe(404);
      expect((await c('GET', `/api/t/${qr}`)).status).toBe(404);
    }
    expect((await anna('POST', `/api/t/${qr}/book`, { minutes: 30, conditionOk: true })).status).toBe(404);
    expect((await anna('POST', `/api/locations/${id}/intents`, { at: Date.UTC(2026, 11, 7, 18, 0), minutes: 60 })).status).toBe(404);
    await s.player('pult2');
    await boss('POST', '/api/admin/locations', { name: 'Másik', barEmail: 'pult2@x.hu' });
    expect(await names(other)).toEqual([]);
    expect((await bar('GET', `/api/t/${qr}`)).status).toBe(200);

    // Only an admin can publish it; then everyone sees it.
    expect((await bar('PATCH', `/api/admin/locations/${id}`, { public: true })).status).toBe(403);
    expect((await boss<Res>('PATCH', `/api/admin/locations/${id}`, { public: true })).json.location.public).toBe(true);
    expect(await names(anon)).toEqual(['Titkos']);
    expect((await anna<TableRes>('GET', `/api/t/${qr}`)).json.table.state).toBe('closed');
  });

  it('visitors do not see who is coming', async () => {
    const s = setup();
    const boss = await s.player('boss');
    await s.player('pult');
    const id = (await boss<{ location: { id: string } }>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'pult@x.hu', public: true })).json
      .location.id;
    const anna = await s.player('anna');
    await anna('POST', `/api/locations/${id}/intents`, { at: Date.UTC(2026, 11, 7, 18, 0), minutes: 60 });
    const anon = s.client();
    expect((await anon<{ location: { intents: unknown[] } }>('GET', `/api/locations/${id}`)).json.location.intents).toEqual([]);
    expect((await anon<LocationSummary[]>('GET', '/api/locations')).json[0].intents).toBe(0);
    expect((await anna<{ location: { intents: unknown[] } }>('GET', `/api/locations/${id}`)).json.location.intents).toHaveLength(1);
    expect((await anna<LocationSummary[]>('GET', '/api/locations')).json[0].intents).toBe(1);
  });

  it('the bar rejects a request; requests lapse after the admin-set time; codes stay in their location', async () => {
    const s = setup();
    const boss = await s.player('boss');
    type Loc = { location: { id: string; tables: Array<{ qrToken: string }>; settings: { confirmMin: number } } };
    const mk = async (name: string) => {
      const barName = `pult${name}`;
      const bar = await s.player(barName);
      const id = (await boss<Loc>('POST', '/api/admin/locations', { name, barEmail: `${barName}@x.hu`, public: true })).json.location.id;
      const qr = (await boss<Loc>('POST', `/api/admin/locations/${id}/tables`, { name: 'A1' })).json.location.tables[0].qrToken;
      await bar('POST', `/api/bar/${id}/open`, { open: true });
      return { id, qr, bar };
    };
    const one = await mk('Egy');
    const two = await mk('Kettő');

    // The admin sets how long a request waits (within limits).
    expect((await boss('PATCH', `/api/admin/locations/${one.id}`, { settings: { confirmMin: 1 } })).status).toBe(400);
    const set = await boss<Loc>('PATCH', `/api/admin/locations/${one.id}`, { settings: { confirmMin: 5 } });
    expect(set.json.location.settings.confirmMin).toBe(5);

    const anna = await s.player('anna');
    const r = (await anna<TableRes>('POST', `/api/t/${one.qr}/book`, { minutes: 60, conditionOk: true })).json.table.mine!.pending!;
    expect(r.expiresAt - (await anna<MeRes>('GET', '/api/me')).json.serverNow).toBe(5 * 60_000);

    // Another location's bar cannot use it.
    expect((await two.bar<{ error: string }>('GET', `/api/bar/${two.id}/confirm/${r.token}`)).json.error).toBe('err_wrong_location');

    // Rejected: the table is free, Anna sees why.
    const view = await one.bar<BarRes>('POST', `/api/bar/${one.id}/confirm/${r.token}`, { approve: false, reason: 'not_here' });
    expect(view.json.location.tables[0].state).toBe('free');
    const t = (await anna<TableRes>('GET', `/api/t/${one.qr}`)).json.table;
    expect(t.mine).toBeUndefined();
    expect(t.myRejected?.reason).toBe('not_here');

    // A new request lapses unapproved after 5 minutes; withdrawing works before that.
    const r2 = (await anna<TableRes>('POST', `/api/t/${one.qr}/book`, { minutes: 30, conditionOk: true })).json.table.mine!.pending!;
    expect((await anna<TableRes>('DELETE', `/api/t/${one.qr}/book`)).json.table.state).toBe('free');
    expect((await one.bar<{ error: string }>('GET', `/api/bar/${one.id}/confirm/${r2.token}`)).json.error).toBe('err_bad_confirm');
    const r3 = (await anna<TableRes>('POST', `/api/t/${one.qr}/book`, { minutes: 30, conditionOk: true })).json.table.mine!.pending!;
    s.tick(5 * 60_000);
    expect((await one.bar<{ error: string }>('POST', `/api/bar/${one.id}/confirm/${r3.token}`, { approve: true })).json.error).toBe(
      'err_request_expired',
    );
    expect((await anna<TableRes>('GET', `/api/t/${one.qr}`)).json.table.state).toBe('free');

    // A timed lock from the bar.
    const tid = (await one.bar<BarRes>('GET', `/api/bar/${one.id}`)).json.location.tables[0].id;
    expect((await one.bar('POST', `/api/bar/${one.id}/tables/${tid}/lock`, { reason: 'dirty', minutes: 7 })).status).toBe(400);
    const locked = await one.bar<BarRes>('POST', `/api/bar/${one.id}/tables/${tid}/lock`, { reason: 'dirty', minutes: 15 });
    expect(locked.json.location.tables[0].state).toBe('locked');
    s.tick(15 * 60_000);
    expect((await anna<TableRes>('GET', `/api/t/${one.qr}`)).json.table.state).toBe('free');
  });

  it('needs verification and the rules before booking; refuses non-JSON posts', async () => {
    const s = setup();
    const c = s.client();
    await c('POST', '/api/auth/register', { name: 'Kati', email: 'kati@x.hu', password: 'jelszo123', ...TERMS });
    expect((await c<MeRes>('GET', '/api/me')).json.user?.verified).toBe(false);
    expect((await c('POST', '/api/auth/register', { name: 'Kati2', email: 'KATI@x.hu', password: 'jelszo123', ...TERMS })).status).toBe(409);
    const form = await s.app.request('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    expect(form.status).toBe(415);
  });

  it('password reset works once and logs other sessions out', async () => {
    const s = setup();
    const a = await s.player('anna');
    const other = s.client();
    await other('POST', '/api/auth/login', { email: 'anna@x.hu', password: 'jelszo123' });
    expect((await other<MeRes>('GET', '/api/me')).json.user?.name).toBe('anna');
    await s.client()('POST', '/api/auth/forgot', { email: 'anna@x.hu' });
    const token = decodeURIComponent(s.mails.at(-1)!.text.match(/reset=([^\s]+)/)![1]);
    expect((await a('POST', '/api/auth/reset', { token, password: 'ujjelszo456' })).status).toBe(200);
    expect((await a('POST', '/api/auth/reset', { token, password: 'masik7890' })).status).toBe(400);
    expect((await other<MeRes>('GET', '/api/me')).json.user).toBeNull();
    expect((await s.client()('POST', '/api/auth/login', { email: 'anna@x.hu', password: 'ujjelszo456' })).status).toBe(200);
  });
  it('events: organizers, drafts, sign-up, the hold on the tables', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const bar = await s.player('pult');
    type Res = { location: { id: string; tables: Array<{ id: string; qrToken: string }> } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'pult@x.hu', public: true })).json.location.id;
    const tables = (await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'A1' })).json.location.tables;
    await bar('POST', `/api/bar/${id}/open`, { open: true });
    const anna = await s.player('anna');
    const bea = await s.player('bea');
    const anon = s.client();
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const form = {
      locationId: id,
      type: 'tournament',
      name: 'Kupa',
      startsAt: t0 + 60 * 60_000,
      endsAt: t0 + 300 * 60_000,
      tableIds: [tables[0].id],
      setupMin: 30,
      capacity: 2,
      teamForm: 'single',
      access: 'open',
    };

    // Only the location's organizers create; a draft is theirs only.
    expect((await anna('POST', '/api/events', form)).status).toBe(403);
    const ev = (await bar<PlayEventRes>('POST', '/api/events', form)).json.event;
    expect(ev).toMatchObject({ status: 'draft', canManage: true });
    expect((await anna('GET', `/api/events/${ev.id}`)).status).toBe(404);
    expect((await anon<PlayEventSummary[]>('GET', '/api/events')).json).toEqual([]);
    expect((await anna('POST', `/api/events/${ev.id}/register`)).status).toBe(404);

    // Published: everyone sees it, the table is held.
    expect((await anna('PATCH', `/api/events/${ev.id}`, { status: 'published' })).status).toBe(404);
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    expect((await anon<PlayEventSummary[]>('GET', `/api/events?locationId=${id}`)).json.map((e) => e.name)).toEqual(['Kupa']);
    const book = await anna<{ error: string }>('POST', `/api/t/${tables[0].qrToken}/book`, { minutes: 60, conditionOk: true });
    expect(book.json.error).toBe('err_event_soon');
    expect((await anna<TableRes>('GET', `/api/t/${tables[0].qrToken}`)).json.table.eventSoon?.eventId).toBe(ev.id);

    // Sign-up: in, waiting list, names for members only.
    expect((await anon('POST', `/api/events/${ev.id}/register`)).status).toBe(401);
    expect((await anna<PlayEventRes>('POST', `/api/events/${ev.id}/register`)).json.event.me?.status).toBe('registered');
    await bea('POST', `/api/events/${ev.id}/register`);
    const cecil = await s.player('cecil');
    expect((await cecil<PlayEventRes>('POST', `/api/events/${ev.id}/register`)).json.event.me?.position).toBe(1);
    expect((await anon<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event).toMatchObject({ registered: 2, waitlist: 1 });
    expect((await anon<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event.participants).toBeUndefined();
    await anna('DELETE', `/api/events/${ev.id}/register`);
    expect((await cecil<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event.me?.status).toBe('registered');
    // The organizer takes someone off.
    const beaId = (await bea<MeRes>('GET', '/api/me')).json.user!.id;
    expect((await anna('DELETE', `/api/events/${ev.id}/participants/${beaId}`)).status).toBe(403);
    expect((await bar<PlayEventRes>('DELETE', `/api/events/${ev.id}/participants/${beaId}`)).json.event.registered).toBe(1);

    // During the event the table is the event's; cancelled, it is free again.
    s.tick(100 * 60_000);
    expect((await anna<TableRes>('GET', `/api/t/${tables[0].qrToken}`)).json.table).toMatchObject({ state: 'locked', eventId: ev.id });
    await bar('PATCH', `/api/events/${ev.id}`, { status: 'cancelled' });
    expect((await anna<TableRes>('GET', `/api/t/${tables[0].qrToken}`)).json.table.state).toBe('free');
  });
  it('events: invitations, the invitation link, emails, the reminder', async () => {
    const s = setup();
    const boss = await s.player('boss');
    await s.player('pult');
    type Res = { location: { id: string; tables: Array<{ id: string }> } };
    // A hidden location: its events are by invitation.
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Titkos', barEmail: 'pult@x.hu' })).json.location.id;
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const day = 24 * 60 * 60_000;
    const ev = (
      await boss<PlayEventRes>('POST', '/api/events', {
        locationId: id,
        type: 'private',
        name: 'Zárt kupa',
        startsAt: t0 + 2 * day,
        endsAt: t0 + 2 * day + 3 * 60 * 60_000,
        tableIds: [],
        teamForm: 'single',
        access: 'open',
      })
    ).json.event;
    expect(ev.access).toBe('invite');
    const anna = await s.player('anna');
    const bea = await s.player('bea');
    const anon = s.client();
    // Not before it is published.
    expect((await boss('POST', `/api/events/${ev.id}/invite`, { emails: ['anna@x.hu'] })).status).toBe(400);
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    expect((await anna('GET', `/api/events/${ev.id}`)).status).toBe(404);
    expect((await anna('GET', `/api/events/${ev.id}/candidates?q=bea`)).status).toBe(404);
    expect((await boss<Array<{ name: string }>>('GET', `/api/events/${ev.id}/candidates?q=an`)).json.map((u) => u.name)).toEqual(['anna']);

    // Anna is invited by email; an unknown address is reported back.
    const n = s.mails.length;
    const inv = await boss<PlayEventRes & { invited: number; notFound: string[] }>('POST', `/api/events/${ev.id}/invite`, {
      emails: ['anna@x.hu', 'senki@x.hu'],
    });
    expect(inv.json).toMatchObject({ invited: 1, notFound: ['senki@x.hu'] });
    expect(s.mails.slice(n).map((m) => [m.to, m.subject])).toEqual([['anna@x.hu', 'Meghívó: Zárt kupa – MACSOK Play']]);
    expect(s.mails.at(-1)!.text).toContain(`https://play.test/?e=${ev.id}`);
    expect((await anna<PlayEventSummary[]>('GET', '/api/events')).json.map((e) => e.my)).toEqual(['invited']);
    const a = await anna<PlayEventRes>('POST', `/api/events/${ev.id}/register`, {});
    expect(a.json.event.me?.status).toBe('registered');
    expect(s.mails.at(-1)!.subject).toBe('Jelentkeztél: Zárt kupa – MACSOK Play');

    // Bea comes with the invitation link; without it, nothing.
    const linked = await boss<PlayEventRes>('POST', `/api/events/${ev.id}/invite-link`);
    const token = linked.json.event.inviteToken!;
    expect((await anna<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event.inviteToken).toBeUndefined();
    expect((await bea('POST', `/api/events/${ev.id}/register`, { invite: 'rossz' })).status).toBe(404);
    expect((await anon<PlayEventRes>('GET', `/api/events/${ev.id}?i=${token}`)).json.event.invited).toBe(true);
    expect((await bea<PlayEventRes>('POST', `/api/events/${ev.id}/register`, { invite: token })).json.event.me?.status).toBe('registered');
    // A new link: the old one is gone.
    await boss('POST', `/api/events/${ev.id}/invite-link`);
    expect((await anon('GET', `/api/events/${ev.id}?i=${token}`)).status).toBe(404);

    // The reminder: once, a day before; the key is needed.
    expect((await anon('GET', '/api/cron?key=rossz')).status).toBe(404);
    expect((await anon<{ reminded: number }>('GET', '/api/cron?key=cron-secret-cron-secret')).json.reminded).toBe(0);
    s.tick(day + 60_000);
    const m = s.mails.length;
    expect((await anon<{ reminded: number }>('GET', '/api/cron?key=cron-secret-cron-secret')).json.reminded).toBe(1);
    expect((await anon<{ reminded: number }>('GET', '/api/cron?key=cron-secret-cron-secret')).json.reminded).toBe(0);
    expect(s.mails.slice(m).map((x) => x.to).sort()).toEqual(['anna@x.hu', 'bea@x.hu']);

    // Cancelled: everyone on the list hears it.
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'cancelled' });
    expect(s.mails.slice(-2).map((x) => x.subject)).toEqual(['Elmarad: Zárt kupa – MACSOK Play', 'Elmarad: Zárt kupa – MACSOK Play']);
  });
  it('the day: check-in, walk-in, a tournament run by the organizer', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const bar = await s.player('pult');
    type Res = { location: { id: string; tables: Array<{ id: string }> } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'pult@x.hu', public: true })).json.location.id;
    await boss('POST', `/api/admin/locations/${id}/tables`, { name: 'A1' });
    const tables = (await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'A2' })).json.location.tables;
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const ev = (
      await bar<PlayEventRes>('POST', '/api/events', {
        locationId: id,
        type: 'tournament',
        name: 'Kupa',
        startsAt: t0 + 120 * 60_000,
        endsAt: t0 + 360 * 60_000,
        tableIds: tables.map((x) => x.id),
        teamForm: 'single',
        access: 'open',
      })
    ).json.event;
    await bar('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    // How results count: admins and local admins switch it, bar staff only see it; the event and its link stay.
    const link = (await bar<PlayEventRes>('POST', `/api/events/${ev.id}/invite-link`)).json.event.inviteToken;
    expect((await bar<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event).toMatchObject({ resultConfirm: 'both', canSetResultConfirm: false });
    expect((await bar('POST', `/api/events/${ev.id}/result-confirm`, { mode: 'single' })).status).toBe(403);
    expect((await boss('POST', `/api/events/${ev.id}/result-confirm`, { mode: 'nope' })).status).toBe(400);
    const switched = (await boss<PlayEventRes>('POST', `/api/events/${ev.id}/result-confirm`, { mode: 'single' })).json.event;
    expect(switched).toMatchObject({ id: ev.id, resultConfirm: 'single', canSetResultConfirm: true, inviteToken: link });
    await boss('POST', `/api/events/${ev.id}/result-confirm`, { mode: 'both' });
    const names = ['anna', 'bea', 'cili'];
    const players = [];
    for (const n of names) {
      const p = await s.player(n);
      await p('POST', `/api/events/${ev.id}/register`);
      players.push(p);
    }
    // Too early to say "I am here"; an hour before it works.
    expect((await players[0]<{ error: string }>('POST', `/api/events/${ev.id}/checkin`)).json.error).toBe('err_event_closed');
    s.tick(60 * 60_000);
    expect((await players[0]<PlayEventRes>('POST', `/api/events/${ev.id}/checkin`)).json.event.me?.checkedIn).toBe(true);
    // The bar ticks Bea; Dani turns up without signing up.
    const beaId = (await players[1]<MeRes>('GET', '/api/me')).json.user!.id;
    expect((await players[0]('POST', `/api/events/${ev.id}/participants/${beaId}/checkin`, { checkedIn: true })).status).toBe(403);
    await bar('POST', `/api/events/${ev.id}/participants/${beaId}/checkin`, { checkedIn: true });
    const dani = await s.player('dani');
    const daniId = (await dani<MeRes>('GET', '/api/me')).json.user!.id;
    const after = await bar<PlayEventRes>('POST', `/api/events/${ev.id}/participants`, { userId: daniId });
    expect(after.json.event).toMatchObject({ registered: 4, checkedIn: 3 });
    const here = after.json.event.participants!.filter((p) => p.checkedIn).map((p) => p.userId);

    // The wizard: round robin of those here.
    const body = { mode: 'round_robin', formation: 'single', playerIds: here, tableIds: tables.map((x) => x.id), settings: { goalsToWin: 5 } };
    expect((await players[0]('POST', `/api/events/${ev.id}/tournaments`, body)).status).toBe(403);
    const created = await bar<TournamentRes & { error?: string; params?: { n: number } }>('POST', `/api/events/${ev.id}/tournaments`, {
      ...body,
      playerIds: here.slice(0, 1),
    });
    expect(created.json).toMatchObject({ error: 'err_min_players', params: { n: 2 } });
    const tn = (await bar<TournamentRes>('POST', `/api/events/${ev.id}/tournaments`, body)).json.tournament;
    expect(tn.matches.length).toBe(3);
    const base = `/api/events/${ev.id}/tournaments/${tn.id}`;
    // Players follow it; only the organizer enters results (for now).
    expect((await players[0]<TournamentRes>('GET', base)).json).toMatchObject({ canManage: false, tournament: { id: tn.id } });
    const m = tn.matches.find((x) => x.tableId)!;
    expect((await players[0]('POST', `${base}/result`, { matchId: m.id, sets: [{ a: 5, b: 2 }] })).status).toBe(403);
    // A player enters their own match only; the log keeps who did it.
    const annaId = (await players[0]<MeRes>('GET', '/api/me')).json.user!.id;
    const own = tn.matches.find((x) => x.tableId && tn.participants.some((p) => p.playerIds.includes(annaId) && x.sides.some((sd) => sd.participantIds.includes(p.id))));
    const notOwn = tn.matches.find((x) => x.tableId && x.id !== own?.id);
    if (notOwn && !notOwn.sides.some((sd) => tn.participants.some((p) => p.playerIds.includes(annaId) && sd.participantIds.includes(p.id))))
      expect((await players[0]<{ error: string }>('POST', `${base}/report`, { matchId: notOwn.id, sets: [{ a: 5, b: 2 }] })).json.error).toBe(
        'err_not_your_match',
      );
    if (own) {
      const rep = await players[0]<TournamentRes & { outcome: string }>('POST', `${base}/report`, { matchId: own.id, sets: [{ a: 5, b: 1 }] });
      expect(rep.json.outcome).toBe('recorded');
      expect(rep.json.reports).toMatchObject([{ matchId: own.id, name: 'anna', staff: false }]);
      // The organizer settles it (and so it is no longer the players').
      await bar('POST', `${base}/result`, { matchId: own.id, sets: [{ a: 5, b: 1 }] });
      expect((await players[0]<{ error: string }>('POST', `${base}/report`, { matchId: own.id, sets: [{ a: 1, b: 5 }] })).json.error).toBe(
        'err_result_confirmed',
      );
    }
    expect((await bar<{ error: string }>('POST', `${base}/result`, { matchId: m.id, sets: [{ a: 3, b: 3 }] })).json.error).toBe('err_no_draw');
    const r = await bar<TournamentRes>('POST', `${base}/result`, { matchId: m.id, sets: [{ a: 5, b: 2 }] });
    expect(r.json.tournament.matches.find((x) => x.id === m.id)?.status).toBe('done');
    for (const x of r.json.tournament.matches.filter((y) => y.status === 'pending'))
      await bar('POST', `${base}/result`, { matchId: x.id, sets: [{ a: 2, b: 5 }] });
    // Light sync: the same version gets "unchanged".
    const cur = (await players[0]<TournamentRes>('GET', base)).json;
    expect((await players[0]<{ unchanged?: boolean }>('GET', `${base}?v=${cur.version}`)).json.unchanged).toBe(true);
    expect((await bar<TournamentRes>('POST', `${base}/finish`)).json.tournament.status).toBe('finished');
    expect((await players[0]<TournamentRes>('GET', `${base}?v=${cur.version}`)).json.tournament.status).toBe('finished');
    const done = (await anonGet(s, `/api/events/${ev.id}`)).event.tournaments;
    expect(done).toMatchObject([{ id: tn.id, status: 'finished' }]);
    expect(done[0].podium.map((p) => p.place)).toEqual([1, 2, 3]);

    // The archive: past events, newest first, with the podiums; drafts stay hidden.
    const draftBody = { locationId: id, type: 'other', name: 'Titok', startsAt: t0 + 180 * 60_000, endsAt: t0 + 240 * 60_000, teamForm: 'single', access: 'open' };
    const draft = (await bar<PlayEventRes>('POST', '/api/events', { ...draftBody, tableIds: [] })).json.event;
    // The archive is for logged-in users (here: a player of the tournament).
    const anon = s.client();
    const member = players[1];
    const past = async (q = '') => (await member<PlayEventSummary[]>('GET', `/api/events?past=1${q}`)).json;
    expect(await past()).toEqual([]); // not over yet
    expect((await anon<{ error: string }>('GET', '/api/events?past=1')).json.error).toBe('err_login_required');
    s.tick(5 * 60 * 60_000);
    const list = await past();
    expect(list.map((e) => e.id)).toEqual([ev.id]);
    expect(list[0].results).toEqual([{ name: tn.name, podium: done[0].podium }]);
    expect((await bar<PlayEventSummary[]>('GET', `/api/events?past=1&locationId=${id}`)).json.map((e) => e.id)).toEqual([draft.id, ev.id]);
    expect(await past(`&before=${list[0].startsAt}`)).toEqual([]);
    expect((await anon('GET', '/api/events?past=1')).status).toBe(401);
    // Once over, a visitor no longer sees it, nor its page or tournament; members do.
    expect((await anon<PlayEventSummary[]>('GET', '/api/events')).json).toEqual([]);
    expect((await anon<{ error: string }>('GET', `/api/events/${ev.id}`)).json.error).toBe('err_login_required');
    expect((await anon('GET', base)).status).toBe(401);
    expect((await member<PlayEventRes>('GET', `/api/events/${ev.id}`)).status).toBe(200);
    // Upcoming lists keep it for members for a day after it ended.
    expect((await member<PlayEventSummary[]>('GET', '/api/events')).json.map((e) => e.id)).toEqual([ev.id]);
    s.tick(25 * 60 * 60_000);
    expect((await member<PlayEventSummary[]>('GET', '/api/events')).json).toEqual([]);

    // Each player sees their own summary, and only theirs: the tournament is in it.
    const mine = (await players[0]<UserStatsRes>('GET', '/api/me/stats')).json.stats;
    expect(mine.tournaments).toMatchObject({ played: 1, list: [{ eventId: ev.id, tournamentId: tn.id, finished: true }] });
    expect(mine.matches.played).toBeGreaterThan(0);
    expect(mine.matches.won + mine.matches.lost + mine.matches.drawn).toBe(mine.matches.played);
    expect(mine.events).toEqual({ joined: 1, attended: 1 });
    // Asking for someone else's gets one's own (here: nothing).
    const outsider = await s.player('zoli');
    const theirs = (await outsider<UserStatsRes>('GET', `/api/me/stats?userId=${annaId}`)).json.stats;
    expect(theirs).toMatchObject({ matches: { played: 0 }, tournaments: { played: 0 }, events: { joined: 0 } });
    // A later period leaves it out; a bad one is refused; visitors have none.
    const later = (await players[0]<UserStatsRes>('GET', `/api/me/stats?from=${ev.endsAt + 60 * 60_000}`)).json;
    expect(later.stats.tournaments.played).toBe(0);
    expect((await players[0]('GET', '/api/me/stats?from=-1')).status).toBe(400);
    expect((await players[0]('GET', '/api/me/stats?from=abc')).status).toBe(400);
    expect((await anon('GET', '/api/me/stats')).status).toBe(401);
  });

  it('pictures: profile pictures, photos of a location and its tables', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const bar = await s.player('pult');
    const anna = await s.player('anna');
    const anon = s.client();
    type Res = { location: LocationView & { tables: Array<{ id: string; photos?: string[] }> } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'pult@x.hu', public: true })).json.location.id;
    const tableId = (await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'A1' })).json.location.tables[0].id;
    const jpeg = toBase64(makeJpeg());

    // A profile picture: for logged-in users only, without the camera's metadata.
    expect((await anna<{ error: string }>('POST', '/api/me/avatar', { data: 'bm90IGEganBlZw==' })).json.error).toBe('err_bad_image');
    const avatarId = (await anna<MeRes>('POST', '/api/me/avatar', { data: jpeg })).json.user!.avatarId!;
    expect(avatarId).toBeTruthy();
    const img = await bar<Uint8Array>('GET', `/api/img/${avatarId}`);
    expect(img.status).toBe(200);
    expect(Buffer.from(img.json).toString('latin1')).not.toContain('GPS');
    // Never taken for a page, whatever the bytes hide.
    expect(img.headers.get('content-type')).toBe('image/jpeg');
    expect(img.headers.get('x-content-type-options')).toBe('nosniff');
    expect(img.headers.get('content-security-policy')).toContain('sandbox');
    expect((await anna('GET', '/api/me')).headers.get('x-content-type-options')).toBe('nosniff');
    expect((await anon('GET', `/api/img/${avatarId}`)).status).toBe(404);
    // A new one replaces it; the old one is gone.
    const second = (await anna<MeRes>('POST', '/api/me/avatar', { data: jpeg })).json.user!.avatarId!;
    expect((await bar('GET', `/api/img/${avatarId}`)).status).toBe(404);
    expect((await anna<MeRes>('DELETE', '/api/me/avatar')).json.user!.avatarId).toBeUndefined();
    expect((await bar('GET', `/api/img/${second}`)).status).toBe(404);
    // An admin takes down an unfitting one; others may not.
    const third = (await anna<MeRes>('POST', '/api/me/avatar', { data: jpeg })).json.user!.avatarId!;
    const annaId = (await anna<MeRes>('GET', '/api/me')).json.user!.id;
    expect((await bar('DELETE', `/api/admin/users/${annaId}/avatar`)).status).toBe(403);
    expect((await boss<AdminUserView[]>('GET', '/api/admin/users?q=anna')).json[0].avatarId).toBe(third);
    expect((await boss<AdminUserView>('DELETE', `/api/admin/users/${annaId}/avatar`)).json.avatarId).toBeUndefined();
    expect((await anna<MeRes>('GET', '/api/me')).json.user!.avatarId).toBeUndefined();
    expect((await bar('GET', `/api/img/${third}`)).status).toBe(404);

    // Photos: the bar and the admins add them, players do not.
    expect((await anna('POST', `/api/locations/${id}/photos`, { data: jpeg })).status).toBe(403);
    await bar('POST', `/api/locations/${id}/photos`, { data: jpeg });
    const added = (await boss<Res>('POST', `/api/locations/${id}/photos`, { data: jpeg, tableId })).json.location;
    const [photo] = added.photos;
    const tablePhoto = added.tables[0].photos![0];
    // Logged-in users see them; visitors only learn that there are some.
    const seen = (await anna<Res>('GET', `/api/locations/${id}`)).json.location;
    expect(seen).toMatchObject({ photos: [photo], photosHidden: false, tables: [{ photos: [tablePhoto] }] });
    expect((await anna<LocationSummary[]>('GET', '/api/locations')).json[0].cover).toBe(photo);
    const hidden = (await anon<Res>('GET', `/api/locations/${id}`)).json.location;
    expect(hidden).toMatchObject({ photos: [], photosHidden: true });
    expect(hidden.tables[0].photos).toBeUndefined();
    expect((await anon('GET', `/api/img/${tablePhoto}`)).status).toBe(404);
    // Shown to everyone when the location allows it.
    expect((await anna('PATCH', `/api/locations/${id}/photos`, { photosPublic: true })).status).toBe(403);
    await bar('PATCH', `/api/locations/${id}/photos`, { photosPublic: true });
    expect((await anon<Res>('GET', `/api/locations/${id}`)).json.location.photos).toEqual([photo]);
    expect((await anon('GET', `/api/img/${tablePhoto}`)).status).toBe(200);
    // …but not once the location is hidden.
    await boss('PATCH', `/api/admin/locations/${id}`, { public: false });
    expect((await anon('GET', `/api/img/${photo}`)).status).toBe(404);
    expect((await anna('GET', `/api/img/${photo}`)).status).toBe(404);
    expect((await bar('GET', `/api/img/${photo}`)).status).toBe(200);
    await boss('PATCH', `/api/admin/locations/${id}`, { public: true });

    // A cover first; at most MAX_TABLE_PHOTOS per table; removing deletes the picture.
    const more = (await bar<Res>('POST', `/api/locations/${id}/photos`, { data: jpeg })).json.location.photos;
    expect((await bar<Res>('PATCH', `/api/locations/${id}/photos`, { cover: more[1] })).json.location.photos).toEqual([more[1], more[0]]);
    for (let i = 1; i < 4; i++) await bar('POST', `/api/locations/${id}/photos`, { data: jpeg, tableId });
    expect((await bar<{ error: string }>('POST', `/api/locations/${id}/photos`, { data: jpeg, tableId })).json.error).toBe(
      'err_too_many_photos',
    );
    const after = (await bar<Res>('DELETE', `/api/locations/${id}/photos/${tablePhoto}`)).json.location;
    expect(after.tables[0].photos).toHaveLength(3);
    expect((await anna('GET', `/api/img/${tablePhoto}`)).status).toBe(404);
  });

  it('continue with Google: new account, linking, takeover of an unverified address, refusals', async () => {
    let claims: Record<string, unknown> = {};
    let sent = new URLSearchParams();
    const google = { clientId: 'cid.apps.googleusercontent.com', clientSecret: 'shh' };
    const jwt = (c: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(c)).toString('base64url')}.sig`;
    const fetchMock = (async (url: string, init: RequestInit) => {
      expect(url).toBe('https://oauth2.googleapis.com/token');
      sent = new URLSearchParams(init.body as URLSearchParams);
      return new Response(JSON.stringify({ id_token: jwt(claims) }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    const s = setup({ google, fetch: fetchMock });
    type C = ReturnType<typeof s.client>;
    /** The whole round: the app → Google (simulated) → back. */
    async function viaGoogle(c: C, who: Record<string, unknown>, next = '/', tamper = (q: string) => q, extra = '') {
      const start = await c('GET', `/api/auth/google/start?next=${encodeURIComponent(next)}&lang=ro${extra}`);
      expect(start.status).toBe(302);
      const to = new URL(start.headers.get('location')!);
      expect(to.origin + to.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
      expect(to.searchParams.get('client_id')).toBe(google.clientId);
      expect(to.searchParams.get('redirect_uri')).toBe('https://play.test/api/auth/google/callback');
      expect(to.searchParams.get('response_mode')).toBe('form_post');
      claims = {
        iss: 'https://accounts.google.com',
        aud: google.clientId,
        exp: 4102444800,
        nonce: to.searchParams.get('nonce'),
        email_verified: true,
        ...who,
      };
      sent = new URLSearchParams();
      // Google posts its answer (from its own site: no cookies of ours); it goes on as a GET
      // with only code and state (the "scope" of https://… addresses trips firewalls).
      const posted = await s.app.request('/api/auth/google/callback', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          state: to.searchParams.get('state')!,
          iss: 'https://accounts.google.com',
          code: 'c0de',
          scope: 'email profile https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email openid',
          authuser: '0',
          prompt: 'consent',
        }).toString(),
      });
      expect(posted.status).toBe(303);
      const relay = posted.headers.get('location')!;
      expect(relay).toBe(`/api/auth/google/callback?state=${to.searchParams.get('state')}&code=c0de`);
      const back = await c('GET', tamper(relay));
      if (sent.get('code_verifier'))
        expect(createHash('sha256').update(sent.get('code_verifier')!).digest('base64url')).toBe(to.searchParams.get('code_challenge'));
      return back.headers.get('location');
    }
    const meOf = async (c: C) => (await c<MeRes>('GET', '/api/me')).json;

    // A new player: verified at once, the rules still to accept, back where they came from.
    const zoli = s.client();
    expect((await meOf(zoli)).google).toBe(true);
    expect(await viaGoogle(zoli, { sub: 'g-zoli', email: 'zoli@gmail.com', name: 'Zoli Kiss' }, '/t/abc')).toBe('/#/t/abc');
    expect((await meOf(zoli)).user).toMatchObject({ name: 'Zoli Kiss', verified: true, rulesVersion: 0, lang: 'ro' });
    expect(s.mails.filter((m) => m.to === 'zoli@gmail.com')).toEqual([]);
    // No password to log in with.
    expect((await s.client()('POST', '/api/auth/login', { email: 'zoli@gmail.com', password: '' })).status).toBe(401);
    // Again, from another phone: the same account.
    const zoli2 = s.client();
    await viaGoogle(zoli2, { sub: 'g-zoli', email: 'zoli@gmail.com', name: 'Zoli' });
    expect((await meOf(zoli2)).user!.id).toBe((await meOf(zoli)).user!.id);

    // A registered (verified) player links their Google account; the password keeps working.
    const bela = await s.player('bela');
    const belaId = (await meOf(bela)).user!.id;
    const belaG = s.client();
    await viaGoogle(belaG, { sub: 'g-bela', email: 'bela@x.hu', name: 'Béla G' });
    expect((await meOf(belaG)).user).toMatchObject({ id: belaId, name: 'bela' });
    expect((await s.client()('POST', '/api/auth/login', { email: 'bela@x.hu', password: 'jelszo123' })).status).toBe(200);
    // Another Google account with the same address cannot take it.
    expect(await viaGoogle(s.client(), { sub: 'g-other', email: 'bela@x.hu' })).toBe('/#/login?error=err_google');

    // Someone registered an address that is not theirs: the owner takes it over with Google.
    const squatter = s.client();
    await squatter('POST', '/api/auth/register', { name: 'Ál', email: 'cili@x.hu', password: 'jelszo123', ...TERMS });
    const cili = s.client();
    await viaGoogle(cili, { sub: 'g-cili', email: 'cili@x.hu', name: 'Cili' });
    expect((await meOf(cili)).user).toMatchObject({ verified: true });
    expect((await meOf(squatter)).user).toBeNull();
    expect((await s.client()('POST', '/api/auth/login', { email: 'cili@x.hu', password: 'jelszo123' })).status).toBe(401);

    // Refused: a forged state, an address Google did not check, a token for another app, a foreign next.
    const fail = '/#/login?error=err_google';
    expect(await viaGoogle(s.client(), { sub: 'g-x', email: 'x@x.hu' }, '/', (q) => q.replace(/state=[^&]+/, 'state=forged'))).toBe(fail);
    expect(await viaGoogle(s.client(), { sub: 'g-x', email: 'x@x.hu', email_verified: false })).toBe(fail);
    expect(await viaGoogle(s.client(), { sub: 'g-x', email: 'x@x.hu', aud: 'someone-else' })).toBe(fail);
    expect(await viaGoogle(s.client(), { sub: 'g-x', email: 'x@x.hu', nonce: 'replayed' })).toBe(fail);
    expect(await viaGoogle(s.client(), { sub: 'g-y', email: 'y@x.hu' }, '//evil.example')).toBe('/#/');
    // Without the cookie of the start (another browser): refused.
    expect((await s.client()('GET', '/api/auth/google/callback?code=c&state=s')).headers.get('location')).toBe(fail);
    // Cancelled at Google: back to the login, no error.
    expect((await s.client()('GET', '/api/auth/google/callback?error=access_denied')).headers.get('location')).toBe('/#/login');

    // Where a new account came from goes along through Google (PLAN.md 17); a bad token is dropped.
    const boss = await s.player('boss');
    await viaGoogle(s.client(), { sub: 'g-evi', email: 'evi@x.hu', name: 'Evi' }, '/', undefined, '&src=c');
    await viaGoogle(s.client(), { sub: 'g-bad', email: 'bad@x.hu', name: 'Bad' }, '/', undefined, '&src=x:y:z');
    const users = (await boss<AdminUserView[]>('GET', '/api/admin/users')).json;
    expect(users.find((u) => u.email === 'evi@x.hu')?.source).toEqual({ kind: 'code' });
    expect(users.find((u) => u.email === 'bad@x.hu')?.source).toBeUndefined();

    // Without the setup it is off.
    const plain = setup();
    expect((await plain.client()<MeRes>('GET', '/api/me')).json.google).toBe(false);
    expect((await plain.client()('GET', '/api/auth/google/start')).status).toBe(404);
  });

  it('soft-deleting a location: gone for everyone but the admins, and back again', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const bar = await s.player('pult');
    const anna = await s.player('anna');
    const id = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'pult@x.hu', public: true })).json.location.id;
    const qr = (await boss<AdminLocationRes>('POST', `/api/admin/locations/${id}/tables`, { name: 'A1' })).json.location.tables[0].qrToken!;
    await bar('POST', `/api/bar/${id}/open`, { open: true });
    await anna('POST', `/api/locations/${id}/intents`, { at: Date.UTC(2026, 11, 7, 18, 0), minutes: 60 });
    // Not with an event ahead.
    const ev = (
      await bar<PlayEventRes>('POST', '/api/events', {
        locationId: id,
        type: 'other',
        name: 'Est',
        startsAt: Date.UTC(2026, 11, 8, 17, 0),
        endsAt: Date.UTC(2026, 11, 8, 20, 0),
        teamForm: 'single',
        access: 'open',
        tableIds: [],
      })
    ).json.event;
    await bar('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    expect((await bar('POST', `/api/admin/locations/${id}/delete`)).status).toBe(403);
    expect((await boss<{ error: string }>('POST', `/api/admin/locations/${id}/delete`)).json.error).toBe('err_location_events');
    await bar('PATCH', `/api/events/${ev.id}`, { status: 'cancelled' });
    const del = (await boss<AdminLocationRes>('POST', `/api/admin/locations/${id}/delete`)).json;
    expect(del.deletedAt).toBeTruthy();
    expect(del.location.barOpen).toBe(false);
    expect(del.location.intents).toEqual([]);

    // Gone: lists, the page, the QR code, the bar, the bar button, the events.
    const anon = s.client();
    for (const c of [anon, anna, bar]) {
      expect((await c<LocationSummary[]>('GET', '/api/locations')).json).toEqual([]);
      expect((await c('GET', `/api/locations/${id}`)).status).toBe(404);
      expect((await c('GET', `/api/t/${qr}`)).status).toBe(404);
      expect((await c('GET', `/api/events/${ev.id}`)).status).toBe(404);
    }
    expect((await bar('GET', `/api/bar/${id}`)).status).toBe(404);
    expect((await bar<MeRes>('GET', '/api/me')).json.barOf).toEqual([]);
    expect((await boss('GET', `/api/bar/${id}`)).status).toBe(404);
    // The admins still have it, marked.
    expect((await boss<AdminLocationSummary[]>('GET', '/api/admin/locations')).json).toMatchObject([{ id, deletedAt: del.deletedAt }]);
    expect((await boss<AdminLocationRes>('GET', `/api/admin/locations/${id}`)).json.deletedAt).toBe(del.deletedAt);
    expect((await anna('GET', '/api/admin/locations')).status).toBe(403);

    // Restored: everything is back (the bar stays closed until it opens).
    const back = (await boss<AdminLocationRes>('POST', `/api/admin/locations/${id}/restore`)).json;
    expect(back.deletedAt).toBeUndefined();
    expect((await anon<LocationSummary[]>('GET', '/api/locations')).json.map((l) => l.id)).toEqual([id]);
    expect((await anna('GET', `/api/t/${qr}`)).status).toBe(200);
    expect((await bar<MeRes>('GET', '/api/me')).json.barOf).toEqual([id]);
    expect((await bar<BarRes>('GET', `/api/bar/${id}`)).json.location.barOpen).toBe(false);
  });

  it('local admins: given by an admin, they run their own location and its bar staff only', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const helga = await s.player('helga');
    const pult = await s.player('pult');
    await s.player('anna');
    const masik = await s.player('masik');
    const id = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', tables: 1 })).json.location.id;
    const other = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Másik', barEmail: 'masik@x.hu' })).json.location.id;

    // Only an admin gives it: to a registered, unbanned user who is not an admin.
    expect((await helga('POST', `/api/admin/locations/${id}/managers`, { email: 'helga@x.hu' })).status).toBe(403);
    expect((await boss<{ error: string }>('POST', `/api/admin/locations/${id}/managers`, { email: 'nincs@x.hu' })).json.error).toBe('err_manager_user');
    expect((await boss<{ error: string }>('POST', `/api/admin/locations/${id}/managers`, { email: 'boss@x.hu' })).json.error).toBe('err_manager_user');
    const given = await boss<AdminLocationRes>('POST', `/api/admin/locations/${id}/managers`, { email: 'helga@x.hu' });
    expect(given.json.managers.map((u) => u.name)).toEqual(['helga']);
    const hid = given.json.managers[0].id;
    const me = (await helga<MeRes>('GET', '/api/me')).json;
    expect(me.manageOf).toEqual([id]);
    expect(me.barOf).toEqual([id]); // they work its bar too
    expect(me.user?.role).toBe('user');

    // Their location (hidden as it is): its page, setup, tables, log, bar and events.
    expect((await helga<LocationSummary[]>('GET', '/api/locations')).json.map((l) => l.id)).toEqual([id]);
    expect((await helga('GET', `/api/admin/locations/${id}`)).status).toBe(200);
    expect((await helga<AdminLocationRes>('PATCH', `/api/admin/locations/${id}`, { public: true })).json.location.public).toBe(true);
    expect((await helga<AdminLocationRes>('POST', `/api/admin/locations/${id}/tables`, { name: 'B' })).json.location.tables).toHaveLength(2);
    expect((await helga('GET', `/api/admin/locations/${id}/events`)).status).toBe(200);
    expect((await helga('POST', `/api/bar/${id}/open`, { open: true })).status).toBe(200);
    const ev = await helga<PlayEventRes>('POST', '/api/events', {
      locationId: id,
      type: 'other',
      name: 'Est',
      startsAt: Date.UTC(2026, 11, 8, 17, 0),
      endsAt: Date.UTC(2026, 11, 8, 20, 0),
      teamForm: 'single',
      access: 'open',
      tableIds: [],
    });
    expect(ev.status).toBe(200);
    // Not someone else's location, not the admins' pages, no deleting.
    expect((await helga('GET', `/api/admin/locations/${other}`)).status).toBe(403);
    expect((await helga('PATCH', `/api/admin/locations/${other}`, { name: 'Enyém' })).status).toBe(403);
    expect((await helga('POST', `/api/admin/locations/${other}/bar-users`, { email: 'anna@x.hu' })).status).toBe(403);
    expect((await helga('GET', `/api/bar/${other}`)).status).toBe(403);
    expect((await helga('GET', '/api/admin/locations')).status).toBe(403);
    expect((await helga('GET', '/api/admin/users')).status).toBe(403);
    expect((await helga('POST', `/api/admin/locations/${id}/delete`)).status).toBe(403);
    expect((await helga('POST', `/api/admin/locations/${id}/managers`, { email: 'anna@x.hu' })).status).toBe(403);

    // Bar staff by e-mail: a bar user keeps their other bars; the last one taken makes a plain user.
    expect((await helga<{ error: string }>('POST', `/api/admin/locations/${id}/bar-users`, { email: 'boss@x.hu' })).json.error).toBe('err_bar_user');
    expect((await helga<{ error: string }>('POST', `/api/admin/locations/${id}/bar-users`, { email: 'helga@x.hu' })).status).toBe(403);
    let r = await helga<AdminLocationRes>('POST', `/api/admin/locations/${id}/bar-users`, { email: 'pult@x.hu' });
    r = await helga<AdminLocationRes>('POST', `/api/admin/locations/${id}/bar-users`, { email: 'masik@x.hu' });
    expect(r.json.barUsers.map((u) => u.name).sort()).toEqual(['masik', 'pult']);
    expect((await masik<MeRes>('GET', '/api/me')).json.barOf.sort()).toEqual([id, other].sort());
    expect((await pult<MeRes>('GET', '/api/me')).json.user?.role).toBe('bar');
    const pid = r.json.barUsers.find((u) => u.name === 'pult')!.id;
    const mid = r.json.barUsers.find((u) => u.name === 'masik')!.id;
    await helga('DELETE', `/api/admin/locations/${id}/bar-users/${pid}`);
    await helga('DELETE', `/api/admin/locations/${id}/bar-users/${mid}`);
    expect((await pult<MeRes>('GET', '/api/me')).json).toMatchObject({ barOf: [], user: { role: 'user' } });
    expect((await masik<MeRes>('GET', '/api/me')).json).toMatchObject({ barOf: [other], user: { role: 'bar' } });
    // Another local admin of the location is out of reach (an admin may still change them).
    await boss('POST', `/api/admin/locations/${id}/managers`, { email: 'anna@x.hu' });
    await boss('POST', `/api/admin/locations/${id}/bar-users`, { email: 'anna@x.hu' });
    const aid = (await boss<AdminLocationRes>('GET', `/api/admin/locations/${id}`)).json.barUsers[0].id;
    expect((await helga('DELETE', `/api/admin/locations/${id}/bar-users/${aid}`)).status).toBe(403);
    expect((await boss<AdminLocationRes>('DELETE', `/api/admin/locations/${id}/bar-users/${aid}`)).json.barUsers).toEqual([]);
    await boss('DELETE', `/api/admin/locations/${id}/managers/${aid}`);

    // A deleted location pauses it; taken back, it is gone.
    const uid = (await boss<AdminUserView[]>('GET', '/api/admin/users?q=helga')).json[0];
    expect(uid.managerOf).toEqual([id]);
    await boss('PATCH', `/api/events/${ev.json.event.id}`, { status: 'cancelled' });
    await boss('POST', `/api/admin/locations/${id}/delete`);
    expect((await helga<MeRes>('GET', '/api/me')).json.manageOf).toEqual([]);
    expect((await helga('GET', `/api/admin/locations/${id}`)).status).toBe(403);
    await boss('POST', `/api/admin/locations/${id}/restore`);
    expect((await helga<MeRes>('GET', '/api/me')).json.manageOf).toEqual([id]);
    await boss('DELETE', `/api/admin/locations/${id}/managers/${hid}`);
    expect((await helga<MeRes>('GET', '/api/me')).json).toMatchObject({ manageOf: [], barOf: [] });
    expect((await helga('GET', `/api/admin/locations/${id}`)).status).toBe(403);
    const log = (await boss<Array<{ kind: string; data?: { action?: string } }>>('GET', `/api/admin/locations/${id}/events`)).json;
    expect(log.filter((e) => e.kind === 'manager').map((e) => e.data?.action)).toEqual(expect.arrayContaining(['add', 'remove']));
  });

  it('security: an admin address is admin only once proven; limits by the real address; banned users stay quiet', async () => {
    const s = setup({ adminEmails: ['boss@x.hu', 'ghost@x.hu'] });
    // Someone registers an admin's address that has no account yet: no admin without the mail.
    const ghost = s.client();
    const me = await ghost<MeRes>('POST', '/api/auth/register', { name: 'Ghost', email: 'Ghost@x.hu', password: 'jelszo123', ...TERMS });
    expect(me.json.user).toMatchObject({ verified: false, role: 'user' });
    expect((await ghost('GET', '/api/admin/users')).status).toBe(403);
    expect((await ghost('POST', '/api/admin/locations', { name: 'Feltört' })).status).toBe(403);
    // The owner of the address verifies it: admin.
    const token = decodeURIComponent(s.mails.at(-1)!.text.match(/verify=([^\s]+)/)![1]);
    await ghost('POST', '/api/auth/verify', { token });
    expect((await ghost<MeRes>('GET', '/api/me')).json.user?.role).toBe('admin');

    // The rate limit goes by the address the proxy saw (the last X-Forwarded-For entry).
    const forgot = (xff: string) =>
      s.app.request('/api/auth/forgot', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': xff },
        body: JSON.stringify({ email: `nobody${Math.random()}@x.hu` }),
      });
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push((await forgot(`10.0.0.${i}, 192.0.2.7`)).status);
    expect(codes.slice(0, 20).every((x) => x === 200)).toBe(true);
    expect(codes.slice(20)).toEqual([429, 429]);
    expect((await forgot('192.0.2.8')).status).toBe(200);

    // Too big a body: 413, not a server error.
    const big = await s.app.request('/api/auth/forgot', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'x'.repeat(100_000) }),
    });
    expect(big.status).toBe(413);

    // A banned user cannot post table reports to the bar, nor change their name or picture.
    const boss = await s.player('boss');
    const spam = await s.player('spam');
    type Res = { location: { id: string; tables: Array<{ qrToken: string }> } };
    const loc = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location;
    const spamId = (await spam<MeRes>('GET', '/api/me')).json.user!.id;
    await boss('POST', `/api/admin/users/${spamId}/ban`, { banned: true });
    const again = s.client();
    await again('POST', '/api/auth/login', { email: 'spam@x.hu', password: 'jelszo123' });
    expect((await again('POST', `/api/t/${loc.tables[0].qrToken}/report`, { note: 'reklám' })).status).toBe(403);
    expect((await again('PATCH', '/api/me', { name: 'Új név' })).status).toBe(403);
    expect((await again('PATCH', '/api/me', { lang: 'en' })).status).toBe(200);
    expect((await again('POST', '/api/me/avatar', { data: 'AAAA' })).status).toBe(403);
    // Security headers on every answer; HEAD works like GET (monitoring).
    const h = await s.app.request('/api/health', { method: 'HEAD' });
    expect(h.status).toBe(200);
    expect(h.headers.get('x-frame-options')).toBe('DENY');
    expect(h.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(h.headers.get('strict-transport-security')).toContain('max-age=');
    expect(h.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('the legal side: terms at sign-up and later, the data export, deleting the account, the log kept 2 years', async () => {
    const s = setup();
    const anon = s.client();
    type Err = { error: string };
    // Signing up needs both boxes.
    const reg = { name: 'Xavér', email: 'x@x.hu', password: 'jelszo123' };
    expect((await anon<Err>('POST', '/api/auth/register', reg)).json.error).toBe('err_terms');
    expect((await anon<Err>('POST', '/api/auth/register', { ...reg, acceptTerms: true })).json.error).toBe('err_terms');
    expect((await anon<Err>('POST', '/api/auth/register', { ...reg, acceptTerms: true, ageOk: 'yes' })).json.error).toBe('err_terms');
    const anna = await s.player('anna');
    expect((await anna<MeRes>('GET', '/api/me')).json.user).toMatchObject({ termsVersion: TERMS_VERSION, hasPassword: true });
    // Accepting later (Google sign-ups, a new version): this version, with the age.
    expect((await anon('POST', '/api/terms/accept', { version: TERMS_VERSION, ageOk: true })).status).toBe(401);
    expect((await anna<Err>('POST', '/api/terms/accept', { version: TERMS_VERSION })).json.error).toBe('err_terms');
    expect((await anna<Err>('POST', '/api/terms/accept', { version: TERMS_VERSION + 1, ageOk: true })).json.error).toBe('err_terms');
    expect((await anna<MeRes>('POST', '/api/terms/accept', { version: TERMS_VERSION, ageOk: true })).json.user?.termsVersion).toBe(TERMS_VERSION);

    // A location, a table, an event Anna signs up for.
    const boss = await s.player('boss');
    const bar = await s.player('pult');
    type Res = { location: { id: string; tables: Array<{ id: string; qrToken: string }> } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'pult@x.hu', public: true })).json.location.id;
    const tables = (await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'A1' })).json.location.tables;
    await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'A2' });
    await bar('POST', `/api/bar/${id}/open`, { open: true });
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const ev = (
      await bar<PlayEventRes>('POST', '/api/events', {
        locationId: id, type: 'tournament', name: 'Kupa', startsAt: t0 + 30 * 86400_000, endsAt: t0 + 30 * 86400_000 + 3 * 3600_000,
        tableIds: [tables[0].id], setupMin: 30, capacity: 8, teamForm: 'single', access: 'open',
      })
    ).json.event;
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    await anna('POST', `/api/events/${ev.id}/register`);

    // The export: everything about her, as a file.
    const exp = await anna<{ account: { email: string; termsVersion: number }; events: Array<{ name: string }>; log: Array<{ kind: string }> }>('GET', '/api/me/export');
    expect(exp.status).toBe(200);
    expect(exp.headers.get('content-disposition')).toMatch(/^attachment; filename="macsok-play-\d{4}-\d\d-\d\d\.json"$/);
    expect(exp.json.account).toMatchObject({ email: 'anna@x.hu', termsVersion: TERMS_VERSION });
    expect(exp.json.events.map((e) => e.name)).toEqual(['Kupa']);
    expect(exp.json.log.map((e) => e.kind)).toContain('terms_accept');
    expect((await anon('GET', '/api/me/export')).status).toBe(401);

    // Deleting: the password first; not while a booking or a ball of hers is open.
    expect((await anna<Err>('DELETE', '/api/me', { password: 'rossz-jelszo' })).json.error).toBe('err_delete_confirm');
    expect((await anna('DELETE', '/api/me', { email: 'anna@x.hu' })).status).toBe(403);
    const booked = await anna<TableRes>('POST', `/api/t/${tables[0].qrToken}/book`, { minutes: 30, conditionOk: true });
    const code = booked.json.table.mine!.pending!.code;
    expect((await anna<Err>('DELETE', '/api/me', { password: 'jelszo123' })).json.error).toBe('err_delete_active');
    const bid = (await bar<BarRes>('GET', `/api/bar/${id}`)).json.location.tables[0].bookingId!;
    await bar('POST', `/api/bar/${id}/bookings/${bid}/approve`, { code });
    expect((await anna<Err>('DELETE', '/api/me', { password: 'jelszo123' })).json.error).toBe('err_delete_active');
    s.tick(31 * 60_000); // over, but the ball is still out
    expect((await anna<Err>('DELETE', '/api/me', { password: 'jelszo123' })).json.error).toBe('err_delete_active');
    await bar('POST', `/api/bar/${id}/bookings/${bid}/ball`, { ball: 'back' });
    expect((await anna('POST', `/api/locations/${id}/intents`, { at: s.tick(0) + 86400_000, minutes: INTENT_MINUTES[0] })).status).toBe(200);
    const gone = await anna<MeRes>('DELETE', '/api/me', { password: 'jelszo123' });
    expect(gone.status).toBe(200);
    expect(gone.json.user).toBeNull();

    // Logged out, cannot log in, the address is free again.
    expect((await anna<MeRes>('GET', '/api/me')).json.user).toBeNull();
    expect((await s.client()('POST', '/api/auth/login', { email: 'anna@x.hu', password: 'jelszo123' })).status).not.toBe(200);
    // Her name is gone from the location and the event; the log keeps the bare id.
    const doc = (await s.storage.listLocations()).find((d) => d.id === id)!;
    expect(doc.bookings.find((b) => b.id === bid)?.userName).toBe('—');
    expect(doc.intents).toEqual([]);
    const seen = (await boss<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event;
    expect(seen.participants?.map((p) => p.name)).toEqual(['—']);
    const log = await s.storage.events({ limit: 1000 });
    expect(log.map((e) => e.kind)).toContain('account_delete');
    expect(JSON.stringify(log)).not.toContain('anna@x.hu');
    expect((await anon<MeRes>('POST', '/api/auth/register', { name: 'Anna', email: 'anna@x.hu', password: 'jelszo123', ...TERMS })).status).toBe(200);

    // After two years the cron deletes the old log.
    const before = log.length;
    expect(before).toBeGreaterThan(0);
    s.tick(731 * 86400_000);
    const cron = await anon<{ purged: number }>('GET', '/api/cron?key=cron-secret-cron-secret');
    expect(cron.json.purged).toBeGreaterThanOrEqual(before);
    expect((await s.storage.events({ limit: 1000 })).every((e) => e.at > s.tick(0) - 730 * 86400_000)).toBe(true);
  });

  it('local admins: their locations, the users who have been there, barring them there only', async () => {
    const s = setup();
    type Err = { error: string };
    type Res = { location: { id: string; tables: Array<{ id: string; qrToken: string }> } };
    const boss = await s.player('boss');
    const helga = await s.player('helga');
    const pisti = await s.player('pisti');
    const zoli = await s.player('zoli');
    const anna = await s.player('anna');
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', public: true })).json.location.id;
    const qr = (await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'A1' })).json.location.tables[0].qrToken;
    const other = (await boss<Res>('POST', '/api/admin/locations', { name: 'Másik', public: true })).json.location.id;
    await boss('POST', `/api/admin/locations/${id}/managers`, { email: 'helga@x.hu' });
    await boss('POST', `/api/bar/${id}/open`, { open: true });
    expect((await helga<MeRes>('GET', '/api/me')).json.manageOf).toEqual([id]);

    // The local admin runs her location, but makes no new one and sees no app-wide user list.
    expect((await helga('PATCH', `/api/admin/locations/${id}`, { address: 'Fő tér 2' })).status).toBe(200);
    expect((await helga('POST', '/api/admin/locations', { name: 'Új' })).status).toBe(403);
    expect((await helga('GET', '/api/admin/users')).status).toBe(403);
    expect((await helga('GET', `/api/admin/locations/${other}/users`)).status).toBe(403);
    expect((await pisti('GET', `/api/admin/locations/${id}/users`)).status).toBe(403);

    // Who has been here: Pisti opened a table's QR code, Anna signed up for an event here; Zoli never came.
    await pisti('GET', `/api/t/${qr}`);
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const ev = (
      await boss<PlayEventRes>('POST', '/api/events', {
        locationId: id, type: 'tournament', name: 'Kupa', startsAt: t0 + 7 * 86400_000, endsAt: t0 + 7 * 86400_000 + 3 * 3600_000,
        tableIds: [], setupMin: 0, capacity: 8, teamForm: 'single', access: 'open',
      })
    ).json.event;
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    await anna('POST', `/api/events/${ev.id}/register`);
    type U = { id: string; name: string; email?: string; locked: boolean; bannedHere?: { note: string; byName?: string } };
    const list = (await helga<U[]>('GET', `/api/admin/locations/${id}/users`)).json;
    expect(list.map((u) => u.name).sort()).toEqual(['anna', 'pisti']);
    expect(list.every((u) => u.email === undefined)).toBe(true);
    const pistiId = list.find((u) => u.name === 'pisti')!.id;
    const zoliId = (await zoli<MeRes>('GET', '/api/me')).json.user!.id;
    const bossId = (await boss<MeRes>('GET', '/api/me')).json.user!.id;
    const helgaId = (await helga<MeRes>('GET', '/api/me')).json.user!.id;

    // Barring: only those who have been here, with a reason; not admins, not herself.
    const ban = (who: string, body: unknown) => helga<Err>('POST', `/api/admin/locations/${id}/users/${who}/ban`, body);
    expect((await ban(zoliId, { banned: true, note: 'nem járt itt' })).status).toBe(404);
    expect((await ban(pistiId, { banned: true })).json.error).toBe('err_ban_note');
    expect((await ban(pistiId, { banned: true, note: ' x ' })).json.error).toBe('err_ban_note');
    expect((await ban(bossId, { banned: true, note: 'admin' })).status).toBe(403);
    expect((await ban(helgaId, { banned: true, note: 'saját' })).status).toBe(403);
    await pisti('POST', `/api/locations/${id}/intents`, { at: s.tick(0) + 3600_000, minutes: 60 });
    expect((await ban(pistiId, { banned: true, note: 'rángatta a rudakat' })).status).toBe(200);
    const after = (await helga<U[]>('GET', `/api/admin/locations/${id}/users`)).json;
    expect(after[0]).toMatchObject({ name: 'pisti', bannedHere: { note: 'rángatta a rudakat', byName: 'helga' } });

    // Barred here: no booking, queue, plan or event here; his plan is gone. Elsewhere he plays on.
    expect((await pisti<TableRes>('GET', `/api/t/${qr}`)).json.bannedHere).toBe(true);
    expect((await anna<TableRes>('GET', `/api/t/${qr}`)).json.bannedHere).toBeUndefined();
    expect((await pisti<Err>('POST', `/api/t/${qr}/book`, { minutes: 30, conditionOk: true })).json.error).toBe('err_banned_here');
    expect((await pisti<Err>('POST', `/api/t/${qr}/queue`)).json.error).toBe('err_banned_here');
    expect((await pisti<Err>('POST', `/api/locations/${id}/intents`, { at: s.tick(0) + 3600_000, minutes: 60 })).json.error).toBe('err_banned_here');
    expect((await pisti<Err>('POST', `/api/events/${ev.id}/register`)).json.error).toBe('err_banned_here');
    expect((await boss<Err>('POST', `/api/events/${ev.id}/participants`, { userId: pistiId })).json.error).toBe('err_banned_here');
    expect((await s.storage.listLocations()).find((d) => d.id === id)!.intents).toEqual([]);
    expect((await pisti('POST', `/api/locations/${other}/intents`, { at: s.tick(0) + 3600_000, minutes: 60 })).status).toBe(200);
    expect((await pisti<MeRes>('GET', '/api/me')).json.user?.banned).toBe(false);
    // The admin sees it in the app-wide list; the log has it; his export too.
    const users = (await boss<AdminUserView[]>('GET', '/api/admin/users')).json;
    expect(users.find((u) => u.id === pistiId)!.locationBans).toEqual([{ locationId: id, locationName: 'Klub', note: 'rángatta a rudakat' }]);
    expect((await s.storage.events({ locationId: id, kinds: ['loc_ban'] })).length).toBe(1);
    const exp = (await pisti<{ current: Array<{ kind: string }> }>('GET', '/api/me/export')).json;
    expect(exp.current.map((x) => x.kind)).toEqual(expect.arrayContaining(['visit', 'location_ban']));

    // Let back: he books again.
    expect((await ban(pistiId, { banned: false })).status).toBe(200);
    expect((await pisti<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 30, conditionOk: true })).json.table.state).toBe('pending');
  });

  it('the admin user list: filtered by role or ban, sorted', async () => {
    const s = setup();
    const boss = await s.player('boss');
    s.tick(60_000);
    await s.player('pult');
    s.tick(60_000);
    await s.player('cili');
    s.tick(60_000);
    await s.player('anna');
    s.tick(60_000);
    await s.player('helga');
    type Res = { location: { id: string } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'pult@x.hu' })).json.location.id;
    await boss('POST', `/api/admin/locations/${id}/managers`, { email: 'helga@x.hu' });
    const ids = Object.fromEntries((await boss<AdminUserView[]>('GET', '/api/admin/users')).json.map((u) => [u.name, u.id]));
    await boss('POST', `/api/admin/users/${ids.cili}/ban`, { banned: true, note: 'csúnyán beszélt' });
    const names = async (qs: string) => (await boss<AdminUserView[]>('GET', `/api/admin/users?${qs}`)).json.map((u) => u.name);
    expect(await names('')).toEqual(['helga', 'anna', 'cili', 'pult', 'boss']);
    expect(await names('sort=old')).toEqual(['boss', 'pult', 'cili', 'anna', 'helga']);
    expect(await names('sort=name')).toEqual(['anna', 'boss', 'cili', 'helga', 'pult']);
    expect(await names('filter=user&sort=name')).toEqual(['anna', 'cili']);
    expect(await names('filter=bar')).toEqual(['pult']);
    expect(await names('filter=manager')).toEqual(['helga']);
    expect(await names('filter=admin')).toEqual(['boss']);
    expect(await names('filter=banned')).toEqual(['cili']);
    expect(await names('filter=user&q=ann')).toEqual(['anna']);
    expect(await names('filter=nonsense&sort=nonsense')).toEqual(['helga', 'anna', 'cili', 'pult', 'boss']);
  });

  it('feedback: logged-in users send it with pictures, only the admins see it; it goes with the account and after 2 years', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const anna = await s.player('anna');
    const bela = await s.player('bela');
    const anon = s.client();
    const jpeg = toBase64(makeJpeg());
    type Err = { error: string };

    expect((await anon('POST', '/api/feedback', { kind: 'bug', text: 'nem megy' })).status).toBe(401);
    expect((await anna<Err>('POST', '/api/feedback', { kind: 'bug', text: 'x' })).json.error).toBe('err_feedback_text');
    expect((await anna<Err>('POST', '/api/feedback', { kind: 'bug', text: 'y'.repeat(2001) })).json.error).toBe('err_feedback_text');
    expect((await anna<Err>('POST', '/api/feedback', { text: 'sok kép', images: [jpeg, jpeg, jpeg, jpeg] })).json.error).toBe('err_bad_image');
    expect((await anna<Err>('POST', '/api/feedback', { text: 'rossz kép', images: ['bm90IGEganBlZw=='] })).json.error).toBe('err_bad_image');
    const sent = await anna('POST', '/api/feedback', { kind: 'bug', text: '  A foglalás gomb nem megy  ', images: [jpeg, jpeg], page: '/t/abc', device: 'Test/1.0 · 390×844' });
    expect(sent.status).toBe(200);
    // The admins get it by email, a reply goes to the sender.
    const mail = s.mails.at(-1)!;
    expect(mail).toMatchObject({ to: 'boss@x.hu', replyTo: 'anna@x.hu' });
    expect(mail.subject).toContain('Hiba');
    expect(mail.text).toContain('A foglalás gomb nem megy');
    expect(mail.text).toContain('Képek: 2 db');
    expect(mail.text).toContain('https://play.test/#/admin/feedback');
    s.tick(1000);
    await anna('POST', '/api/feedback', { kind: 'nonsense', text: 'Jó lenne sötét mód' });

    // Only the admins list it, with who sent it; the pictures: the admins and the sender.
    expect((await anna('GET', '/api/admin/feedback')).status).toBe(403);
    const list = (await boss<AdminFeedbackView[]>('GET', '/api/admin/feedback')).json;
    expect(list.map((f) => [f.kind, f.text])).toEqual([
      ['other', 'Jó lenne sötét mód'],
      ['bug', 'A foglalás gomb nem megy'],
    ]);
    const bug = list[1];
    expect(bug).toMatchObject({ page: '/t/abc', device: 'Test/1.0 · 390×844', user: { name: 'anna', email: 'anna@x.hu' } });
    expect(bug.imageIds).toHaveLength(2);
    expect((await boss('GET', `/api/img/${bug.imageIds[0]}`)).status).toBe(200);
    expect((await anna('GET', `/api/img/${bug.imageIds[0]}`)).status).toBe(200);
    expect((await bela('GET', `/api/img/${bug.imageIds[0]}`)).status).toBe(404);
    expect((await anon('GET', `/api/img/${bug.imageIds[0]}`)).status).toBe(404);

    // Done and open again; deleted with its pictures.
    expect((await anna('PATCH', `/api/admin/feedback/${bug.id}`, { done: true })).status).toBe(403);
    await boss('PATCH', `/api/admin/feedback/${bug.id}`, { done: true });
    expect((await boss<AdminFeedbackView[]>('GET', '/api/admin/feedback')).json[1].doneAt).toBeTruthy();
    await boss('PATCH', `/api/admin/feedback/${bug.id}`, { done: false });
    expect((await boss<AdminFeedbackView[]>('GET', '/api/admin/feedback')).json[1].doneAt).toBeUndefined();
    expect((await anna('DELETE', `/api/admin/feedback/${bug.id}`)).status).toBe(403);
    await boss('DELETE', `/api/admin/feedback/${bug.id}`);
    expect((await boss<AdminFeedbackView[]>('GET', '/api/admin/feedback')).json).toHaveLength(1);
    expect(await s.storage.getImage(bug.imageIds[0])).toBeNull();

    // In the user's export; a day's limit.
    const exp = (await anna<{ feedback: Array<{ text: string }> }>('GET', '/api/me/export')).json;
    expect(exp.feedback.map((f) => f.text)).toEqual(['Jó lenne sötét mód']);
    for (let i = 0; i < 10; i++) await bela('POST', '/api/feedback', { text: `ötlet ${i}` });
    expect((await bela<Err>('POST', '/api/feedback', { text: 'még egy' })).json.error).toBe('err_too_many_feedback');
    s.tick(24 * 3600_000 + 1);
    expect((await bela('POST', '/api/feedback', { text: 'másnap' })).status).toBe(200);

    // Deleting the account takes it along, pictures too.
    s.tick(1000);
    await bela('POST', '/api/feedback', { text: 'képpel', images: [jpeg] });
    const belaImg = (await boss<AdminFeedbackView[]>('GET', '/api/admin/feedback')).json[0].imageIds[0];
    await bela('DELETE', '/api/me', { password: 'jelszo123' });
    expect((await boss<AdminFeedbackView[]>('GET', '/api/admin/feedback')).json.every((f) => f.user?.name !== 'bela')).toBe(true);
    expect(await s.storage.getImage(belaImg)).toBeNull();

    // After the retention period it goes.
    s.tick(731 * 24 * 3600_000);
    await anon('GET', '/api/cron?key=cron-secret-cron-secret');
    expect((await boss<AdminFeedbackView[]>('GET', '/api/admin/feedback')).json).toEqual([]);
  });

  it('own location: any verified user makes one, official only once an admin approves it (PLAN.md 13.)', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const pali = await s.player('pali');
    const anna = await s.player('anna');
    const anon = s.client();
    const DAY = 24 * 60 * 60_000;
    type Res = AdminLocationRes & { error?: string };
    const err = async (p: Promise<{ json: unknown }>) => ((await p).json as { error?: string }).error;

    expect((await pali<MeRes>('GET', '/api/me')).json).toMatchObject({ canCreateLocation: true });
    expect((await pali<MeRes>('GET', '/api/me')).json.ownLocationId).toBeUndefined();
    // Not verified, an admin (they have the admin form), nobody logged in: no.
    const fresh = s.client();
    await fresh('POST', '/api/auth/register', { name: 'friss', email: 'friss@x.hu', password: 'jelszo123', ...TERMS });
    expect(await err(fresh('POST', '/api/locations', { name: 'X' }))).toBe('err_not_verified');
    expect((await boss('POST', '/api/locations', { name: 'X' })).status).toBe(403);
    expect((await anon('POST', '/api/locations', { name: 'X' })).status).toBe(401);

    expect(await err(pali('POST', '/api/locations', { name: 'Pali garázs', tables: 11 }))).toBe('err_too_many_tables');
    const made = await pali<Res>('POST', '/api/locations', { name: 'Pali garázs', tables: 2 });
    expect(made.status).toBe(200);
    const id = made.json.location.id;
    expect(made.json).toMatchObject({ official: { state: 'none' }, owner: { name: 'pali' }, canDelete: true, maxTables: 10 });
    expect(made.json.location).toMatchObject({ public: false, official: false });
    expect(made.json.managers.map((u) => u.name)).toEqual(['pali']);
    expect((await pali<MeRes>('GET', '/api/me')).json).toMatchObject({ ownLocationId: id, canCreateLocation: false, manageOf: [id] });
    expect(await err(pali('POST', '/api/locations', { name: 'Még egy' }))).toBe('err_own_location_limit');
    // Hidden from others until official.
    expect((await anon<LocationSummary[]>('GET', '/api/locations')).json.map((l) => l.id)).not.toContain(id);
    expect((await anna('GET', `/api/admin/locations/${id}`)).status).toBe(403);

    // Not public, at most 10 tables.
    expect(await err(pali('PATCH', `/api/admin/locations/${id}`, { public: true }))).toBe('err_not_official');
    // No bar staff until official: the owner works the bar (an admin could still add one).
    expect(await err(pali('POST', `/api/admin/locations/${id}/bar-users`, { email: 'anna@x.hu' }))).toBe('err_bar_not_official');
    expect((await pali<MeRes>('GET', '/api/me')).json.barOf).toEqual([id]);
    for (let i = 3; i <= 10; i++) await pali('POST', `/api/admin/locations/${id}/tables`, { name: `#${i}` });
    expect(await err(pali('POST', `/api/admin/locations/${id}/tables`, { name: '#11' }))).toBe('err_too_many_tables');

    // Asking: needs an address; the admins get an email, a reply goes to the asker.
    expect(await err(pali('POST', `/api/admin/locations/${id}/official-request`, { note: 'Garázs' }))).toBe('err_official_incomplete');
    await pali('PATCH', `/api/admin/locations/${id}`, { address: 'Fő utca 1.' });
    expect((await anna('POST', `/api/admin/locations/${id}/official-request`, {})).status).toBe(403);
    const n = s.mails.length;
    const asked = await pali<Res>('POST', `/api/admin/locations/${id}/official-request`, { note: 'Csütörtökönként DYP' });
    expect(asked.json.official).toMatchObject({ state: 'pending', note: 'Csütörtökönként DYP' });
    expect(s.mails.slice(n)).toEqual([expect.objectContaining({ to: 'boss@x.hu', replyTo: 'pali@x.hu', subject: expect.stringContaining('Pali garázs') })]);
    expect(await err(pali('POST', `/api/admin/locations/${id}/official-request`, {}))).toBe('err_official_state');
    const listed = (await boss<AdminLocationSummary[]>('GET', '/api/admin/locations')).json.find((l) => l.id === id);
    expect(listed).toMatchObject({ official: 'pending', note: 'Csütörtökönként DYP', owner: { name: 'pali', email: 'pali@x.hu' } });

    // Only an admin decides; a refusal needs a reason and goes to the owner.
    expect((await pali('POST', `/api/admin/locations/${id}/official`, { decision: 'approve' })).status).toBe(403);
    expect(await err(boss('POST', `/api/admin/locations/${id}/official`, { decision: 'reject' }))).toBe('err_reason_required');
    expect(await err(boss('POST', `/api/admin/locations/${id}/official`, { decision: 'maybe' }))).toBe('err_bad_request');
    await boss('POST', `/api/admin/locations/${id}/official`, { decision: 'reject', reason: 'Kérlek, pontos címet.' });
    expect(s.mails.at(-1)).toMatchObject({ to: 'pali@x.hu', text: expect.stringContaining('Kérlek, pontos címet.') });
    const rejected = (await pali<Res>('GET', `/api/admin/locations/${id}`)).json.official;
    expect(rejected).toMatchObject({ state: 'rejected', reason: 'Kérlek, pontos címet.' });
    expect(await err(pali('POST', `/api/admin/locations/${id}/official-request`, {}))).toBe('err_official_wait');
    s.tick(DAY);
    expect((await pali<Res>('POST', `/api/admin/locations/${id}/official-request`, {})).json.official.state).toBe('pending');

    // Approved and public at once: everyone sees it, the owner may switch it.
    const ok = await boss<Res>('POST', `/api/admin/locations/${id}/official`, { decision: 'approve', public: true });
    expect(ok.json).toMatchObject({ official: { state: 'approved' }, location: { public: true, official: true } });
    expect(ok.json.maxTables).toBeUndefined();
    expect(s.mails.at(-1)).toMatchObject({ to: 'pali@x.hu' });
    expect((await anon<LocationSummary[]>('GET', '/api/locations')).json.map((l) => l.id)).toContain(id);
    expect((await pali<Res>('PATCH', `/api/admin/locations/${id}`, { public: false })).json.location.public).toBe(false);
    expect((await pali<Res>('PATCH', `/api/admin/locations/${id}`, { public: true })).json.location.public).toBe(true);
    expect((await pali('POST', `/api/admin/locations/${id}/tables`, { name: '#11' })).status).toBe(200);
    expect((await pali<Res>('POST', `/api/admin/locations/${id}/bar-users`, { email: 'anna@x.hu' })).json.barUsers.map((u) => u.name)).toEqual(['anna']);

    // A rename by the owner is shown to the admins until seen; the owner cannot delete an official one.
    await pali('PATCH', `/api/admin/locations/${id}`, { name: 'Pali Garázs Klub' });
    expect((await boss<AdminLocationSummary[]>('GET', '/api/admin/locations')).json.find((l) => l.id === id)?.changedAt).toBeDefined();
    await boss('POST', `/api/admin/locations/${id}/official`, { decision: 'ack' });
    expect((await boss<AdminLocationSummary[]>('GET', '/api/admin/locations')).json.find((l) => l.id === id)?.changedAt).toBeUndefined();
    expect((await pali<Res>('GET', `/api/admin/locations/${id}`)).json.canDelete).toBe(false);
    expect((await pali('POST', `/api/admin/locations/${id}/delete`)).status).toBe(403);

    // Revoked: hidden again; then the owner deletes it and may make a new one.
    expect(await err(boss('POST', `/api/admin/locations/${id}/official`, { decision: 'revoke' }))).toBe('err_reason_required');
    const revoked = await boss<Res>('POST', `/api/admin/locations/${id}/official`, { decision: 'revoke', reason: 'Bezárt' });
    expect(revoked.json).toMatchObject({ official: { state: 'none', reason: 'Bezárt' }, location: { public: false, official: false } });
    expect((await anon<LocationSummary[]>('GET', '/api/locations')).json.map((l) => l.id)).not.toContain(id);
    expect((await anna('POST', `/api/admin/locations/${id}/delete`)).status).toBe(403);
    expect((await pali('POST', `/api/admin/locations/${id}/delete`)).status).toBe(200);
    expect((await pali<MeRes>('GET', '/api/me')).json).toMatchObject({ canCreateLocation: true, manageOf: [] });
    const second = await pali<Res>('POST', '/api/locations', { name: 'Új garázs' });
    expect(second.json.location.tables.map((t) => t.name)).toEqual(['#1']);

    // One an admin deletes still counts: no new one.
    await boss('POST', `/api/admin/locations/${second.json.location.id}/delete`);
    expect((await pali<MeRes>('GET', '/api/me')).json).toMatchObject({ canCreateLocation: false });
    expect(await err(pali('POST', '/api/locations', { name: 'Harmadik' }))).toBe('err_own_location_limit');
    const log = (await boss<Array<{ kind: string }>>('GET', `/api/admin/locations/${id}/events`)).json.map((e) => e.kind);
    expect(log).toEqual(expect.arrayContaining(['location_create', 'location_request', 'location_reject', 'location_approve', 'location_revoke', 'location_delete']));
  });

  it('table details: sport, make, equipment, note; shown to players, set by the location staff', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const anna = await s.player('anna');
    const made = await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 });
    const id = made.json.location.id;
    const tid = made.json.location.tables[0].id;
    expect(made.json.location.tables[0].sport).toBe('foosball');
    // The make comes from the catalog; an admin adds a type at once.
    expect((await boss<{ error: string }>('PATCH', `/api/admin/locations/${id}/tables/${tid}`, { model: 'Garlando Pro Champion' })).json.error).toBe(
      'err_unknown_table_type',
    );
    await boss('POST', '/api/table-types', { brand: 'Garlando', model: 'Pro Champion' });
    const set = await boss<AdminLocationRes>('PATCH', `/api/admin/locations/${id}/tables/${tid}`, {
      model: 'Garlando Pro Champion',
      equipment: [
        { name: 'Garlando Pro labda', count: 2 },
        { name: 'Garlando New labda', count: 1 },
      ],
      note: 'A bal kapus rúd laza.',
    });
    expect(set.json.location.tables[0]).toMatchObject({ sport: 'foosball', model: 'Garlando Pro Champion', note: 'A bal kapus rúd laza.' });
    expect((await boss('PATCH', `/api/admin/locations/${id}/tables/${tid}`, { sport: 'chess' })).status).toBe(400);
    expect((await anna('PATCH', `/api/admin/locations/${id}/tables/${tid}`, { model: 'X' })).status).toBe(403);
    // Another sport takes its own catalog's makes.
    expect((await boss<{ error: string }>('POST', `/api/admin/locations/${id}/tables`, { name: 'Ping-pong', sport: 'table_tennis', model: 'Bonzini' })).json.error).toBe(
      'err_unknown_table_type',
    );
    await boss('POST', `/api/admin/locations/${id}/tables`, { name: 'Ping-pong', sport: 'table_tennis', model: 'Butterfly', equipment: [{ name: 'labda', count: 6 }] });

    // Everyone sees them, on the location and on the table's page.
    const view = (await s.client()<{ location: LocationView }>('GET', `/api/locations/${id}`)).json.location;
    expect(view.tables.map((t) => [t.name, t.sport, t.model])).toEqual([
      ['#1', 'foosball', 'Garlando Pro Champion'],
      ['Ping-pong', 'table_tennis', 'Butterfly'],
    ]);
    expect(view.tables[0].equipment).toEqual([
      { name: 'Garlando Pro labda', count: 2 },
      { name: 'Garlando New labda', count: 1 },
    ]);
    const qr = (await boss<AdminLocationRes>('GET', `/api/admin/locations/${id}`)).json.location.tables[0].qrToken;
    expect((await anna<TableRes>('GET', `/api/t/${qr}`)).json.table).toMatchObject({ model: 'Garlando Pro Champion', note: 'A bal kapus rúd laza.' });
    const listed = (await s.client()<LocationSummary[]>('GET', '/api/locations')).json.find((l) => l.id === id);
    expect(listed?.sports).toEqual([
      { sport: 'foosball', count: 1 },
      { sport: 'table_tennis', count: 1 },
    ]);
    // Cleared with empty values.
    const cleared = await boss<AdminLocationRes>('PATCH', `/api/admin/locations/${id}/tables/${tid}`, { model: '', equipment: [], note: '' });
    expect(cleared.json.location.tables[0]).not.toHaveProperty('model');
    expect(cleared.json.location.tables[0]).not.toHaveProperty('equipment');
  });

  it('table types: a local admin asks, an admin approves or rejects; the catalog is for those who set up tables', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const pali = await s.player('pali');
    const anna = await s.player('anna');
    const loc = (await pali<AdminLocationRes>('POST', '/api/locations', { name: 'Pali garázs', tables: 1 })).json.location;
    expect((await anna('GET', '/api/table-types')).status).toBe(403);
    expect((await pali<TableTypesRes>('GET', '/api/table-types')).json).toMatchObject({
      catalog: { foosball: ['Bonzini', 'Garlando', 'Leonhart', 'Tornado'], table_tennis: ['Butterfly'] },
      requests: [],
    });

    // Asking: for one's own location; the admins get an email.
    expect((await anna('POST', '/api/table-types', { brand: 'Ullrich', model: 'Sport', locationId: loc.id })).status).toBe(403);
    expect((await pali<{ error: string }>('POST', '/api/table-types', { brand: 'Garlando', locationId: loc.id })).json.error).toBe('err_type_exists');
    const n = s.mails.length;
    const asked = await pali<TableTypesRes>('POST', '/api/table-types', { brand: 'Ullrich', model: 'Sport', note: 'Régi darab', locationId: loc.id });
    expect(asked.json.requests).toMatchObject([{ sport: 'foosball', label: 'Ullrich Sport', status: 'pending', locationName: 'Pali garázs' }]);
    expect(asked.json.catalog.foosball).not.toContain('Ullrich Sport');
    expect(s.mails.slice(n)).toEqual([expect.objectContaining({ to: 'boss@x.hu', replyTo: 'pali@x.hu', subject: expect.stringContaining('Ullrich Sport') })]);
    expect((await pali<{ error: string }>('POST', '/api/table-types', { brand: 'Ullrich', model: 'Sport', locationId: loc.id })).json.error).toBe('err_type_exists');
    // Not usable until approved.
    const tid = loc.tables[0].id;
    expect((await pali<{ error: string }>('PATCH', `/api/admin/locations/${loc.id}/tables/${tid}`, { model: 'Ullrich Sport' })).json.error).toBe('err_unknown_table_type');

    // The admin sees who asked; only an admin decides.
    const all = (await boss<TableTypesRes>('GET', '/api/table-types')).json.requests;
    expect(all).toMatchObject([{ label: 'Ullrich Sport', requester: { name: 'pali', email: 'pali@x.hu' } }]);
    const id = all[0].id;
    expect((await pali('POST', `/api/admin/table-types/${id}`, { decision: 'approve' })).status).toBe(403);
    const ok = await boss<TableTypesRes>('POST', `/api/admin/table-types/${id}`, { decision: 'approve' });
    expect(ok.json.catalog.foosball).toContain('Ullrich Sport');
    expect((await pali<AdminLocationRes>('PATCH', `/api/admin/locations/${loc.id}/tables/${tid}`, { model: 'Ullrich Sport' })).json.location.tables[0].model).toBe(
      'Ullrich Sport',
    );

    // Another sport's type is asked for that sport.
    await pali('POST', '/api/table-types', { sport: 'darts', brand: 'Unicorn', locationId: loc.id });
    const darts = (await boss<TableTypesRes>('GET', '/api/table-types')).json.requests.find((x) => x.label === 'Unicorn')!;
    expect(darts.sport).toBe('darts');
    expect((await boss<TableTypesRes>('POST', `/api/admin/table-types/${darts.id}`, { decision: 'approve' })).json.catalog.darts).toEqual(['Unicorn', 'Winmau']);

    // Rejected with a reason; the asker sees it.
    await pali('POST', '/api/table-types', { brand: 'Valami', locationId: loc.id });
    const second = (await boss<TableTypesRes>('GET', '/api/table-types')).json.requests.find((x) => x.label === 'Valami')!;
    expect((await boss<{ error: string }>('POST', `/api/admin/table-types/${second.id}`, { decision: 'reject' })).json.error).toBe('err_reason_required');
    await boss('POST', `/api/admin/table-types/${second.id}`, { decision: 'reject', reason: 'Nem csocsóasztal.' });
    expect((await pali<TableTypesRes>('GET', '/api/table-types')).json.requests.find((x) => x.label === 'Valami')).toMatchObject({
      status: 'rejected',
      reason: 'Nem csocsóasztal.',
    });

    // Taken out of the catalog: the table keeps its label, the built-in ones stay.
    expect((await boss('DELETE', '/api/admin/table-types/builtin-foosball-garlando')).status).toBe(400);
    expect((await boss<TableTypesRes>('DELETE', `/api/admin/table-types/${id}`)).json.catalog.foosball).not.toContain('Ullrich Sport');
    expect((await pali<AdminLocationRes>('GET', `/api/admin/locations/${loc.id}`)).json.location.tables[0].model).toBe('Ullrich Sport');
    // …and saving the table with it again is fine.
    expect((await pali('PATCH', `/api/admin/locations/${loc.id}/tables/${tid}`, { model: 'Ullrich Sport', note: 'x' })).status).toBe(200);
  });

  it("a local admin's delete is only a soft delete: the data stays, an admin restores it", async () => {
    const s = setup();
    const boss = await s.player('boss');
    const pali = await s.player('pali');
    const loc = (await pali<AdminLocationRes>('POST', '/api/locations', { name: 'Pali garázs', tables: 2 })).json.location;
    expect((await pali('POST', `/api/admin/locations/${loc.id}/delete`)).status).toBe(200);
    const kept = (await boss<AdminLocationRes>('GET', `/api/admin/locations/${loc.id}`)).json;
    expect(kept.deletedAt).toBeDefined();
    expect(kept.location.tables).toHaveLength(2);
    expect((await pali('GET', `/api/admin/locations/${loc.id}`)).status).toBe(403);
    expect((await pali('POST', `/api/admin/locations/${loc.id}/restore`)).status).toBe(403);
    const back = await boss<AdminLocationRes>('POST', `/api/admin/locations/${loc.id}/restore`);
    expect(back.json.deletedAt).toBeUndefined();
    expect((await pali<AdminLocationRes>('GET', `/api/admin/locations/${loc.id}`)).json.location.name).toBe('Pali garázs');
  });

  it('a location by its name in the address; the tables played at, with their links', async () => {
    const s = setup();
    // One made before locations had a name in the address: gets it at the first request.
    await s.storage.createLocation({ id: 'x1', name: 'Régi', address: '', createdAt: 0, settings: { ...DEFAULT_SETTINGS }, public: true, barOpen: false, barChangedAt: 0, tables: [], bookings: [], queue: [], intents: [] });
    expect((await s.client()<LocationSummary[]>('GET', '/api/locations')).json[0].slug).toBe('regi');
    const boss = await s.player('boss');
    const anon = s.client();
    const make = async (name: string, isPublic: boolean) =>
      (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name, public: isPublic, tables: 2 })).json.location;
    const loc = await make('Csocsó Klub', true);
    const hidden = await make('Csocsó Klub', false);
    type Where = { id: string; slug: string };
    const where = (c: typeof boss, k: string) => c<Where>('GET', `/api/where/${k}`);
    expect((await where(anon, 'csocso-klub')).json).toEqual({ id: loc.id, slug: 'csocso-klub' });
    expect((await where(anon, loc.id)).json.slug).toBe('csocso-klub');
    expect((await where(anon, 'csocso-klub-2')).status).toBe(404); // not public
    expect((await where(boss, 'csocso-klub-2')).json.id).toBe(hidden.id);
    await boss('PATCH', `/api/admin/locations/${loc.id}`, { name: 'Új Klub' });
    expect((await where(anon, 'csocso-klub')).json).toEqual({ id: loc.id, slug: 'uj-klub' });

    const anna = await s.player('anna');
    const qr = loc.tables[0].qrToken!;
    await boss('POST', `/api/bar/${loc.id}/open`, { open: true });
    const asked = (await anna<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 30, conditionOk: true })).json.table.mine!.pending!;
    await boss('POST', `/api/bar/${loc.id}/confirm/${asked.token}`, { approve: true });
    s.tick(2 * 60_000);
    const top = async () => (await anna<UserStatsRes>('GET', '/api/me/stats')).json.stats.tables.top;
    expect(await top()).toMatchObject([{ tableName: '#1', sessions: 1, qrToken: qr }]);
    // The QR code is replaced: the new link is not given to those who played before.
    await boss('POST', `/api/admin/locations/${loc.id}/tables/${loc.tables[0].id}/qr`);
    s.tick(2 * 60_000);
    const after = await top();
    expect(after).toHaveLength(1);
    expect(after[0].qrToken).toBeUndefined();
  });

  it('opening hours (PLAN.md 20.): the bar follows them, a change by hand holds until the next one', async () => {
    const s = setup(); // Monday 2026-12-07 17:00 UTC, 18:00 in Budapest
    const boss = await s.player('boss');
    const anna = await s.player('anna');
    const loc = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location;
    const url = `/api/admin/locations/${loc.id}`;
    const hours = { tz: 'Europe/Budapest', auto: true, days: Array.from({ length: 7 }, (_, i) => (i === 2 ? null : { open: 10 * 60, close: 20 * 60 })) };
    expect((await boss('PATCH', url, { hours: { ...hours, days: [] } })).status).toBe(400);
    expect((await anna('PATCH', url, { hours })).status).toBe(403);
    const view = async () => (await anna<{ location: LocationView }>('GET', `/api/locations/${loc.id}`)).json.location;
    expect((await view()).hours).toBeUndefined();
    await boss('PATCH', url, { hours });
    // Set during the hours: nothing happens until the next change; open by hand.
    expect(await view()).toMatchObject({ barOpen: false, hours: { ...hours, next: { open: false, at: Date.UTC(2026, 11, 7, 19) } } });
    await boss('POST', `/api/bar/${loc.id}/open`, { open: true });
    s.tick(90 * 60_000);
    const qr = loc.tables[0].qrToken!;
    const r = (await anna<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 60, conditionOk: true })).json;
    expect(r.location.closesAt).toBe(Date.UTC(2026, 11, 7, 19));
    await boss('POST', `/api/bar/${loc.id}/confirm/${r.table.mine!.pending!.token}`, { approve: true });
    s.tick(40 * 60_000); // 20:10: closed at 20:00, the booking ended then
    expect((await view()).barOpen).toBe(false);
    const ended = (await s.storage.events({ locationId: loc.id, kinds: ['end', 'bar_close'], limit: 10 })).map((e) => [e.kind, e.by, e.at]);
    expect(ended.sort()).toEqual([['bar_close', 'system', Date.UTC(2026, 11, 7, 19)], ['end', 'system', Date.UTC(2026, 11, 7, 19)]]);
    // Opened again by hand: stays. The next day it closes, though nobody looked in between.
    await boss('POST', `/api/bar/${loc.id}/open`, { open: true });
    s.tick(60 * 60_000);
    expect((await view()).barOpen).toBe(true);
    s.tick(23 * 3600_000);
    expect((await view()).barOpen).toBe(false);
    // Wednesday closed, Thursday 10:00 opens; closed by hand at noon: not opened again that day.
    s.tick(24 * 3600_000);
    expect((await view()).barOpen).toBe(false);
    s.tick(15 * 3600_000);
    expect((await view()).barOpen).toBe(true);
    await boss('POST', `/api/bar/${loc.id}/open`, { open: false });
    s.tick(2 * 3600_000);
    expect((await view()).barOpen).toBe(false);
    // Only shown, or none at all.
    await boss('PATCH', url, { hours: { ...hours, auto: false } });
    s.tick(24 * 3600_000);
    expect((await view()).barOpen).toBe(false);
    await boss('PATCH', url, { hours: null });
    expect((await view()).hours).toBeUndefined();
  });

  it('playing together (PLAN.md 16.): joining a plan, the game for the stats, local players, confirming', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const made = await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 });
    const locId = made.json.location.id;
    const qr = made.json.location.tables[0].qrToken;
    await boss('POST', `/api/bar/${locId}/open`, { open: true });
    const anna = await s.player('anna');
    const bela = await s.player('bela');
    const cili = await s.player('cili');
    const dani = await s.player('dani');
    const anon = s.client();
    type Loc = { location: LocationView };

    // Anna plans to come; Béla and Cili would join. Not one's own, not anonymous.
    const at = Date.UTC(2026, 11, 7, 18, 0);
    const planned = await anna<Loc>('POST', `/api/locations/${locId}/intents`, { at, minutes: 60 });
    const intentId = planned.json.location.intents[0].id;
    expect((await anna<{ error: string }>('POST', `/api/locations/${locId}/intents/${intentId}/join`)).json.error).toBe('err_intent_own');
    expect((await anon('POST', `/api/locations/${locId}/intents/${intentId}/join`)).status).toBe(401);
    await bela('POST', `/api/locations/${locId}/intents/${intentId}/join`);
    const joined = await cili<Loc>('POST', `/api/locations/${locId}/intents/${intentId}/join`);
    expect(joined.json.location.intents[0]).toMatchObject({ joiners: ['bela', 'cili'], joined: true, mine: false });
    await cili('DELETE', `/api/locations/${locId}/intents/${intentId}/join`);
    expect((await anna<Loc>('GET', `/api/locations/${locId}`)).json.location.intents[0]).toMatchObject({ joiners: ['bela'], joined: false, mine: true });

    // Anna books for a DYP game; her plan's joiners come along.
    expect((await anna('POST', `/api/t/${qr}/book`, { minutes: 60, conditionOk: true, game: 'chess' })).status).toBe(400);
    const booked = await anna<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 60, conditionOk: true, game: 'dyp' });
    expect(booked.json.table.mine?.joiners).toEqual(['bela']);
    expect(booked.json.table.game).toMatchObject({ format: 'dyp', mine: true, inPlay: false });
    // Nobody joins before the ball is out.
    expect((await bela<{ error: string }>('POST', `/api/t/${qr}/game/join`)).json.error).toBe('err_no_game');
    await boss('POST', `/api/bar/${locId}/confirm/${booked.json.table.mine!.pending!.token}`, { approve: true });

    // Those at the table say "I'm in"; Anna adds a local player; only she manages the list.
    expect((await bela<TableRes>('GET', `/api/t/${qr}`)).json.table.game).toMatchObject({ booker: 'anna', joined: false, inPlay: true });
    let g = (await bela<GameRes>('POST', `/api/t/${qr}/game/join`)).json;
    expect(g.players.find((p) => p.name === 'bela')).toMatchObject({ joinedPlan: true, me: true });
    await cili('POST', `/api/t/${qr}/game/join`);
    expect((await bela('POST', `/api/t/${qr}/game/locals`, { name: 'Feri' })).status).toBe(400);
    g = (await anna<GameRes>('POST', `/api/t/${qr}/game/locals`, { name: 'Feri' })).json;
    expect(g.players.map((p) => [p.name, p.local])).toEqual([
      ['anna', false],
      ['bela', false],
      ['cili', false],
      ['Feri', true],
    ]);
    const key = (name: string) => g.players.find((p) => p.name === name)!.key;

    // A DYP game: Anna & Feri against Béla & Cili; Béla confirms.
    expect((await anna('POST', `/api/t/${qr}/game/results`, { sides: [[key('anna')], [key('bela')]], score: [10, 5] })).status).toBe(400);
    g = (await anna<GameRes>('POST', `/api/t/${qr}/game/results`, { sides: [[key('anna'), key('Feri')], [key('bela'), key('cili')]], score: [10, 6] })).json;
    expect(g.games[0]).toMatchObject({ status: 'pending', canConfirm: false, canDelete: true });
    expect((await dani('POST', `/api/games/${g.games[0].id}/confirm`, { ok: true })).status).toBe(403);
    const mine = (await bela<MyGamesRes>('GET', '/api/me/games')).json;
    expect(mine.toConfirm).toMatchObject([{ id: g.games[0].id, locationName: 'Klub', tableName: '#1', canConfirm: true }]);
    expect((await bela<GameRowView>('POST', `/api/games/${g.games[0].id}/confirm`, { ok: true })).json.status).toBe('confirmed');

    // Against the local player alone: counts at once, not as a win.
    s.tick(60_000);
    await anna('PATCH', `/api/t/${qr}/game`, { format: 'singles' });
    g = (await anna<GameRes>('POST', `/api/t/${qr}/game/results`, { sides: [[key('anna')], [key('Feri')]], score: [10, 1] })).json;
    expect(g.games[0]).toMatchObject({ status: 'final', winLoss: false });
    s.tick(60_000);
    // Cili enters one against Béla, then takes it back.
    g = (await cili<GameRes>('POST', `/api/t/${qr}/game/results`, { sides: [[key('cili')], [key('bela')]], score: [3, 10] })).json;
    expect((await bela('DELETE', `/api/games/${g.games[0].id}`)).status).toBe(400);
    expect((await cili('DELETE', `/api/games/${g.games[0].id}`)).status).toBe(200);
    // Not a player of the game: no result.
    expect((await dani('POST', `/api/t/${qr}/game/results`, { sides: [[key('anna')], [key('bela')]], score: [10, 0] })).status).toBe(403);

    // The stats: the local player's results count for nobody.
    const st = async (c: typeof anna) => (await c<UserStatsRes>('GET', '/api/me/stats')).json.stats.casual;
    expect(await st(anna)).toEqual({ played: 2, won: 1, lost: 0, drawn: 0, goalsFor: 20, goalsAgainst: 7 });
    expect(await st(bela)).toEqual({ played: 1, won: 0, lost: 1, drawn: 0, goalsFor: 6, goalsAgainst: 10 });
    expect(await st(cili)).toEqual({ played: 1, won: 0, lost: 1, drawn: 0, goalsFor: 6, goalsAgainst: 10 });

    // After 30 days the local nickname goes; a deleted account's name goes from the games.
    s.tick(31 * 24 * 60 * 60_000);
    await s.client()('GET', '/api/cron?key=cron-secret-cron-secret');
    const games = await s.storage.listGames({ userId: 'x' }).then(() => s.storage.listGames({}));
    expect(games.flatMap((x) => [...x.sides[0], ...x.sides[1]]).filter((p) => p.local).map((p) => p.name)).toEqual(['', '']);
    await bela('DELETE', '/api/me', { password: 'jelszo123' });
    const after = await s.storage.listGames({});
    expect(after.flatMap((x) => [...x.sides[0], ...x.sides[1]]).some((p) => p.name === 'bela')).toBe(false);
  });

  it('the look: kept in the account, only known ones', async () => {
    const s = setup();
    const anna = await s.player('anna');
    expect((await anna<MeRes>('GET', '/api/me')).json.user?.theme).toBeUndefined();
    expect((await anna<MeRes>('PATCH', '/api/me', { theme: 'tornado' })).json.user?.theme).toBe('tornado');
    expect((await anna('PATCH', '/api/me', { theme: 'pink' })).status).toBe(400);
    // Other changes keep it.
    expect((await anna<MeRes>('PATCH', '/api/me', { lang: 'en' })).json.user).toMatchObject({ theme: 'tornado', lang: 'en' });
    // Another device of hers gets it at login.
    const phone = s.client();
    expect((await phone<MeRes>('POST', '/api/auth/login', { email: 'anna@x.hu', password: 'jelszo123' })).json.user?.theme).toBe('tornado');
  });
  it('where new users came from (PLAN.md 17.): kept at sign-up, shown to the admins, counted', async () => {
    const s = setup();
    const boss = await s.player('boss');
    type Made = { location: { id: string; name: string; tables: Array<{ name: string; qrToken: string }> } };
    const made = (await boss<Made>('POST', '/api/admin/locations', { name: 'Klub', tables: 2 })).json.location;
    const qr = made.tables[1].qrToken;
    const reg = (name: string, source?: unknown) =>
      s.client()('POST', '/api/auth/register', { name, email: `${name}@x.hu`, password: 'jelszo123', ...TERMS, source });
    await reg('tabla', `t:${qr}`);
    await reg('kozvetlen', 'd');
    await reg('regi');
    await reg('rossz', '<script>');
    await reg('eltunt', 't:nincsilyen');
    await reg('esemeny', 'e:nincsilyen:i');
    const users = (await boss<AdminUserView[]>('GET', '/api/admin/users')).json;
    const src = (n: string) => users.find((u) => u.name === n)?.source;
    expect(src('tabla')).toEqual({ kind: 'table', locationId: made.id, locationName: 'Klub', tableName: made.tables[1].name });
    expect(src('kozvetlen')).toEqual({ kind: 'direct' });
    expect(src('regi')).toBeUndefined();
    expect(src('rossz')).toBeUndefined();
    expect(src('eltunt')).toEqual({ kind: 'table' });
    expect(src('esemeny')).toEqual({ kind: 'event', invite: true });

    const stats = (await boss<SignupStatsRes>('GET', '/api/admin/signups?days=30')).json;
    expect(stats.total).toBe(7);
    expect(Object.fromEntries(stats.kinds.map((k) => [k.kind, k.n]))).toEqual({ table: 2, event: 1, code: 0, direct: 1, unknown: 3 });
    expect(stats.locations).toEqual([{ locationId: made.id, name: 'Klub', n: 1 }]);
    s.tick(31 * 24 * 3600_000);
    expect((await boss<SignupStatsRes>('GET', '/api/admin/signups?days=30')).json.total).toBe(0);
    expect((await boss<SignupStatsRes>('GET', '/api/admin/signups')).json.total).toBe(7);
    // Only for the admins; and in the user's own export.
    const tabla = s.client();
    await tabla('POST', '/api/auth/login', { email: 'tabla@x.hu', password: 'jelszo123' });
    expect((await tabla('GET', '/api/admin/signups')).status).toBe(403);
    const exp = (await tabla<{ account: { signupSource: { kind: string } } }>('GET', '/api/me/export')).json;
    expect(exp.account.signupSource).toMatchObject({ kind: 'table', locationId: made.id });
  });
  it('announced drafts (PLAN.md 18.): interest, then signed up on publishing', async () => {
    const s = setup();
    const boss = await s.player('boss');
    type Res = { location: { id: string; tables: Array<{ id: string }> } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location.id;
    const anna = await s.player('anna');
    const bea = await s.player('bea');
    const cili = await s.player('cili');
    const anon = s.client();
    // Signed up and verified, but the house rules not accepted yet: cannot be signed up automatically.
    const dani = s.client();
    await dani('POST', '/api/auth/register', { name: 'dani', email: 'dani@x.hu', password: 'jelszo123', ...TERMS });
    await dani('POST', '/api/auth/verify', { token: decodeURIComponent(s.mails.at(-1)!.text.match(/verify=([^\s]+)/)![1]) });
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const form = { locationId: id, type: 'tournament', name: 'Kupa', startsAt: t0 + 3 * 24 * 3600_000, endsAt: t0 + 3 * 24 * 3600_000 + 4 * 3600_000, tableIds: [], setupMin: 0, capacity: 2, teamForm: 'single', access: 'open' };
    const ev = (await boss<PlayEventRes>('POST', '/api/events', form)).json.event;
    const url = `/api/events/${ev.id}`;

    // A plain draft: hidden, no interest.
    expect((await anna('POST', `${url}/interest`)).status).toBe(404);
    // Shown ahead: everyone sees it, players say they are interested.
    expect((await anna('PATCH', url, { announced: true })).status).toBe(404);
    expect((await boss<PlayEventRes>('PATCH', url, { announced: true })).json.event).toMatchObject({ status: 'draft', announced: true });
    expect((await anon<PlayEventSummary[]>('GET', '/api/events')).json).toMatchObject([{ id: ev.id, announced: true, interested: 0 }]);
    expect((await anon<PlayEventRes>('GET', url)).json.event).toMatchObject({ interestOpen: true, interestedCount: 0 });
    expect((await anon('POST', `${url}/interest`)).status).toBe(401);
    expect((await anna('POST', `${url}/register`)).json).toMatchObject({ error: 'err_event_closed' });
    for (const c of [anna, bea, dani, cili]) {
      await c('POST', `${url}/interest`);
      s.tick(1000);
    }
    await anna('POST', `${url}/interest`); // twice: once
    const seen = (await bea<PlayEventRes>('GET', url)).json.event;
    expect(seen).toMatchObject({ interestedCount: 4, myInterest: true, interested: ['anna', 'bea', 'dani', 'cili'] });
    expect((await anon<PlayEventRes>('GET', url)).json.event.interested).toBeUndefined();
    expect((await bea<PlayEventSummary[]>('GET', '/api/events')).json[0]).toMatchObject({ interested: 4, myInterest: true });
    // Changing one's mind; and back.
    expect((await cili<PlayEventRes>('DELETE', `${url}/interest`)).json.event).toMatchObject({ interestedCount: 3, myInterest: false });
    await cili('POST', `${url}/interest`);

    // Invitation only cannot be shown ahead.
    const inv = (await boss<PlayEventRes>('POST', '/api/events', { ...form, name: 'Zárt', access: 'invite' })).json.event;
    expect((await boss<{ error: string }>('PATCH', `/api/events/${inv.id}`, { announced: true })).json.error).toBe('err_event_invalid');

    // Published: the interested are signed up in order (2 places, then the waiting list); dani is
    // told to sign up himself.
    s.mails.length = 0;
    const pub = (await boss<PlayEventRes>('PATCH', url, { status: 'published' })).json.event;
    expect(pub).toMatchObject({ status: 'published', announced: false, interestedCount: 0, registered: 2, waitlist: 1 });
    const status = (c: typeof anna) => c<PlayEventRes>('GET', url).then((r) => r.json.event.me?.status);
    expect(await status(anna)).toBe('registered');
    expect(await status(bea)).toBe('registered');
    expect(await status(cili)).toBe('waitlist');
    expect(await status(dani)).toBeUndefined();
    const subj = (who: string) => s.mails.filter((m) => m.to === `${who}@x.hu`).map((m) => m.subject);
    expect(subj('anna')).toEqual(['Megnyílt, és bekerültél: Kupa – MACSOK Play']);
    expect(subj('cili')).toEqual(['Megnyílt – várólistán vagy: Kupa – MACSOK Play']);
    expect(subj('dani')).toEqual(['Megnyílt a jelentkezés: Kupa – MACSOK Play']);
    const logs = (await boss<Array<{ kind: string; data?: { auto?: boolean } }>>('GET', `/api/admin/locations/${id}/events`)).json;
    expect(logs.filter((e) => e.kind === 'event_join' && e.data?.auto)).toHaveLength(3);
    expect(logs.some((e) => e.kind === 'event_interest')).toBe(true);
    expect(logs.some((e) => e.kind === 'event_announce')).toBe(true);

    // An announced draft called off: the interested hear of it.
    const ev2 = (await boss<PlayEventRes>('POST', '/api/events', { ...form, name: 'Másik' })).json.event;
    await boss('PATCH', `/api/events/${ev2.id}`, { announced: true });
    await bea('POST', `/api/events/${ev2.id}/interest`);
    s.mails.length = 0;
    await boss('PATCH', `/api/events/${ev2.id}`, { status: 'cancelled' });
    expect(s.mails.map((m) => m.to)).toEqual(['bea@x.hu']);
  });
  it('organizers see who is not coming: left, left the waiting list, declined, taken off', async () => {
    const s = setup();
    const boss = await s.player('boss');
    type Res = { location: { id: string } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location.id;
    const [anna, bea, cili, dani, edit] = await Promise.all(['anna', 'bea', 'cili', 'dani', 'edit'].map((n) => s.player(n)));
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const form = { locationId: id, type: 'tournament', name: 'Kupa', startsAt: t0 + 2 * 24 * 3600_000, endsAt: t0 + 2 * 24 * 3600_000 + 3600_000, tableIds: [], setupMin: 0, capacity: 2, teamForm: 'single', access: 'open' };
    const ev = (await boss<PlayEventRes>('POST', '/api/events', form)).json.event;
    const url = `/api/events/${ev.id}`;
    await boss('PATCH', url, { status: 'published' });
    for (const c of [anna, bea, cili]) await c('POST', `${url}/register`);
    const ids = (await boss<PlayEventRes>('GET', url)).json.event.participants!;
    const daniId = (await dani<MeRes>('GET', '/api/me')).json.user!.id;
    await boss('POST', `${url}/invite`, { userIds: [daniId] });
    s.tick(60_000);
    await anna('DELETE', `${url}/register`); // was in
    s.tick(60_000);
    await dani('DELETE', `${url}/register`); // declined
    await edit('POST', `${url}/register`);
    await edit('DELETE', `${url}/register`); // from the waiting list
    s.tick(60_000);
    await boss('DELETE', `${url}/participants/${ids.find((p) => p.name === 'bea')!.userId}`);
    const gone = (await boss<PlayEventRes>('GET', url)).json.event.gone!;
    expect(gone.map((g) => [g.name, g.status, g.from])).toEqual([
      ['bea', 'removed', 'registered'],
      ['dani', 'left', 'invited'],
      ['edit', 'left', 'waitlist'],
      ['anna', 'left', 'registered'],
    ]);
    expect(gone.every((g) => typeof g.at === 'number')).toBe(true);
    // Not for players.
    expect((await cili<PlayEventRes>('GET', url)).json.event.gone).toBeUndefined();
  });

  it("an admin reads one user's log: only theirs, without IPs, newest first", async () => {
    const s = setup();
    const boss = await s.player('boss');
    const anna = await s.player('anna');
    s.tick(60_000);
    await s.player('bea');
    const users = (await boss<AdminUserView[]>('GET', '/api/admin/users')).json;
    const annaId = users.find((u) => u.name === 'anna')!.id;
    const url = `/api/admin/users/${annaId}/events`;
    type Row = { kind: string; at: number; userId: string; byName?: string; locationName?: string; data?: Record<string, unknown> };
    const made = (await boss<{ location: { id: string } }>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'anna@x.hu' })).json;
    expect(made.location.id).toBeTruthy();
    const log = (await boss<Row[]>('GET', url)).json;
    expect(log[0]).toMatchObject({ kind: 'role', locationName: 'Klub', byName: 'boss' });
    expect(log.map((e) => e.kind)).toEqual(expect.arrayContaining(['register', 'terms_accept', 'rules_accept']));
    expect(log.every((e) => e.userId === annaId)).toBe(true);
    expect(JSON.stringify(log)).not.toContain('"ip"');
    expect((await boss<Row[]>('GET', `${url}?limit=2`)).json).toHaveLength(2);
    expect((await anna('GET', url)).status).toBe(403);
    expect((await s.client()('GET', url)).status).toBe(401);
    expect((await boss('GET', '/api/admin/users/nincs/events')).status).toBe(404);
  });

  it("a new location's tables get the chosen sport", async () => {
    const s = setup();
    const boss = await s.player('boss');
    const anna = await s.player('anna');
    type Made = { location: { tables: Array<{ sport?: string }> } };
    const sports = (r: { json: Made }) => r.json.location.tables.map((t) => t.sport);
    expect(sports(await boss<Made>('POST', '/api/admin/locations', { name: 'Pingpong', tables: 2, sport: 'table_tennis' }))).toEqual(['table_tennis', 'table_tennis']);
    expect((await boss('POST', '/api/admin/locations', { name: 'Rossz', tables: 1, sport: 'sakk' })).status).toBe(400);
    // Several sports at once.
    const mixed = [{ sport: 'table_tennis', count: 2 }, { sport: 'foosball', count: 1 }];
    const made = await boss<Made>('POST', '/api/admin/locations', { name: 'Vegyes', sports: mixed });
    expect(sports(made)).toEqual(['table_tennis', 'table_tennis', 'foosball']);
    for (const bad of [[{ sport: 'sakk', count: 1 }], [{ sport: 'darts', count: 1.5 }], [{ sport: 'darts', count: 31 }], [null], 'darts'])
      expect((await boss('POST', '/api/admin/locations', { name: 'Rossz', sports: bad })).status).toBe(400);
    const zoli = await s.player('zoli');
    expect((await zoli<{ error: string }>('POST', '/api/locations', { name: 'Garázs', sports: [{ sport: 'darts', count: 6 }, { sport: 'foosball', count: 5 }] })).json.error).toBe('err_too_many_tables');
    expect(sports(await zoli<Made>('POST', '/api/locations', { name: 'Garázs', sports: mixed }))).toEqual(['table_tennis', 'table_tennis', 'foosball']);
    expect((await anna('POST', '/api/locations', { name: 'Anna', tables: 1, sport: 'sakk' })).status).toBe(400);
    expect(sports(await anna<Made>('POST', '/api/locations', { name: 'Anna', tables: 1, sport: 'darts' }))).toEqual(['darts']);
  });

  it('an unofficial location only has drafts (PLAN.md 13.7c): published once approved; running ones go on', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const pali = await s.player('pali');
    type Err = { error: string };
    type Res = { location: { id: string } };
    const id = (await pali<Res>('POST', '/api/locations', { name: 'Garázs', address: 'Fő utca 1', tables: 1 })).json.location.id;
    const at = Date.UTC(2026, 11, 9, 17, 0);
    const form = { locationId: id, type: 'tournament', name: 'Kupa', startsAt: at, endsAt: at + 3600_000, tableIds: [], setupMin: 0, capacity: null, teamForm: 'single', access: 'invite' };
    const ev = (await pali<PlayEventRes>('POST', '/api/events', form)).json.event;
    expect(ev.status).toBe('draft');
    const url = `/api/events/${ev.id}`;
    for (const c of [pali, boss])
      expect(await c<Err>('PATCH', url, { status: 'published' })).toMatchObject({ status: 403, json: { error: 'err_event_not_official' } });
    expect((await pali('PATCH', url, { ...form, name: 'Kupa 2' })).status).toBe(200);
    // Approved: it can be published.
    const official = (state: 'approved' | 'none') => s.storage.updateLocation(id, (d) => void (d.official = { ...d.official, state }));
    await official('approved');
    expect((await pali<PlayEventRes>('PATCH', url, { status: 'published' })).json.event.status).toBe('published');
    // Not official any more: the published one can still be edited and called off, but not reopened.
    await official('none');
    expect((await pali<PlayEventRes>('PATCH', url, { ...form, name: 'Kupa 3', status: 'published' })).json.event.name).toBe('Kupa 3');
    expect((await pali('PATCH', url, { status: 'cancelled' })).status).toBe(200);
    expect((await pali<Err>('PATCH', url, { status: 'published' })).json.error).toBe('err_event_not_official');
  });

  it('an event of several days: only at a public location, listed and holding its table to the end', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const H = 3600_000;
    type Res = { location: { id: string; tables: Array<{ id: string; qrToken: string }> } };
    const mk = async (name: string, isPublic: boolean) => (await boss<Res>('POST', '/api/admin/locations', { name, public: isPublic, tables: 1 })).json.location;
    const [open, hidden] = [await mk('Nyílt', true), await mk('Rejtett', false)];
    const at = Date.UTC(2026, 11, 8, 9, 0);
    const form = (l: Res['location']) => ({ locationId: l.id, type: 'tournament', name: 'Maraton', startsAt: at, endsAt: at + 5 * 24 * H, tableIds: [l.tables[0].id], setupMin: 0, capacity: null, teamForm: 'single', access: 'open' });
    expect((await boss<{ error: string }>('POST', '/api/events', form(hidden))).json.error).toBe('err_event_long');
    const ev = (await boss<PlayEventRes>('POST', '/api/events', form(open))).json.event;
    // Hidden since it was drafted: not published until it is public again.
    await s.storage.updateLocation(open.id, (d) => void (d.public = false));
    expect((await boss<{ error: string }>('PATCH', `/api/events/${ev.id}`, { status: 'published' })).json.error).toBe('err_event_long');
    await s.storage.updateLocation(open.id, (d) => void (d.public = true));
    expect((await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' })).status).toBe(200);
    // The fifth day, at night: still listed, the table still held.
    s.tick(at + 4.6 * 24 * H - Date.UTC(2026, 11, 7, 17, 0));
    const anon = s.client();
    expect((await anon<PlayEventSummary[]>('GET', '/api/events')).json.map((e) => e.name)).toEqual(['Maraton']);
    expect((await s.storage.getLocation(open.id))!.eventHolds).toHaveLength(1);
    // Its location cannot be deleted meanwhile.
    expect((await boss('POST', `/api/admin/locations/${open.id}/delete`)).status).toBe(400);
    s.tick(10 * H);
    expect((await anon<PlayEventSummary[]>('GET', '/api/events')).json).toEqual([]);
  });

  it('my events: signed up or waiting, published and not over', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const anna = await s.player('anna');
    const bea = await s.player('bea');
    const id = (await boss<{ location: { id: string } }>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location.id;
    const at = Date.UTC(2026, 11, 8, 17, 0);
    const form = { locationId: id, type: 'tournament', name: 'Kupa', startsAt: at, endsAt: at + 4 * 3600_000, tableIds: [], setupMin: 0, capacity: 2, teamForm: 'single', access: 'open' };
    const mk = async (more = {}) => {
      const ev = (await boss<PlayEventRes>('POST', '/api/events', { ...form, ...more })).json.event;
      await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
      return ev.id;
    };
    const mine = async (c: typeof anna) => (await c<MeRes>('GET', '/api/me')).json.myEvents;
    const later = await mk({ startsAt: at + 86400_000, endsAt: at + 90000_000 });
    const first = await mk();
    expect(await mine(anna)).toEqual([]);
    for (const c of [boss, bea, anna]) expect((await c('POST', `/api/events/${first}/register`)).status).toBe(200); // anna waits
    await anna('POST', `/api/events/${later}/register`);
    expect(await mine(anna)).toEqual([first, later]);
    expect(await mine(bea)).toEqual([first]);
    expect((await s.client()<MeRes>('GET', '/api/me')).json.myEvents).toEqual([]);
    await boss('PATCH', `/api/events/${later}`, { status: 'cancelled' });
    expect(await mine(anna)).toEqual([first]);
    s.tick(at + 4 * 3600_000 - Date.UTC(2026, 11, 7, 17, 0));
    expect(await mine(anna)).toEqual([]);
  });

  it('on now: own booking, a joined game, and every running tournament, also at one location', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const [anna, bela] = [await s.player('anna'), await s.player('bela')];
    const loc = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 2 })).json.location;
    await boss('POST', `/api/bar/${loc.id}/open`, { open: true });
    const meOf = async (c: typeof anna) => (await c<MeRes>('GET', '/api/me')).json;
    const now = async (c: typeof anna) => (await meOf(c)).myNow;
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    // The tables stay free of the event: they can be booked meanwhile.
    const ev = (await boss<PlayEventRes>('POST', '/api/events', { locationId: loc.id, type: 'tournament', name: 'Kupa', startsAt: t0 + 600_000, endsAt: t0 + 4 * 3600_000, tableIds: [], setupMin: 0, capacity: null, teamForm: 'single', access: 'open' })).json.event;
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    const players = [(await meOf(anna)).user!.id, (await meOf(bela)).user!.id];
    for (const userId of players) await boss('POST', `/api/events/${ev.id}/participants`, { userId });
    expect(await now(anna)).toEqual([]);

    // Asked for, then running; Béla joins the game.
    const qr = loc.tables[0].qrToken!;
    const booked = await anna<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 60, conditionOk: true, game: 'singles' });
    expect(await now(anna)).toMatchObject([{ kind: 'booking', qrToken: qr, pending: true }]);
    await boss('POST', `/api/bar/${loc.id}/confirm/${booked.json.table.mine!.pending!.token}`, { approve: true });
    expect(await now(bela)).toEqual([]);
    await bela('POST', `/api/t/${qr}/game/join`);
    expect(await now(bela)).toMatchObject([{ kind: 'game', qrToken: qr, pending: false, locationName: 'Klub' }]);

    // Two tournaments at once, at the same place.
    for (const name of ['A', 'B'])
      expect((await boss('POST', `/api/events/${ev.id}/tournaments`, { name, mode: 'round_robin', formation: 'single', playerIds: players, tableIds: [loc.tables[1].id], settings: { goalsToWin: 5 } })).status).toBe(200);
    expect((await now(anna)).map((x) => x.kind)).toEqual(['booking', 'tournament', 'tournament']);
    expect((await now(bela))[1]).toMatchObject({ eventId: ev.id, eventName: 'Kupa', match: { opponent: 'anna' } });
    expect(await now(boss)).toEqual([]);
    // The booking is over; the tournaments go on past the event's end, not for ever.
    s.tick(4 * 3600_000 + 1);
    expect((await now(anna)).map((x) => x.kind)).toEqual(['tournament', 'tournament']);
    s.tick(6 * 3600_000);
    expect(await now(anna)).toEqual([]);
  });

  it('the common match queue (PLAN.md 19.): one table, two tournaments, a break, the organizer moves', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const cs = [];
    for (const n of ['anna', 'bela', 'cili', 'dani']) cs.push(await s.player(n));
    const [anna, bela, cili] = cs;
    const loc = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location;
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const ev = (await boss<PlayEventRes>('POST', '/api/events', { locationId: loc.id, type: 'tournament', name: 'Kupa', startsAt: t0 + 600_000, endsAt: t0 + 4 * 3600_000, tableIds: [], setupMin: 0, capacity: null, teamForm: 'single', access: 'open' })).json.event;
    const url = `/api/events/${ev.id}`;
    await boss('PATCH', url, { status: 'published' });
    const ids: string[] = [];
    for (const c of cs) ids.push((await c<MeRes>('GET', '/api/me')).json.user!.id);
    for (const userId of ids) await boss('POST', `${url}/participants`, { userId });
    expect((await anna<{ error: string }>('POST', `${url}/break`, { minutes: 5 })).json.error).toBe('err_break_none');
    const mk = (name: string, playerIds: string[]) =>
      boss<TournamentRes>('POST', `${url}/tournaments`, { name, mode: 'round_robin', formation: 'single', playerIds, tableIds: [loc.tables[0].id], settings: { goalsToWin: 5 } });
    const one = (await mk('Egy', ids.slice(0, 2))).json.tournament.id;
    await mk('Két', ids.slice(2));
    const q = async (c: typeof anna) => (await c<PlayEventRes>('GET', url)).json.event.queue!;
    expect((await q(anna)).now.map((x) => x.tournamentName)).toEqual(['Egy']);
    expect((await q(anna)).next).toMatchObject([{ tournamentName: 'Két', position: 1, mine: false }]);
    expect((await anonGet(s, url)).event.queue).toBeUndefined();

    // Anna has to go: Cili and Dani play. She is seen as away; only organizers see whom to send.
    const r = (await anna<PlayEventRes>('POST', `${url}/break`, { minutes: 5 })).json.event.queue!;
    expect(r).toMatchObject({ plays: true, breaksLeft: 1, now: [{ tournamentName: 'Két' }], next: [{ away: ['anna'], mine: true }] });
    expect(r.people).toBeUndefined();
    expect((await q(boss)).people).toHaveLength(4);
    expect((await bela<PlayEventRes>('GET', url)).json.event.myMatch).toMatchObject({ tableName: null });
    expect((await bela('POST', `${url}/participants/${ids[2]}/break`, { minutes: 5 })).status).toBe(403);
    expect((await bela('POST', `${url}/queue`, { matchId: r.next[0].matchId, move: 'next' })).status).toBe(403);

    // Cili is sent on a break too: nobody can play. Anna's time is up: the first look puts her match on.
    expect((await boss<PlayEventRes>('POST', `${url}/participants/${ids[2]}/break`, { minutes: 15 })).json.event.queue!.now).toEqual([]);
    s.tick(5 * 60_000);
    expect((await bela<TournamentRes>('GET', `${url}/tournaments/${one}`)).json.queue!.now).toMatchObject([{ tournamentName: 'Egy', away: [] }]);
    // The other one is called although Cili is away, then "later" swaps them.
    const other = (await q(boss)).next[0].matchId;
    await boss('POST', `${url}/queue`, { matchId: other, move: 'next' });
    const swapped = await boss<PlayEventRes>('POST', `${url}/queue`, { matchId: (await q(boss)).now[0].matchId, move: 'later' });
    expect(swapped.json.event.queue!.now).toMatchObject([{ matchId: other, away: ['cili'], overdue: true }]);
    expect((await cili<PlayEventRes>('DELETE', `${url}/break`)).json.event.queue!.now[0]).toMatchObject({ away: [], overdue: false });
    expect((await boss('POST', `${url}/queue`, { matchId: other, move: 'up' })).status).toBe(400);
  });

  it('tournaments at a booking (PLAN.md 19.): the booker runs them, local players too, in no list, continued later', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const [anna, bela, cili] = [await s.player('anna'), await s.player('bela'), await s.player('cili')];
    const loc = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 2 })).json.location;
    await boss('POST', `/api/bar/${loc.id}/open`, { open: true });
    type Err = { error: string };
    type Made = { eventId: string };
    const book = async (c: typeof anna, i: number) => {
      const qr = loc.tables[i].qrToken!;
      const r = await c<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 60, conditionOk: true, game: 'singles' });
      await boss('POST', `/api/bar/${loc.id}/confirm/${r.json.table.mine!.pending!.token}`, { approve: true });
      return `/api/t/${qr}/game`;
    };
    const game = await book(anna, 0);
    await bela('POST', `${game}/join`);
    expect((await bela<Err>('POST', `${game}/cup`, {})).json.error).toBe('err_not_yours');
    expect((await anna<Err>('POST', `${game}/cup`, { resume: true })).json.error).toBe('err_cup_resume');
    const { eventId } = (await anna<Made>('POST', `${game}/cup`, {})).json;
    expect((await anna<Made>('POST', `${game}/cup`, {})).json.eventId).toBe(eventId); // once
    // Who comes later can be chosen too.
    await anna('POST', `${game}/locals`, { name: 'Feri' });
    const url = `/api/events/${eventId}`;
    const ev = (await anna<PlayEventRes>('GET', url)).json.event;
    expect(ev).toMatchObject({ canManage: true, cup: { tableName: loc.tables[0].name, active: true } });
    // Those added at the same moment are in no set order.
    const order = ['anna', 'bela', 'Feri'];
    const ordered = (x: PlayEventRes['event']) => x.participants!.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    expect(ordered(ev).map((p) => [p.name, p.checkedIn])).toEqual([['anna', true], ['bela', true], ['Feri', true]]);
    // In no list, and not for others; nothing of an event's organizer either.
    expect((await boss<PlayEventSummary[]>('GET', '/api/events')).json).toEqual([]);
    expect((await cili('GET', url)).status).toBe(404);
    expect((await s.client()('GET', url)).status).toBe(404);
    for (const [m, p] of [['PATCH', ''], ['POST', '/invite-link'], ['POST', '/participants'], ['GET', '/candidates'], ['DELETE', '/register'], ['POST', '/checkin'], ['POST', '/result-confirm']] as const)
      for (const c of [anna, boss]) expect((await c(m, `${url}${p}`, m === 'GET' ? undefined : { status: 'cancelled', mode: 'single' })).status).toBe(403);

    // The booked table only, whatever is asked for; Béla cannot start one.
    const ids = ev.participants!.map((p) => p.userId);
    const body = { name: 'Esti', mode: 'round_robin', formation: 'single', playerIds: ids, tableIds: [loc.tables[1].id], settings: { goalsToWin: 5 }, options: { seeding: 'order' } };
    expect((await bela('POST', `${url}/tournaments`, body)).status).toBe(403);
    const made = (await anna<TournamentRes>('POST', `${url}/tournaments`, body)).json;
    expect(made.tournament.tableIds).toEqual([loc.tables[0].id]);
    expect((await anna('POST', `${url}/tournaments/${made.tournament.id}/tables`, { tableIds: [loc.tables[1].id] })).status).toBe(403);
    expect((await bela<MeRes>('GET', '/api/me')).json).toMatchObject({ myEvents: [], myNow: [{ kind: 'game' }, { kind: 'tournament', name: 'Esti' }] });
    expect((await bela<GameRes>('GET', game)).json.cup).toMatchObject({ eventId, tournaments: [{ name: 'Esti', status: 'running' }] });
    // Béla's result against Feri counts at once (nobody could confirm it), against Anna it waits.
    const side = (x: { participantIds: string[] }) => made.tournament.participants.find((p) => x.participantIds.includes(p.id))!.playerIds[0];
    const of = (p: string, q: string) => made.tournament.matches.find((m) => m.sides.map(side).sort().join() === [p, q].sort().join())!;
    const report = async (id: string) =>
      (await bela<TournamentRes>('POST', `${url}/tournaments/${made.tournament.id}/report`, { matchId: id, sets: [{ a: 5, b: 2 }] })).json.tournament.matches.find((m) => m.id === id)!.status;
    expect(await report(of(ids[1], ids[2]).id)).toBe('done');
    expect(await report(of(ids[0], ids[1]).id)).toBe('pending');
    expect((await bela<UserStatsRes>('GET', '/api/me/stats')).json.stats).toMatchObject({ matches: { played: 0 }, tournaments: { played: 1 }, events: { joined: 0 } });
    // Feri has no phone: Anna gives him a break. He leaves the game, but stays in the tournament.
    expect((await anna<PlayEventRes>('POST', `${url}/participants/${ids[2]}/break`, { minutes: 5 })).json.event.queue!.breaks).toMatchObject([{ name: 'Feri' }]);
    await anna('DELETE', `${game}/players/${encodeURIComponent(ids[2])}`);
    expect(ordered((await anna<PlayEventRes>('GET', url)).json.event).map((p) => [p.name, p.checkedIn])).toEqual([['anna', true], ['bela', true], ['Feri', false]]);

    // The time is up: the tournament stays, a new one cannot be started.
    s.tick(61 * 60_000);
    expect((await anna<PlayEventRes>('GET', url)).json.event.cup!.active).toBe(false);
    expect((await anna<Err>('POST', `${url}/tournaments`, body)).json.error).toBe('err_no_game');
    expect((await bela<MeRes>('GET', '/api/me')).json.myNow).toMatchObject([{ kind: 'tournament' }]);
    // The ball is back; Anna's next booking is at the other table: she goes on with it there.
    for (const b of (await s.storage.getLocation(loc.id))!.bookings) await boss('POST', `/api/bar/${loc.id}/bookings/${b.id}/ball`, { ball: 'back' });
    const game2 = await book(anna, 1);
    expect((await anna<GameRes>('GET', game2)).json.resumable).toEqual({ eventId, names: ['Esti'] });
    expect((await anna<Made>('POST', `${game2}/cup`, { resume: true })).json.eventId).toBe(eventId);
    const again = (await anna<PlayEventRes>('GET', url)).json.event;
    expect(again.cup).toMatchObject({ tableName: loc.tables[1].name, active: true });
    expect(again.queue!.now).toMatchObject([{ tableName: loc.tables[1].name }]);
    expect((await anna<GameRes>('GET', game2)).json.resumable).toBeUndefined();
    // The location can be deleted: it is no event ahead. The nickname goes after 30 days.
    s.tick(31 * 86400_000);
    await s.client()('GET', '/api/cron?key=cron-secret-cron-secret');
    const kept = (await s.storage.getPlayEvent(eventId))!;
    expect(JSON.stringify(kept)).not.toContain('Feri');
  });
});

async function anonGet(s: { client: () => (m: string, p: string) => Promise<{ json: unknown }> }, path: string) {
  return (await s.client()('GET', path)).json as PlayEventRes;
}
