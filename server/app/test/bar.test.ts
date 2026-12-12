// The bar: an evening, the requests, the opening hours.
import { describe, expect, it } from 'vitest';
import type { AdminLocationRes, BarRes, ConfirmView, LocationView, MeRes, TableRes } from '../../../shared/api';
import { setup } from './setup';

describe('API: bar', () => {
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
});
