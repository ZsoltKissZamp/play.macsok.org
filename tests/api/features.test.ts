import { describe, expect, it } from 'vitest';
import type { AdminLocationRes, GameRes, LocationView, MeRes, RankingRes, TableRes, UsageRes } from '../../shared/api';
import { setup } from './setup';

/** A location with one table, its bar open; Helga is its local admin. */
async function place() {
  const s = setup(); // Monday 2026-12-07 17:00 UTC, 18:00 in Budapest
  const boss = await s.player('boss');
  const helga = await s.player('helga');
  const loc = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location;
  await boss('POST', `/api/admin/locations/${loc.id}/managers`, { email: 'helga@x.hu' });
  await boss('POST', `/api/bar/${loc.id}/open`, { open: true });
  return { s, boss, helga, id: loc.id, url: `/api/admin/locations/${loc.id}`, qr: loc.tables[0].qrToken! };
}

describe('API: what a location switches', () => {
  it('its local admin switches, nobody else; only what is known', async () => {
    const { s, helga, id, url } = await place();
    const anna = await s.player('anna');
    expect((await helga<AdminLocationRes>('GET', url)).json.location.features).toMatchObject({ usage: true, ranking: false, hoursExceptions: true, faultPhoto: true, intents: true });
    expect((await anna('PATCH', url, { features: { ranking: true } })).status).toBe(403);
    expect((await helga('PATCH', url, { features: { other: true } })).status).toBe(400);
    expect((await helga<AdminLocationRes>('PATCH', url, { features: { ranking: true } })).json.location.features).toMatchObject({ usage: true, ranking: true });
    // One switch leaves the others.
    expect((await helga<AdminLocationRes>('PATCH', url, { features: { usage: false } })).json.location.features).toMatchObject({ usage: false, ranking: true });
    // A tab hidden: the visitors' view of the location says so too.
    await helga('PATCH', url, { features: { intents: false } });
    expect((await anna<{ location: LocationView }>('GET', `/api/locations/${id}`)).json.location.features).toMatchObject({ intents: false, events: true });
  });

  it('utilisation: for the admins of the location, while it is on', async () => {
    const { s, boss, helga, id, url, qr } = await place();
    const anna = await s.player('anna');
    const r = (await anna<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 60, conditionOk: true })).json;
    await boss('POST', `/api/bar/${id}/confirm/${r.table.mine!.pending!.token}`, { approve: true });
    s.tick(2 * 3600_000);
    expect((await anna('GET', `${url}/usage?days=7`)).status).toBe(403);
    expect((await helga('GET', `${url}/usage?days=8`)).status).toBe(400);
    const u = await helga<UsageRes>('GET', `${url}/usage?days=7`);
    expect(u.json).toMatchObject({ sessions: 1, minutes: 60, players: 1, tables: [{ name: '#1', sessions: 1, minutes: 60 }] });
    expect(JSON.stringify(u.json)).not.toContain('anna');
    await helga('PATCH', url, { features: { usage: false } });
    expect((await helga('GET', `${url}/usage?days=7`)).status).toBe(404);
  });

  it('special hours: the bar follows them while they are on; saving the usual hours keeps them', async () => {
    const { s, helga, boss, id, url } = await place();
    const exceptions = [{ from: '2026-12-08', to: '2026-12-08', hours: { open: 14 * 60, close: 16 * 60 }, note: 'Takarítás' }];
    expect((await helga('PATCH', url, { exceptions })).status).toBe(400); // no usual hours yet
    const hours = { tz: 'Europe/Budapest', auto: true, days: Array.from({ length: 7 }, () => ({ open: 10 * 60, close: 20 * 60 })) };
    await helga('PATCH', url, { hours });
    expect((await helga('PATCH', url, { exceptions: [{ from: 'x' }] })).status).toBe(400);
    // Today's shorter hours, set after they would have ended: the open bar stays open.
    await helga('PATCH', url, { exceptions: [...exceptions, { from: '2026-12-07', to: '2026-12-07', hours: { open: 600, close: 17 * 60 } }] });
    const view = async () => (await boss<{ location: LocationView }>('GET', `/api/locations/${id}`)).json.location;
    expect((await view()).barOpen).toBe(true);
    await helga('PATCH', url, { exceptions });
    await helga('PATCH', url, { hours });
    expect((await view()).hours).toMatchObject({ exceptions });
    s.tick(17 * 3600_000); // Tuesday 11:00 there: closed at 20:00 on Monday, opens at 14:00 only
    expect(await view()).toMatchObject({ barOpen: false, hours: { next: { open: true, at: Date.UTC(2026, 11, 8, 13) } } });
    s.tick(4 * 3600_000); // 15:00
    expect((await view()).barOpen).toBe(true);
    // Switched off: the usual hours again, until 20:00; what was set stays for later.
    await helga('PATCH', url, { features: { hoursExceptions: false } });
    expect((await view()).hours!.exceptions).toBeUndefined();
    s.tick(2 * 3600_000); // 17:00
    expect((await view()).barOpen).toBe(true);
    await helga('PATCH', url, { features: { hoursExceptions: true } });
    expect((await view()).hours).toMatchObject({ exceptions });
    s.tick(24 * 3600_000); // over: shown no more
    expect((await view()).hours!.exceptions).toBeUndefined();
  });

  it('the ranking: only those who asked to be on it, for logged-in users, while it is on', async () => {
    const { s, boss, helga, id, url, qr } = await place();
    const anna = await s.player('anna');
    const bela = await s.player('bela');
    const booked = await anna<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 60, conditionOk: true, game: 'singles' });
    await boss('POST', `/api/bar/${id}/confirm/${booked.json.table.mine!.pending!.token}`, { approve: true });
    const g = (await bela<GameRes>('POST', `/api/t/${qr}/game/join`)).json;
    const key = (name: string) => g.players.find((p) => p.name === name)!.key;
    const entered = (await anna<GameRes>('POST', `/api/t/${qr}/game/results`, { sides: [[key('anna')], [key('bela')]], score: [10, 5] })).json;
    await bela('POST', `/api/games/${entered.games[0].id}/confirm`, { ok: true });

    const path = `/api/locations/${id}/ranking?list=other&period=month`;
    const rows = async (c: typeof anna, p = path) => (await c<RankingRes>('GET', p)).json;
    expect((await anna('GET', path)).status).toBe(404);
    await helga('PATCH', url, { features: { ranking: true } });
    expect((await s.client()('GET', path)).status).toBe(401);
    expect((await anna('GET', `/api/locations/${id}/ranking?list=other&period=x`)).status).toBe(400);
    expect((await anna('GET', `/api/locations/${id}/ranking?list=x&period=month`)).status).toBe(400);
    expect(await rows(anna)).toMatchObject({ rows: [], listed: false });

    expect((await anna('PATCH', '/api/me', { ranking: 'yes' })).status).toBe(400);
    expect((await anna<MeRes>('PATCH', '/api/me', { ranking: true })).json.user?.ranking).toBe(true);
    const r = await rows(anna);
    expect(r).toMatchObject({ rows: [{ place: 1, name: 'anna', won: 1, played: 1, me: true }], listed: true });
    // A game at a booking is not among the tournaments', which is what an app opened earlier asks for.
    expect((await rows(anna, `/api/locations/${id}/ranking?period=month`)).rows).toEqual([]);
    expect(Object.keys(r.rows[0]).sort()).toEqual(['me', 'name', 'place', 'played', 'won']);
    await bela('PATCH', '/api/me', { ranking: true });
    expect((await rows(bela)).rows.map((x) => [x.name, x.me])).toEqual([['anna', false], ['bela', true]]);
    // Another change to the account leaves it; asking to be off takes effect at once.
    await bela('PATCH', '/api/me', { theme: 'dark' });
    expect((await rows(bela)).listed).toBe(true);
    // Hiding the rankings from oneself: still on them.
    expect((await bela('PATCH', '/api/me', { rankingShown: 'no' })).status).toBe(400);
    expect((await bela<MeRes>('PATCH', '/api/me', { rankingShown: false })).json.user).toMatchObject({ rankingShown: false, ranking: true });
    expect((await rows(bela)).listed).toBe(true);
    expect((await bela<MeRes>('PATCH', '/api/me', { rankingShown: true })).json.user?.rankingShown).toBe(true);
    await anna('PATCH', '/api/me', { ranking: false });
    expect((await rows(bela)).rows.map((x) => x.name)).toEqual(['bela']);
    // The home page's: the same from every public location that has one.
    const all = '/api/ranking?list=other&period=month';
    expect((await s.client()('GET', all)).status).toBe(401);
    expect((await anna('GET', '/api/ranking?list=other&period=x')).status).toBe(400);
    expect((await rows(bela, all)).rows).toEqual([{ place: 1, name: 'bela', won: 0, played: 1, me: true }]);
    await helga('PATCH', url, { public: false });
    expect((await rows(bela, all)).rows).toEqual([]);
    await helga('PATCH', url, { public: true });
    await helga('PATCH', url, { features: { ranking: false } });
    expect((await rows(bela, all)).rows).toEqual([]);
    await helga('PATCH', url, { features: { ranking: true } });
    // Next month: empty, all time not.
    s.tick(30 * 24 * 3600_000);
    expect((await rows(bela)).rows).toEqual([]);
    expect((await rows(bela, `/api/locations/${id}/ranking?list=other&period=all`)).rows).toMatchObject([{ name: 'bela', won: 0, played: 1 }]);
  });
});
