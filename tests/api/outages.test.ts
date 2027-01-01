// When something outside does not answer: what the user did is done all the same, the failure is
// written to the server's log, and nothing is a 500.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pushService } from '../helpers/push';
import { aUser } from '../helpers/docs';
import { requestOf } from './endpoints';
import { T, type World, world } from './world';

let errors: ReturnType<typeof vi.spyOn>;
beforeEach(() => void (errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)));
afterEach(() => vi.restoreAllMocks());
const said = () => errors.mock.calls.map((c: unknown[]) => c.map(String).join(' ')).join('\n');

describe('the mail server is away', () => {
  for (const name of [
    'POST /api/auth/register',
    'POST /api/auth/forgot',
    'POST /api/feedback',
    'POST /api/admin/locations/:id/official-request',
    'POST /api/admin/locations/:id/official',
    'POST /api/table-types',
    'POST /api/events/:id/register',
    'POST /api/events/:id/invite',
    'POST /api/events/:id/delete',
  ])
    it(name, async () => {
      const w = await world('manager');
      w.failing.mail = true;
      const { method, path, body } = await requestOf(name, w);
      const who = name.endsWith('/official') ? 'admin' : 'manager';
      expect((await w.as(who, method, path, body)).status).toBe(200);
      expect(said()).toContain('the mail server is away');
      expect(w.mails).toEqual([]);
    });

  it('the hourly round goes on, and does not remind again', async () => {
    const w = await world('guest');
    w.failing.mail = true;
    const first = (await w.cron()).json;
    expect(first).toMatchObject({ ok: true });
    expect(first.reminded).toBeGreaterThan(0);
    w.failing.mail = false;
    expect((await w.cron()).json.reminded).toBe(0);
  });
});

describe('the mail server is away for a while', () => {
  const MIN = 60_000;
  const away = () => Object.assign(new Error('connect ECONNREFUSED'), { code: 'ESOCKET' });
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => void vi.useRealTimers());

  /** A mail server that fails until the test says otherwise; `tries`: to whom, in order. */
  async function start(error: () => Error = away) {
    const server = { down: true, tries: [] as string[], sent: [] as string[] };
    const w = await world('manager', {
      mailer: async (m) => {
        server.tries.push(m.to);
        if (server.down) throw error();
        server.sent.push(m.to);
      },
    });
    const problems = async () => (await w.storage.events({ kinds: ['problem'] })).map((e) => e.data?.at);
    return { w, server, problems };
  }

  for (const name of ['POST /api/auth/register', 'POST /api/auth/forgot', 'POST /api/events/:id/delete'])
    it(`${name}: the mail goes a minute later, once, and is no problem to tell about`, async () => {
      const { w, server, problems } = await start();
      const { method, path, body } = await requestOf(name, w);
      expect((await w.as('manager', method, path, body)).status).toBe(200);
      await vi.waitFor(() => expect(said()).toContain('tried again in 1 min'));
      const people = [...server.tries];
      server.down = false;
      await vi.advanceTimersByTimeAsync(MIN - 10_000); // not to the last moment: waitFor moves this clock a little too
      expect(server.sent).toEqual([]);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(server.sent.sort()).toEqual(people.sort());
      await vi.advanceTimersByTimeAsync(60 * MIN);
      expect(server.tries).toHaveLength(2 * people.length);
      expect(await problems()).toEqual([]);
    });

  it('it stays away: tried after 1, 5 and 20 minutes more, then given up and kept as a problem', async () => {
    const { w, server, problems } = await start();
    const { email } = (await w.storage.getUser('mate'))!;
    await w.as('guest', 'POST', '/api/auth/forgot', { email });
    await vi.waitFor(() => expect(server.tries).toHaveLength(1));
    for (const [minutes, tries] of [[1, 2], [5, 3], [19, 3]]) {
      await vi.advanceTimersByTimeAsync(minutes * MIN);
      expect(server.tries).toHaveLength(tries);
      expect(await problems()).toEqual([]);
    }
    await vi.advanceTimersByTimeAsync(MIN);
    expect(server.tries).toHaveLength(4);
    expect(await problems()).toEqual(['mail failed']);
    await vi.advanceTimersByTimeAsync(600 * MIN);
    expect(server.tries).toHaveLength(4);
  });

  it('a mail refused for good is not tried again', async () => {
    const { w, server, problems } = await start(() => Object.assign(new Error('no such mailbox'), { code: 'EENVELOPE', responseCode: 550 }));
    const { email } = (await w.storage.getUser('mate'))!;
    await w.as('guest', 'POST', '/api/auth/forgot', { email });
    await vi.waitFor(async () => expect(await problems()).toEqual(['mail failed']));
    await vi.advanceTimersByTimeAsync(600 * MIN);
    expect(server.tries).toEqual([email]);
  });

  it('the daily mail about the problems waits for the next round instead', async () => {
    const { w, server } = await start();
    await w.storage.log({ kind: 'problem', at: T - MIN, by: 'system', data: { where: 'server', at: 'x', text: 'y' } });
    const triesToAdmin = () => server.tries.filter((to) => to === 'boss@x.hu');
    await w.cron();
    expect(triesToAdmin()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(600 * MIN);
    expect(triesToAdmin()).toHaveLength(1);
    await w.cron();
    expect(triesToAdmin()).toHaveLength(2);
  });
});

