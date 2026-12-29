// A tournament's sport comes from its tables.
import { expect, it } from 'vitest';
import type { PlayEventRes, TournamentRes } from '../../shared/api';
import { setup } from './setup';

it('a tournament has the sport of its tables, and its rules', async () => {
  const s = setup();
  const boss = await s.player('boss');
  type Res = { location: { id: string; tables: Array<{ id: string }> } };
  const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', public: true })).json.location.id;
  for (const x of [{ name: 'Csocsó' }, { name: 'Ping 1', sport: 'table_tennis' }, { name: 'Ping 2', sport: 'table_tennis' }]) {
    expect((await boss('POST', `/api/admin/locations/${id}/tables`, x)).status).toBe(200);
  }
  const [foos, ping1, ping2] = (await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'Másik' })).json.location.tables.map((t) => t.id);
  const t0 = Date.UTC(2026, 11, 7, 17, 0);
  const ev = (
    await boss<PlayEventRes>('POST', '/api/events', {
      locationId: id, type: 'tournament', name: 'Kupa', startsAt: t0 + 60 * 60_000, endsAt: t0 + 300 * 60_000, tableIds: [foos, ping1, ping2], teamForm: 'single', access: 'open',
    })
  ).json.event;
  expect(ev.tables.map((t) => t.sport)).toEqual(['foosball', 'table_tennis', 'table_tennis']);
  await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
  const ids: string[] = [];
  for (const n of ['anna', 'bea', 'cili']) {
    const p = await s.player(n);
    ids.push((await p<{ user: { id: string } }>('GET', '/api/me')).json.user.id);
    await p('POST', `/api/events/${ev.id}/register`);
  }
  const body = { mode: 'round_robin', formation: 'single', playerIds: ids };
  type Err = TournamentRes & { error?: string; params?: { n: number } };
  const make = (more: object) => boss<Err>('POST', `/api/events/${ev.id}/tournaments`, { ...body, ...more });
  expect((await make({ tableIds: [foos, ping1] })).json.error).toBe('err_table_sports');
  // The two points can be switched off; left out, the sport's rules apply.
  expect((await make({ tableIds: [ping1], settings: { winBy: 1 } })).json.tournament.settings.winBy).toBeUndefined();
  // Two ahead in the deciding set only; a single set is that one itself.
  const rule = async (settings: object) => (await make({ tableIds: [ping1], settings })).json.tournament.settings;
  expect(await rule({ winBy: 2, winByIn: 'last', winningSets: 2 })).toMatchObject({ winBy: 2, winByIn: 'last' });
  expect(await rule({ winBy: 2, winByIn: 'last', winningSets: 1 })).not.toHaveProperty('winByIn');
  expect(await rule({ winBy: 1, winByIn: 'last', winningSets: 2 })).not.toHaveProperty('winByIn');
  expect(await rule({ winBy: 2, winByIn: 'first', winningSets: 2 })).not.toHaveProperty('winByIn');
  const tn = (await make({ tableIds: [ping1] })).json.tournament;
  expect(tn).toMatchObject({ sport: 'table_tennis', settings: { goalsToWin: 11, winningSets: 3, winBy: 2 } });

  const base = `/api/events/${ev.id}/tournaments/${tn.id}`;
  const matchId = tn.matches.find((m) => m.status !== 'done')!.id;
  const bad = await boss<Err>('POST', `${base}/result`, { matchId, sets: [{ a: 11, b: 10 }, { a: 11, b: 3 }, { a: 11, b: 3 }] });
  expect(bad.json).toMatchObject({ error: 'err_set_by_two', params: { n: 11 } });
  expect((await boss('POST', `${base}/result`, { matchId, sets: [{ a: 12, b: 10 }, { a: 11, b: 3 }, { a: 11, b: 3 }] })).status).toBe(200);
  // Other tables only of the same sport.
  expect((await boss<Err>('POST', `${base}/tables`, { tableIds: [ping1, foos] })).json.error).toBe('err_table_sports');
  expect((await boss('POST', `${base}/tables`, { tableIds: [ping2] })).status).toBe(200);
});
