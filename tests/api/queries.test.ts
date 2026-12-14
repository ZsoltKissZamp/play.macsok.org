// How much the answers asked for again and again read from the storage, and how big they are
// (PLAN.md 22.): more than this is a step back, to be looked at.
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import type { AdminLocationRes, PlayEventRes, TournamentRes } from '../../shared/api';
import { settle } from '../helpers/testDb';
import { setup } from './setup';

it('reads: each thing once, and never every user for one page', async () => {
  const s = setup();
  const boss = await s.player('boss');
  const anna = await s.player('anna');
  const loc = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 2, barEmail: 'anna@x.hu' })).json.location;
  const t0 = Date.UTC(2026, 11, 7, 17, 0);
  const form = { locationId: loc.id, type: 'tournament', name: 'Kupa', startsAt: t0 + 3600_000, endsAt: t0 + 4 * 3600_000, tableIds: [], setupMin: 0, capacity: null, teamForm: 'single', access: 'open' };
  const ev = (await boss<PlayEventRes>('POST', '/api/events', form)).json.event;
  await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
  for (const c of [boss, anna]) await c('POST', `/api/events/${ev.id}/register`);
  const playerIds = (await boss<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event.participants!.map((p) => p.userId);
  const tour = (await boss<TournamentRes>('POST', `/api/events/${ev.id}/tournaments`, { name: 'x', mode: 'elimination', formation: 'single', playerIds, tableIds: [loc.tables[0].id] })).json.tournament;

  let reads: string[] = [];
  for (const [name, fn] of Object.entries(s.storage) as Array<[string, (...a: unknown[]) => unknown]>)
    Object.assign(s.storage, { [name]: (...a: unknown[]) => (reads.push(name), fn(...a)) });
  const readsOf = async (path: string) => {
    await anna('GET', path); // what is due only now and then is done
    await settle();
    reads = [];
    expect((await anna('GET', path)).status, path).toBe(200);
    return reads.sort();
  };
  expect(await readsOf('/api/me')).toEqual(['getUser', 'listLocations', 'listPlayEvents', 'listSports']);
  expect(await readsOf('/api/locations')).toEqual(['getUser', 'listLocations']);
  expect(await readsOf(`/api/locations/${loc.id}`)).toEqual(['getLocation', 'getUser']);
  expect(await readsOf(`/api/t/${loc.tables[0].qrToken}`)).toEqual(['getLocation', 'getUser', 'locationOfQr']);
  expect(await readsOf(`/api/events/${ev.id}`)).toEqual(['getLocation', 'getPlayEvent', 'getUser']);
  expect(await readsOf(`/api/events/${ev.id}/tournaments/${tour.id}`)).toEqual(['getLocation', 'getPlayEvent', 'getUser']);
  for (let i = 0; i < 3; i++) await anna('POST', `/api/t/${loc.tables[0].qrToken}/report`, { note: `baj ${i}` });
  expect(await readsOf(`/api/bar/${loc.id}`)).toEqual(['events', 'getLocation', 'getUser', 'getUsers']);

  reads = [];
  const admin = (await boss<AdminLocationRes>('GET', `/api/admin/locations/${loc.id}`)).json;
  expect(admin.barUsers.map((u) => u.name)).toEqual(['anna']);
  expect(reads).not.toContain('listUsers');
  reads = [];
  expect((await boss<unknown[]>('GET', `/api/admin/locations/${loc.id}/users`)).json).toHaveLength(2);
  expect(reads).not.toContain('listUsers');
});

it('a big answer goes packed to a browser that takes it, a small one or a picture as it is', async () => {
  const s = setup();
  const boss = await s.player('boss');
  const { location } = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 30 })).json;
  const get = (path: string, accept?: string) => s.app.request(path, { headers: accept ? { 'accept-encoding': accept } : {} });
  const path = `/api/locations/${location.id}`;
  const plain = await get(path);
  expect(plain.headers.get('content-encoding')).toBeNull();
  expect(plain.headers.get('vary')).toContain('Accept-Encoding');
  const packed = await get(path, 'br, gzip');
  expect(packed.headers.get('content-encoding')).toBe('gzip');
  expect(packed.headers.get('content-type')).toContain('json');
  expect(packed.headers.get('cache-control')).toBe('no-store');
  const bytes = Buffer.from(await packed.arrayBuffer());
  const text = await plain.text();
  expect(gunzipSync(bytes).toString()).toBe(text);
  expect(bytes.length).toBeLessThan(text.length / 3);
  expect((await get(path, 'gzip;q=0, br')).headers.get('content-encoding')).toBeNull();
  const small = await get('/api/health', 'gzip');
  expect(small.headers.get('content-encoding')).toBeNull();
  expect(await small.json()).toEqual({ ok: true });
});

it('the health check tells which release runs', async () => {
  const s = setup({ version: 'abc1234' });
  expect(await (await s.app.request('/api/health')).json()).toEqual({ ok: true, version: 'abc1234' });
});

it('the same answer is not sent again: only the time, until something changes', async () => {
  const s = setup();
  const boss = await s.player('boss');
  const { location } = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 30 })).json;
  const get = (tag?: string) => s.app.request(`/api/locations/${location.id}`, { headers: { 'accept-encoding': 'gzip', ...(tag ? { 'if-none-match': tag } : {}) } });
  const first = await get();
  const tag = first.headers.get('etag')!;
  expect(tag).toMatch(/^W\/"/);
  s.tick(5000);
  const again = await get(tag);
  expect(again.status).toBe(304);
  expect(await again.text()).toBe('');
  expect(again.headers.get('content-encoding')).toBeNull();
  expect(Number(again.headers.get('server-now'))).toBe(Number(first.headers.get('server-now')) + 5000);
  expect(again.headers.get('x-frame-options')).toBe('DENY');
  await boss('POST', `/api/bar/${location.id}/open`, { open: true });
  const changed = await get(tag);
  expect(changed.status).toBe(200);
  expect(changed.headers.get('etag')).not.toBe(tag);
  // Refusals and answers to changes have none.
  expect((await s.app.request('/api/locations/nincs')).headers.get('etag')).toBeNull();
});