describe('the mail server is slow', () => {
  /** Mails that arrive when the test lets them. */
  function slowMailer() {
    const under: Array<{ to: string; arrive: () => void }> = [];
    const mailer = (m: { to: string }) => new Promise<void>((arrive) => void under.push({ to: m.to, arrive }));
    return { under, mailer };
  }

  it('fifty people are told of a cancelled event: the organizer does not wait, and they go a few at a time', async () => {
    const { under, mailer } = slowMailer();
    const w = await world('manager', { mailer });
    const people = Array.from({ length: 50 }, (_, i) => aUser(`p${i}`));
    for (const u of people) await w.storage.createUser(u);
    const participants = people.map((u) => ({ userId: u.id, name: u.name, status: 'registered' as const, at: T }));
    await w.storage.updatePlayEvent('ahead', (ev) => void (ev.participants = participants));

    expect((await w.as('manager', 'POST', '/api/events/ahead/delete', {})).status).toBe(200);
    expect(under).toHaveLength(3);
    // Each that arrives makes room for the next, until all have gone, once each.
    const sent: string[] = [];
    while (under.length) {
      expect(under.length).toBeLessThanOrEqual(3);
      const { to, arrive } = under.shift()!;
      sent.push(to);
      arrive();
      await new Promise((r) => setImmediate(r));
    }
    expect(sent.sort()).toEqual(people.map((u) => u.email).sort());
  });

  it('a forgotten password: answered at once, so the time does not tell that there is such an account', async () => {
    const { under, mailer } = slowMailer();
    const w = await world('guest', { mailer });
    const { email } = (await w.storage.getUser('mate'))!;
    expect((await w.as('guest', 'POST', '/api/auth/forgot', { email })).status).toBe(200);
    expect(under.map((m) => m.to)).toEqual([email]);
  });

  for (const name of ['POST /api/feedback', 'POST /api/admin/locations/:id/official-request', 'POST /api/admin/locations/:id/official', 'POST /api/table-types'])
    it(`${name}: does not wait for the mail`, async () => {
      const { under, mailer } = slowMailer();
      const w = await world('manager', { mailer });
      const { method, path, body } = await requestOf(name, w);
      expect((await w.as(name.endsWith('/official') ? 'admin' : 'manager', method, path, body)).status).toBe(200);
      expect(under).toHaveLength(1);
    });
});

it('the push services are away: the device stays, the bar is not held up', async () => {
  const browser = pushService().browser('phone');
  const w = await world('bar');
  await w.storage.updateUser('mate', (u) => ({ ...u, pushDevices: [{ endpoint: browser.endpoint, ...browser.keys, session: 1, at: T }] }));
  w.failing.push = true;
  expect((await w.as('manager', 'POST', '/api/events/ahead/delete', {})).status).toBe(200);
  await vi.waitFor(() => expect(said()).toContain('the push service is away'));
  expect((await w.storage.getUser('mate'))!.pushDevices).toHaveLength(1);
});

it('a push service that refuses: written down, without the device’s address', async () => {
  const browser = pushService().browser('phone-secret');
  const w = await world('bar', { push: async () => 429 });
  await w.storage.updateUser('mate', (u) => ({ ...u, pushDevices: [{ endpoint: browser.endpoint, ...browser.keys, session: 1, at: T }] }));
  await w.as('manager', 'POST', '/api/events/ahead/delete', {});
  await vi.waitFor(() => expect(said()).toContain('push refused (429) by fcm.googleapis.com'));
  expect(said()).not.toContain('phone-secret');
});

