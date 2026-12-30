import { describe, expect, it, vi } from 'vitest';
import type { AdminLocationRes, BarRes, MeRes, PlayEventRes, TableRes, TournamentRes } from '../../shared/api';
import { setup } from '../api/setup';
import { settle } from '../helpers/testDb';
import { pushService } from '../helpers/push';

const MIN = 60_000;

async function place() {
  const service = pushService();
  const timers: Array<() => void> = [];
  const s = setup({ push: service.transport, every: (_ms, fn) => void timers.push(fn) });
  const boss = await s.player('boss');
  const anna = await s.player('anna');
  const bela = await s.player('bela');
  const { location } = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json;
  await boss('POST', `/api/bar/${location.id}/open`, { open: true });
  const id = location.id;
  const qr = location.tables[0].qrToken;
  const take = async (c: typeof anna) => {
    const r = (await c<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 30, conditionOk: true })).json.table.mine!.pending!;
    expect((await boss('POST', `/api/bar/${id}/confirm/${r.token}`, { approve: true })).status).toBe(200);
  };
  /** What came since the last look. */
  const came = async (n: number) => {
    await vi.waitFor(() => expect(service.sent.length).toBeGreaterThanOrEqual(n));
    await settle();
    return service.sent.splice(0);
  };
  const tick = () => timers.forEach((f) => f());
  return { ...s, service, boss, anna, bela, id, qr, table: location.tables[0], take, came, tickTimer: tick };
}

