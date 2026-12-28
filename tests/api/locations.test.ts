// Locations: who sees one, who runs one, making and deleting it.
import { describe, expect, it } from 'vitest';
import type {
  AdminLocationRes,
  AdminLocationSummary,
  AdminUsersRes,
  BarRes,
  LocationSummary,
  MeRes,
  PlayEventRes,
  TableRes,
  UserStatsRes,
} from '../../shared/api';
import { DEFAULT_SETTINGS } from '../../shared/types';
import { setup, TERMS } from './setup';

describe('API: locations', () => {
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
    const uid = (await boss<AdminUsersRes>('GET', '/api/admin/users?q=helga')).json.users[0];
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
    const users = (await boss<AdminUsersRes>('GET', '/api/admin/users')).json.users;
    expect(users.find((u) => u.id === pistiId)!.locationBans).toEqual([{ locationId: id, locationName: 'Klub', note: 'rángatta a rudakat' }]);
    expect((await s.storage.events({ locationId: id, kinds: ['loc_ban'] })).length).toBe(1);
    const exp = (await pisti<{ current: Array<{ kind: string }> }>('GET', '/api/me/export')).json;
    expect(exp.current.map((x) => x.kind)).toEqual(expect.arrayContaining(['visit', 'location_ban']));

    // Let back: he books again.
    expect((await ban(pistiId, { banned: false })).status).toBe(200);
    expect((await pisti<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 30, conditionOk: true })).json.table.state).toBe('pending');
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
    // How much waits is told to the admins only: this one, and a feedback until it is done.
    const todo = async (who = boss) => (await who<MeRes>('GET', '/api/me')).json.adminTodo;
    expect(await todo()).toBe(1);
    await pali('POST', '/api/feedback', { kind: 'idea', text: 'Legyen darts is' });
    expect(await todo()).toBe(2);
    const [fb] = (await boss<Array<{ id: string }>>('GET', '/api/admin/feedback')).json;
    await boss('PATCH', `/api/admin/feedback/${fb.id}`, { done: true });
    expect(await todo()).toBe(1);
    expect(await todo(pali)).toBeUndefined();

    // Only an admin decides; a refusal needs a reason and goes to the owner.
    expect((await pali('POST', `/api/admin/locations/${id}/official`, { decision: 'approve' })).status).toBe(403);
    expect(await err(boss('POST', `/api/admin/locations/${id}/official`, { decision: 'reject' }))).toBe('err_reason_required');
    expect(await err(boss('POST', `/api/admin/locations/${id}/official`, { decision: 'maybe' }))).toBe('err_bad_request');
    await boss('POST', `/api/admin/locations/${id}/official`, { decision: 'reject', reason: 'Kérlek, pontos címet.' });
    expect(await todo()).toBe(0);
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
});