describe('Google', () => {
  async function back(answer: () => Promise<Response>) {
    const w = await world('guest', { fetch: answer as typeof fetch });
    const start = await w.app.request('/api/auth/google/start');
    const cookie = start.headers.get('set-cookie')!.split(';')[0];
    const state = new URL(start.headers.get('location')!).searchParams.get('state');
    const res = await w.app.request(`/api/auth/google/callback?state=${state}&code=x`, { headers: { cookie } });
    expect((await w.storage.listUsers('', 100)).length).toBe(11); // nobody new
    return [res.status, res.headers.get('location')];
  }
  const jwt = (claims: unknown) => `x.${Buffer.from(typeof claims === 'string' ? claims : JSON.stringify(claims)).toString('base64url')}.x`;
  const failed = [302, '/#/login?error=err_google'];

  it('does not answer, refuses, or answers something else: back to the login with a message', async () => {
    expect(await back(() => Promise.reject(new Error('no network')))).toEqual(failed);
    expect(await back(async () => new Response('invalid_grant', { status: 400 }))).toEqual(failed);
    expect(said()).toContain('invalid_grant');
    for (const body of ['<html>', 'null', '{}', '{"id_token":5}', '{"id_token":"x"}', JSON.stringify({ id_token: jwt('{') }), JSON.stringify({ id_token: jwt('5') }), JSON.stringify({ id_token: jwt({ sub: 'x' }) })])
      expect([body, ...(await back(async () => new Response(body)))]).toEqual([body, ...failed]);
  });
});

describe('the health check', () => {
  const ask = async (w: Awaited<ReturnType<typeof world>>) => {
    const r = await w.as('guest', 'GET', '/api/health');
    return [r.status, r.text];
  };

  it('the database refuses: 503 with the release and no details; well again in a few seconds', async () => {
    const w = await world('guest', { version: 'abc1234' });
    const { ping } = w.storage;
    w.storage.ping = () => Promise.reject(new Error('ER_SECRET at 10.0.0.5'));
    expect(await ask(w)).toEqual([503, '{"ok":false,"version":"abc1234"}']);
    expect(said()).toContain('ER_SECRET');
    w.storage.ping = ping;
    w.tick(5000);
    expect(await ask(w)).toEqual([200, '{"ok":true,"version":"abc1234"}']);
  });

  it('the database does not answer at all, not even to what is due before a request: 503 in time', async () => {
    const w = await world('guest');
    const never = () => new Promise<never>(() => undefined);
    w.storage.ping = never;
    w.storage.listLocations = never;
    const asked = Date.now();
    expect(await ask(w)).toEqual([503, '{"ok":false}']);
    expect(Date.now() - asked).toBeLessThan(3000);
  });

  it('asked often, the database is asked once in five seconds', async () => {
    const w = await world('guest');
    const ping = vi.spyOn(w.storage, 'ping');
    await Promise.all(Array.from({ length: 10 }, () => ask(w)));
    w.tick(4999);
    await ask(w);
    expect(ping).toHaveBeenCalledTimes(1);
    w.tick(1);
    await ask(w);
    expect(ping).toHaveBeenCalledTimes(2);
  });
});

describe('the log cannot be written', () => {
  const locationsNow = async (w: World) => Promise.all(['l1', 'own'].map((id) => w.storage.getLocation(id)));
  function breakLog({ storage }: World) {
    const full = () => {
      throw new Error('the log is full');
    };
    const { updateLocation } = storage;
    storage.log = async () => full();
    storage.updateLocation = (id, fn) => updateLocation(id, (d) => fn(d, full));
  }

  // Said to have failed, so it did not happen: neither the booking nor anything else at the tables.
  for (const name of [
    'POST /api/t/:qr/book',
    'DELETE /api/t/:qr/book',
    'POST /api/t/:qr/extend',
    'POST /api/t/:qr/end',
    'POST /api/t/:qr/queue',
    'DELETE /api/t/:qr/queue',
    'POST /api/t/:qr/game/join',
    'POST /api/bar/:id/open',
    'POST /api/bar/:id/bookings/:bid/ball',
    'POST /api/bar/:id/bookings/:bid/end',
    'POST /api/bar/:id/tables/:tid/lock',
    'POST /api/bar/:id/tables/:tid/unlock',
    'POST /api/bar/:id/confirm/:token',
    'POST /api/bar/:id/bookings/:bid/approve',
    'POST /api/bar/:id/bookings/:bid/reject',
    'POST /api/locations/:id/intents',
    'POST /api/locations/:id/intents/:intentId/join',
    'POST /api/admin/locations/:id/delete',
  ])
    it(name, async () => {
      const w = await world('manager');
      const { method, path, body } = await requestOf(name, w);
      await w.as('guest', 'GET', '/api/me'); // the first request fills in what is due (upkeep.ts)
      const before = await locationsNow(w);
      breakLog(w);
      expect((await w.as('manager', method, path, body)).status).toBe(500);
      expect(said()).toContain('the log is full');
      expect(await locationsNow(w)).toEqual(before);
    });
});

