// Tables: their sport and make, the catalog.
import { describe, expect, it } from 'vitest';
import type { AdminLocationRes, LocationSummary, LocationView, TableRes, TableTypesRes } from '../../../shared/api';
import { setup } from './setup';

describe('API: tables', () => {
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
});
