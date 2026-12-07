import { describe, expect, it } from 'vitest';
import type { BarRes, MeRes, TableRes } from '../shared/api';
import { RULES_VERSION } from '../shared/types';
import { createApp } from './app';
import type { Mail } from './mail';
import { memoryStorage } from './storage';

function setup() {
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
    now: () => clock,
  });

  /** A browser: keeps its cookies. */
  function client() {
    const jar = new Map<string, string>();
    return async function req<T = unknown>(method: string, path: string, body?: unknown): Promise<{ status: number; json: T }> {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
      const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      for (const sc of res.headers.getSetCookie()) {
        const [kv] = sc.split(';');
        const [k, ...v] = kv.split('=');
        if (/Max-Age=0/.test(sc)) jar.delete(k);
        else jar.set(k, v.join('='));
      }
      return { status: res.status, json: (await res.json()) as T };
    };
  }

  async function player(name: string) {
    const c = client();
    await c('POST', '/api/auth/register', { name, email: `${name}@x.hu`, password: 'jelszo123' });
    const token = decodeURIComponent(mails.at(-1)!.text.match(/verify=([^\s]+)/)![1]);
    await c('POST', '/api/auth/verify', { token });
    await c('POST', '/api/rules/accept', { version: RULES_VERSION });
    return c;
  }

  return { app, mails, client, player, tick: (ms: number) => (clock += ms) };
}

describe('API', () => {
  it('a whole evening: setup, bar, booking, ball, queue', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const me = await boss<MeRes>('GET', '/api/me');
    expect(me.json.user?.superadmin).toBe(true);

    const loc = await boss<{ location: { id: string } }>('POST', '/api/admin/locations', { name: 'Klub' });
    const locId = loc.json.location.id;
    const withTable = await boss<{ location: { tables: Array<{ id: string; qrToken: string }> } }>(
      'POST',
      `/api/admin/locations/${locId}/tables`,
      { name: 'Asztal 1' },
    );
    const qr = withTable.json.location.tables[0].qrToken;
    const key = (await boss<{ key: string }>('POST', `/api/admin/locations/${locId}/bar-key`)).json.key;

    // The bar device logs in with the shared key and opens.
    const bar = s.client();
    expect((await bar('POST', '/api/bar/login', { locationId: locId, key: 'wrong' })).status).toBe(403);
    expect((await bar('POST', '/api/bar/login', { locationId: locId, key })).status).toBe(200);

    const anna = await s.player('anna');
    expect((await anna<{ error: string }>('POST', `/api/t/${qr}/book`, { minutes: 30, conditionOk: true })).json.error).toBe(
      'err_bar_closed',
    );
    await bar('POST', `/api/bar/${locId}/open`, { open: true });

    // Anonymous visitors see the state.
    const anon = s.client();
    expect((await anon<TableRes>('GET', `/api/t/${qr}`)).json.table.state).toBe('free');

    const booked = await anna<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 30, conditionOk: true });
    expect(booked.json.table.mine?.endsAt).toBeGreaterThan(0);

    // The bar hands out the ball.
    let barView = (await bar<BarRes>('GET', `/api/bar/${locId}`)).json;
    const bookingId = barView.location.tables[0].bookingId!;
    expect(barView.location.tables[0].player).toBe('anna');
    barView = (await bar<BarRes>('POST', `/api/bar/${locId}/bookings/${bookingId}/ball`, { ball: 'out' })).json;
    expect(barView.ballsOut).toHaveLength(1);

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
    expect(belaBook.json.table.mine).toBeTruthy();

    // Anna's ball is overdue after the grace time: no new booking for her.
    s.tick(20 * 60_000);
    const annaMe = (await anna<MeRes>('GET', '/api/me')).json;
    expect(annaMe.activity?.overdueBalls).toBe(1);
    await bar('POST', `/api/bar/${locId}/bookings/${bookingId}/ball`, { ball: 'back' });
    expect((await anna<MeRes>('GET', '/api/me')).json.activity?.overdueBalls).toBe(0);

    // The log has it all, and the report shows at the bar.
    const events = (await boss<Array<{ kind: string }>>('GET', `/api/admin/locations/${locId}/events`)).json.map((e) => e.kind);
    expect(events).toEqual(expect.arrayContaining(['book', 'ball_out', 'ball_back', 'queue_join', 'report', 'bar_open']));
    barView = (await bar<BarRes>('GET', `/api/bar/${locId}`)).json;
    expect(barView.reports[0].note).toBe('laza rúd');

    // Others cannot reach the bar or admin.
    expect((await anna('GET', `/api/bar/${locId}`)).status).toBe(403);
    expect((await anna('GET', `/api/admin/locations/${locId}`)).status).toBe(403);
    expect((await anon('GET', `/api/bar/${locId}`)).status).toBe(403);

    // A new bar key logs the old device out.
    await boss('POST', `/api/admin/locations/${locId}/bar-key`);
    expect((await bar('GET', `/api/bar/${locId}`)).status).toBe(403);
  });

  it('needs verification and the rules before booking; refuses non-JSON posts', async () => {
    const s = setup();
    const c = s.client();
    await c('POST', '/api/auth/register', { name: 'Kati', email: 'kati@x.hu', password: 'jelszo123' });
    expect((await c<MeRes>('GET', '/api/me')).json.user?.verified).toBe(false);
    expect((await c('POST', '/api/auth/register', { name: 'Kati2', email: 'KATI@x.hu', password: 'jelszo123' })).status).toBe(409);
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
});