describe('notifications', () => {
  it('turning on and off; what is not a browser is refused', async () => {
    const p = await place();
    expect((await p.client()('POST', '/api/me/push', p.service.browser('x'))).status).toBe(401);
    expect((await p.anna('POST', '/api/me/push', { ...p.service.browser('x'), endpoint: 'https://127.0.0.1/send/x' })).status).toBe(400);
    expect((await p.anna('POST', '/api/me/push', { endpoint: 'https://fcm.googleapis.com/send/x', keys: { p256dh: 'a', auth: 'b' } })).status).toBe(400);
    expect((await p.anna<{ key: string }>('GET', '/api/push/key')).json.key).toHaveLength(87);
    const phone = p.service.browser('anna-1');
    await p.anna('POST', '/api/me/push', phone);
    await p.anna('POST', '/api/me/push', phone);
    expect(await p.came(1)).toMatchObject([{ to: 'anna-1', title: 'Értesítések bekapcsolva' }]);
    // At most five devices: the oldest goes.
    for (let i = 2; i <= 6; i++) await p.anna('POST', '/api/me/push', p.service.browser(`anna-${i}`));
    const me = (await p.anna<MeRes>('GET', '/api/me')).json.user!;
    const devices = async () => (await p.storage.getUser(me.id))!.pushDevices!.map((d) => d.endpoint.split('/').pop());
    expect(await devices()).toEqual(['anna-2', 'anna-3', 'anna-4', 'anna-5', 'anna-6']);
    await p.anna('DELETE', '/api/me/push', { endpoint: 'https://fcm.googleapis.com/fcm/send/anna-3' });
    expect(await devices()).toEqual(['anna-2', 'anna-4', 'anna-5', 'anna-6']);
    // Nothing of it leaks into the user's own data sent to the page.
    expect(JSON.stringify(me)).not.toContain('fcm');
  });

  it('a booking about to end, then the next one’s turn: each told once', async () => {
    const p = await place();
    await p.anna('POST', '/api/me/push', p.service.browser('anna'));
    await p.bela('POST', '/api/me/push', p.service.browser('bela'));
    await p.came(2);
    await p.take(p.anna);
    await p.bela('POST', `/api/t/${p.qr}/queue`);
    p.tick(24 * MIN);
    p.tickTimer();
    p.tick(MIN);
    p.tickTimer();
    const [end, ...rest] = await p.came(1);
    expect(rest).toEqual([]);
    expect(end).toMatchObject({ to: 'anna', title: `Mindjárt lejár: ${p.table.name}`, url: `/?t=${p.qr}`, ttl: 300 });
    expect(end.body).toMatch(/19:30-kor.*labdát/);
    p.tick(MIN);
    p.tickTimer();
    await p.anna('GET', '/api/me');
    // The time runs out with nobody looking: the server's timer sees it.
    p.tick(4 * MIN);
    p.tickTimer();
    const turn = await p.came(1);
    expect(turn).toMatchObject([{ to: 'bela', title: `Te jössz: ${p.table.name}`, url: `/?t=${p.qr}` }]);
    // "Still here" is no new turn.
    await p.bela('POST', `/api/t/${p.qr}/queue`);
    p.tick(MIN);
    p.tickTimer();
    expect(await p.came(0)).toEqual([]);
  });

  it('an event takes the table before the booking’s end: the player is told the new end', async () => {
    const p = await place();
    await p.anna('POST', '/api/me/push', p.service.browser('anna'));
    await p.came(1);
    await p.take(p.anna);
    const startsAt = Date.UTC(2026, 11, 7, 17, 20);
    const body = { locationId: p.id, type: 'other', name: 'Kupa', startsAt, endsAt: startsAt + 60 * MIN, tableIds: [p.table.id], setupMin: 0, teamForm: 'single', access: 'open' };
    const { event } = (await p.boss<PlayEventRes>('POST', '/api/events', body)).json;
    await p.boss('PATCH', `/api/events/${event.id}`, { status: 'published' });
    const sent = await p.came(1);
    expect(sent).toMatchObject([{ to: 'anna', title: `Hamarabb véget ér: ${p.table.name}`, url: `/?t=${p.qr}` }]);
    expect(sent[0].body).toContain('19:20');
    // Said once: the next change of the event is no news.
    await p.boss('PATCH', `/api/events/${event.id}`, { ...body, name: 'Nagy kupa' });
    expect(await p.came(0)).toEqual([]);
  });

  it('a time in it is that of the clock at the location', async () => {
    const p = await place();
    await p.boss('PATCH', `/api/admin/locations/${p.id}`, { hours: { days: Array(7).fill({ open: 0, close: 0 }), tz: 'Europe/London', auto: false } });
    await p.anna('POST', '/api/me/push', p.service.browser('anna'));
    await p.came(1);
    await p.take(p.anna);
    p.tick(25 * MIN);
    p.tickTimer();
    expect((await p.came(1))[0].body).toContain('17:30');
  });

  it('at a table tennis table it is the equipment to take back', async () => {
    const p = await place();
    await p.boss('PATCH', `/api/admin/locations/${p.id}/tables/${p.table.id}`, { sport: 'table_tennis' });
    await p.anna('POST', '/api/me/push', p.service.browser('anna'));
    await p.came(1);
    await p.take(p.anna);
    expect((await p.boss<BarRes>('GET', `/api/bar/${p.id}`)).json.ballsOut).toMatchObject([{ sport: 'table_tennis' }]);
    p.tick(25 * MIN);
    p.tickTimer();
    expect((await p.came(1))[0].body).toContain('a felszerelést');
  });

  it('a table given back early is offered at once; a dead or logged-out device gets nothing', async () => {
    const p = await place();
    await p.bela('POST', '/api/me/push', p.service.browser('bela'));
    await p.bela('POST', '/api/me/push', p.service.browser('old'));
    await p.came(2);
    p.service.gone.add('old');
    await p.take(p.anna);
    await p.bela('POST', `/api/t/${p.qr}/queue`);
    await p.anna('POST', `/api/t/${p.qr}/end`);
    expect((await p.came(1)).map((m) => m.to)).toEqual(['bela']);
    const id = (await p.bela<MeRes>('GET', '/api/me')).json.user!.id;
    expect((await p.storage.getUser(id))!.pushDevices).toHaveLength(1);
    // Logged out everywhere (a new password): not to the devices from before.
    await p.storage.updateUser(id, (u) => ({ ...u, sessionVersion: u.sessionVersion + 1 }));
    await p.boss('POST', `/api/bar/${p.id}/tables/${p.table.id}/lock`, { reason: 'other' });
    expect(await p.came(0)).toEqual([]);
  });

  it('a match called to a table, and an event called off', async () => {
    const p = await place();
    const startsAt = Date.UTC(2026, 11, 7, 17, 0) + 30 * MIN;
    const { event } = (
      await p.boss<PlayEventRes>('POST', '/api/events', {
        locationId: p.id, type: 'tournament', name: 'Kupa', startsAt, endsAt: startsAt + 180 * MIN, tableIds: [p.table.id], teamForm: 'single', access: 'open',
      })
    ).json;
    await p.boss('PATCH', `/api/events/${event.id}`, { status: 'published' });
    const ids: string[] = [];
    for (const [name, c] of [['anna', p.anna], ['bela', p.bela]] as const) {
      await c('POST', '/api/me/push', p.service.browser(name));
      await c('POST', `/api/events/${event.id}/register`);
      ids.push((await c<MeRes>('GET', '/api/me')).json.user!.id);
    }
    // Their own sign-up is not told to them: only the two greetings came.
    expect((await p.came(2)).map((m) => m.tag)).toEqual(['on', 'on']);
    const t = await p.boss<TournamentRes & { error?: string }>('POST', `/api/events/${event.id}/tournaments`, {
      name: 'Kupa', mode: 'round_robin', formation: 'single', playerIds: ids, tableIds: [p.table.id],
      settings: { goalsToWin: 7, winningSets: 1, scoring: 'goals', allowDraw: false, pointsPerWin: 2, pointsPerDraw: 1 },
      options: { seeding: 'order', groups: 1, doubleRound: false, thirdPlace: false, lives: 3 },
    });
    expect(t.json.error).toBeUndefined();
    const called = await p.came(2);
    expect(called.map((m) => m.to).sort()).toEqual(['anna', 'bela']);
    expect(called[0]).toMatchObject({ title: `A meccsed következik: ${p.table.name}`, url: `/#/e/${event.id}/t/${t.json.tournament.id}` });
    expect(called[0].body).toContain('anna');
    await p.boss('PATCH', `/api/events/${event.id}`, { status: 'cancelled' });
    expect((await p.came(2))[0]).toMatchObject({ title: 'Elmarad: Kupa', url: `/?e=${event.id}` });
  });
});
