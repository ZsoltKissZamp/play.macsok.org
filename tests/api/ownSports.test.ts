// The sports the admins add (PLAN.md 21.).
import { expect, it } from 'vitest';
import type { AdminLocationRes, LocationSummary, MeRes, TableTypesRes } from '../../shared/api';
import { setup } from './setup';

type Err = { error: string };

it('an admin adds a sport: tables and makes can have it; it is deleted only when no table has it', async () => {
  const s = setup();
  const boss = await s.player('boss');
  const anna = await s.player('anna');
  const loc = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location;
  expect((await anna('POST', '/api/admin/sports', { name: 'Bowling', icon: '🎳' })).status).toBe(403);
  expect((await boss<Err>('POST', '/api/admin/sports', { name: 'B', icon: '🎳' })).json.error).toBe('err_bad_name');
  expect((await boss('POST', '/api/admin/sports', { name: 'Bowling', icon: '<b>' })).status).toBe(400);
  const res = (await boss<TableTypesRes>('POST', '/api/admin/sports', { name: ' Bowling ', icon: '🎳' })).json;
  const id = Object.keys(res.catalog).find((x) => x.startsWith('x_'))!;
  expect(res.catalog).toMatchObject({ [id]: [] });
  expect((await boss<Err>('POST', '/api/admin/sports', { name: 'bowling', icon: '🎾' })).json.error).toBe('err_sport_exists');
  // Everybody gets its name and icon.
  expect((await anna<MeRes>('GET', '/api/me')).json.sports).toEqual([{ id, name: 'Bowling', icon: '🎳' }]);

  // A make for it, and a table.
  expect((await boss<{ catalog: Record<string, string[]> }>('POST', '/api/table-types', { sport: id, brand: 'Brunswick', model: 'GSX' })).json.catalog[id]).toEqual(['Brunswick GSX']);
  const url = `/api/admin/locations/${loc.id}/tables/${loc.tables[0].id}`;
  expect((await boss('PATCH', url, { sport: 'x_nincs' })).status).toBe(400);
  expect((await boss<AdminLocationRes>('PATCH', url, { sport: id, model: 'Brunswick GSX' })).json.location.tables[0]).toMatchObject({ sport: id, model: 'Brunswick GSX' });
  expect((await anna<LocationSummary[]>('GET', '/api/locations')).json[0].sports).toEqual([{ sport: id, count: 1 }]);

  // Renamed; deleted only when no table has it, and its name stays for what was played.
  await boss('PATCH', `/api/admin/sports/${id}`, { name: 'Teke', icon: '🏆' });
  expect((await boss<Err>('DELETE', `/api/admin/sports/${id}`)).json.error).toBe('err_sport_in_use');
  await boss('PATCH', url, { sport: 'foosball', model: '' });
  expect((await boss<TableTypesRes>('DELETE', `/api/admin/sports/${id}`)).json.catalog).not.toHaveProperty(id);
  expect((await anna<MeRes>('GET', '/api/me')).json.sports).toMatchObject([{ id, name: 'Teke', icon: '🏆', deletedAt: expect.any(Number) }]);
  expect((await boss('PATCH', url, { sport: id })).status).toBe(400);
  expect((await boss('PATCH', `/api/admin/sports/${id}`, { name: 'Újra', icon: '🎳' })).status).toBe(404);
});

it('an added table type gets another name, and the tables that have it follow', async () => {
  const s = setup();
  const boss = await s.player('boss');
  const anna = await s.player('anna');
  const loc = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', tables: 2 })).json.location;
  const type = (await boss<TableTypesRes>('POST', '/api/table-types', { brand: 'Ulrich', model: 'Sport' })).json.requests[0];
  const table = (i: number) => `/api/admin/locations/${loc.id}/tables/${loc.tables[i].id}`;
  await boss('PATCH', table(0), { model: 'Ulrich Sport' });
  await boss('PATCH', table(1), { model: 'Garlando' });
  expect((await anna('PATCH', `/api/admin/table-types/${type.id}`, { brand: 'X1' })).status).toBe(403);
  expect((await boss<Err>('PATCH', `/api/admin/table-types/${type.id}`, { brand: 'Garlando', model: '' })).json.error).toBe('err_type_exists');
  expect((await boss<TableTypesRes>('PATCH', `/api/admin/table-types/${type.id}`, { brand: 'Ullrich', model: 'Sport' })).json.catalog.foosball).toContain('Ullrich Sport');
  expect((await boss<AdminLocationRes>('GET', `/api/admin/locations/${loc.id}`)).json.location.tables.map((x) => x.model)).toEqual(['Ullrich Sport', 'Garlando']);
  expect((await boss('PATCH', '/api/admin/table-types/builtin-foosball-garlando', { brand: 'Más' })).status).toBe(404);
});