describe('publishing an event stops half way', () => {
  const HOUR = 3600_000;
  /** A draft for a table that is free then, and who holds that table. */
  async function draft() {
    const w = await world('manager');
    await w.storage.updatePlayEvent('draft', (ev) => void Object.assign(ev, { tableIds: ['mine'], startsAt: T + 24 * HOUR }));
    const holds = async () => (await w.storage.getLocation('l1'))!.eventHolds?.filter((h) => h.tableIds.includes('mine')).map((h) => h.eventId) ?? [];
    const publish = () => w.as('manager', 'PATCH', '/api/events/draft', { status: 'published' });
    return { w, holds, publish };
  }

  it('the event is not written: its tables are given back at once', async () => {
    const { w, holds, publish } = await draft();
    const { updatePlayEvent } = w.storage;
    w.storage.updatePlayEvent = () => Promise.reject(new Error('the disk is full'));
    expect((await publish()).status).toBe(500);
    expect(await holds()).toEqual([]);
    w.storage.updatePlayEvent = updatePlayEvent;
    expect((await publish()).status).toBe(200);
    expect(await holds()).toEqual(['draft']);
  });

  it('the server stops before that: the hourly round frees the tables, and writes it down', async () => {
    const { w, holds, publish } = await draft();
    const { updatePlayEvent, getPlayEvent } = w.storage;
    let gone = false;
    w.storage.updatePlayEvent = () => ((gone = true), Promise.reject(new Error('stopped')));
    w.storage.getPlayEvent = (id) => (gone ? Promise.reject(new Error('stopped')) : getPlayEvent(id));
    expect((await publish()).status).toBe(500);
    expect(await holds()).toEqual(['draft']);
    Object.assign(w.storage, { updatePlayEvent, getPlayEvent });
    await w.cron();
    expect(await holds()).toEqual([]);
    const written = async () => (await w.storage.events({ kinds: ['event_change'] })).filter((e) => e.by === 'system').map((e) => e.data);
    expect(await written()).toContainEqual({ eventId: 'draft', name: 'draft', change: 'holds' });
    const before = (await written()).length;
    await w.cron();
    expect(await written()).toHaveLength(before);
  });

  it('a published event without its tables gets them back; not one that another event has', async () => {
    const { w, holds, publish } = await draft();
    await publish();
    await w.storage.updateLocation('l1', (d) => void (d.eventHolds = []));
    await w.cron();
    expect(await holds()).toEqual(['draft']);
    await w.storage.updateLocation('l1', (d) => void (d.eventHolds = d.eventHolds!.map((h) => ({ ...h, eventId: 'joined' }))));
    await w.storage.updatePlayEvent('joined', (ev) => void Object.assign(ev, { name: 'Másik', tableIds: ['mine'] }));
    await w.cron();
    expect(await holds()).toEqual(['joined']);
    expect(said()).toContain('err_event_table_taken');
  });
});

describe('the storage fails', () => {
  it('a message, and nothing of what went wrong', async () => {
    const w = await world('player');
    w.storage.getLocation = () => Promise.reject(new Error('ER_SECRET at 10.0.0.5'));
    const res = await w.as('player', 'GET', '/api/locations/l1');
    expect([res.status, res.text]).toEqual([500, '{"error":"err_server"}']);
    expect(said()).toContain('ER_SECRET');
  });

  it('what is done by the way (the opening hours, the names in the address) does not stop the request, and is done later', async () => {
    const w = await world('player');
    const list = w.storage.listLocations;
    let broken = true;
    w.storage.listLocations = () => (broken ? Promise.reject(new Error('away')) : list());
    expect((await w.as('guest', 'GET', '/api/health')).status).toBe(200);
    expect(said()).toContain('play: location names');
    expect(said()).toContain('play: opening hours');
    broken = false;
    await w.as('guest', 'GET', '/api/health');
    expect((await w.storage.getLocation('l2'))!.slug).toBe('masik');
  });
});
