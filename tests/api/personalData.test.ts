// What is kept about a user: all of it is in the export, and their name is nowhere after they
// delete their account (GDPR art. 15, 17, 20).
import { describe, expect, it } from 'vitest';
import * as E from '../../shared/events';
import { anEvent } from '../helpers/docs';
import { nameOf, PASSWORD, signer, T, type World, world } from './world';

/** Everything the storage has, as text. */
async function everything({ storage: s }: World) {
  return JSON.stringify(
    await Promise.all([s.listUsers(undefined, 1000), s.listLocations(), s.listPlayEvents(), s.events({ limit: 10_000 }), s.listFeedback(), s.listGames({}), s.listTableTypes(), s.listSports()]),
  );
}

/** The player in every place where a user can be. */
async function everywhere() {
  const w = await world('player');
  const { storage } = w;
  const name = nameOf('player');
  const joiner = { userId: 'player', userName: name, at: T };
  for (const id of ['l1', 'gone'])
    await storage.updateLocation(id, (d) => {
      d.intents.push({ id: 'i-joined', userId: 'rival', userName: nameOf('rival'), at: T, minutes: 30, createdAt: T, joiners: [joiner] });
      d.bookings.push({
        id: `b-over-${id}`, tableId: d.tables[0].id, userId: 'player', userName: name, status: 'active', startsAt: T - 7200_000, endsAt: T - 3600_000, conditionOk: true, ball: 'back', joiners: [joiner],
        game: { format: 'singles', players: [{ key: 'u:player', userId: 'player', name, at: T }] },
      });
      d.bans = [{ userId: 'player', note: 'hangos volt', by: 'manager', at: T }];
    });
  // A pair's tournament, with results of hers.
  const ev = anEvent('pairs', 'l1', T - 7200_000, {
    endsAt: T - 3600_000,
    teamForm: 'doubles',
    participants: ['player', 'mate', 'rival', 'barTwo'].map((id) => ({ userId: id, name: nameOf(id), status: 'registered', at: T, partnerId: 'player' })),
    breaks: [{ userId: 'player', at: T, until: T, tournamentIds: [] }],
  });
  const pairs = [['mate', 'player'], ['rival', 'barTwo']];
  const t = E.addTournament(ev, E.parseTournamentInput({ mode: 'round_robin', formation: 'fixed_pairs', playerIds: pairs.flat(), pairs, tableIds: ['free'] }, ev, (await storage.getLocation('l1'))!), T);
  ev.matchReports = [{ tournamentId: t.id, matchId: t.matches[0].id, userId: 'player', name, side: 0, sets: [{ a: 7, b: 1 }], at: T }];
  await storage.createPlayEvent(ev);
  await w.as('player', 'POST', '/api/feedback', { kind: 'idea', text: 'legyen sötétebb' });
  await w.as('player', 'POST', '/api/t/qr-free/report', { note: 'törött bábu' });
  await storage.putTableType({ id: 'type-hers', brand: 'Saját', model: 'Asztal', note: 'apám építette', status: 'rejected', createdAt: T, requestedBy: 'player' });
  await storage.updateUser('player', (u) => ({ ...u, barOf: ['l2'], source: { kind: 'table', locationId: 'l1', at: T }, pushDevices: [{ endpoint: 'https://fcm.googleapis.com/x', p256dh: 'x', auth: 'x', session: 1, at: T }] }));
  return w;
}

describe('API: personal data', () => {
  it('the export has every kind of thing kept', async () => {
    const w = await everywhere();
    const res = await w.as('player', 'GET', '/api/me/export');
    expect(res.status).toBe(200);
    const x = JSON.parse(res.text);
    expect(x.account).toMatchObject({ name: nameOf('player'), email: 'player@x.hu', worksAt: ['Másik'], localAdminOf: [], banNote: null, signupSource: { kind: 'table' }, notificationDevices: [{ service: 'fcm.googleapis.com' }] });
    const kinds = new Set(x.current.map((c: { kind: string }) => c.kind));
    expect([...kinds].sort()).toEqual(['booking', 'location_ban', 'plan', 'plan_joined', 'queue', 'visit']);
    const pairs = x.events.find((e: { id: string }) => e.id === 'pairs');
    expect(pairs).toMatchObject({ participation: { userId: 'player' }, resultsEntered: [{ sets: [{ a: 7, b: 1 }] }], breaks: [{}] });
    expect(x.events.find((e: { id: string }) => e.id === 'announced').interestedAt).toBeTruthy();
    expect(x.games).toHaveLength(2);
    expect(x.feedback).toMatchObject([{ text: 'legyen sötétebb' }]);
    expect(x.tableTypeRequests).toMatchObject([{ brand: 'Saját', note: 'apám építette' }]);
    expect(x.log.map((e: { kind: string }) => e.kind)).toContain('report');
    // The secrets of the account, and of its bookings, are not for a file.
    for (const secret of ['scrypt$', 'token-b-asked', '"confirmCode"', 'p256dh']) expect(res.text).not.toContain(secret);
  });

  it('their own location is in it, with what they wrote to the admins', async () => {
    const w = await world('manager');
    await w.as('manager', 'POST', '/api/admin/locations/own/official-request', { note: 'egy kis kocsma' });
    const x = JSON.parse((await w.as('manager', 'GET', '/api/me/export')).text);
    expect(x.account.localAdminOf.sort()).toEqual(['l1', 'own']);
    expect(x.current).toContainEqual({ kind: 'own_location', location: 'own', address: 'Fő tér 5.', request: 'egy kis kocsma' });
  });

  /** The player with nothing open, everywhere, under a name the copies do not have. */
  async function readyToGo() {
    const w = await everywhere();
    await w.storage.updateLocation('l1', (d) => void (d.bookings = d.bookings.filter((b) => b.userId !== 'player' || b.id.startsWith('b-over'))));
    await w.storage.updateUser('player', (u) => ({ ...u, name: 'Új Név', avatarId: 'img-of-player' }));
    await w.storage.putImage({ id: 'img-of-player', kind: 'avatar', ownerId: 'player', data: new Uint8Array([1]), createdAt: T });
    return w;
  }
  const TRACES = [nameOf('player'), 'Új Név', 'player@x.hu', 'hangos volt', 'legyen sötétebb'];

  /** From the `from`th change on nothing is written, as if the server had stopped there; how many were tried, and how to start it again. */
  function stopAt({ storage }: World, from: number) {
    const writes = ['updateUser', 'updateLocation', 'updatePlayEvent', 'updateGame', 'deleteImage', 'deleteFeedback', 'log', 'deleteUser'] as const;
    const real = { ...storage };
    let tried = 0;
    for (const name of writes)
      storage[name] = ((...args: never[]) => (++tried >= from ? Promise.reject(new Error('stopped')) : (real[name] as (...a: never[]) => Promise<unknown>)(...args))) as never;
    return { tried: () => tried, start: () => void Object.assign(storage, real) };
  }

  it('a deletion cut off at any of its steps is finished by the next hourly round', async () => {
    const whole = await readyToGo();
    const { tried } = stopAt(whole, Infinity);
    expect((await whole.as('player', 'DELETE', '/api/me', { password: PASSWORD })).status).toBe(200);
    const steps = tried();
    expect(steps).toBeGreaterThan(8);

    // The first step is the mark: without it nothing has happened yet.
    for (let step = 2; step <= steps; step++) {
      const w = await readyToGo();
      const { start } = stopAt(w, step);
      const answer = await w.as('player', 'DELETE', '/api/me', { password: PASSWORD });
      start();
      expect([step, answer.status]).toEqual([step, 200]);
      // Closed at once: neither the session nor the password is good any more.
      expect((await w.as('player', 'GET', '/api/me/games')).status).toBe(401);
      expect((await w.as('guest', 'POST', '/api/auth/login', { email: 'player@x.hu', password: PASSWORD })).error).toBe('err_bad_login');

      expect((await w.as('guest', 'GET', '/api/cron?key=cron-secret-cron-secret')).status).toBe(200);
      const left = await everything(w);
      for (const x of TRACES) expect([step, x, left.includes(x)]).toEqual([step, x, false]);
      expect(await w.storage.getUser('player')).toBeNull();
      expect(await w.storage.getImage('img-of-player')).toBeNull();
      expect(left).toContain(`${nameOf('mate')} / —`);
    }
  });

  it('one that could not even begin changes nothing, and can be asked for again', async () => {
    const w = await readyToGo();
    const before = await everything(w);
    const { start } = stopAt(w, 1);
    expect((await w.as('player', 'DELETE', '/api/me', { password: PASSWORD })).status).toBe(500);
    start();
    await w.as('guest', 'GET', '/api/cron?key=cron-secret-cron-secret');
    expect((await w.storage.getUser('player'))!.name).toBe('Új Név');
    expect(before).toContain('Új Név');
    expect((await w.as('player', 'DELETE', '/api/me', { password: PASSWORD })).status).toBe(200);
  });

  it('an account being deleted cannot be got back into by a mailed link', async () => {
    const w = await readyToGo();
    await w.storage.updateUser('player', (u) => ({ ...u, deletingAt: T }));
    await w.as('guest', 'POST', '/api/auth/forgot', { email: 'player@x.hu' });
    expect(w.mails.filter((m) => m.to === 'player@x.hu')).toEqual([]);
    const { passwordHash } = (await w.storage.getUser('player'))!;
    const token = signer.emailToken('reset', 'player', 3600_000, passwordHash, T);
    expect((await w.as('guest', 'POST', '/api/auth/reset', { token, password: 'masik-jelszo' })).error).toBe('err_bad_token');
  });

  it('after deleting the account neither the name nor the address is left anywhere, not even at a deleted location', async () => {
    const w = await everywhere();
    // Their open things are settled first.
    await w.storage.updateLocation('l1', (d) => void (d.bookings = d.bookings.filter((b) => b.userId !== 'player' || b.id.startsWith('b-over'))));
    // They go by another name now: the copies have the earlier one.
    await w.storage.updateUser('player', (u) => ({ ...u, name: 'Új Név' }));
    expect(await everything(w)).toContain(nameOf('player'));
    const before = (await w.storage.listUsers(undefined, 1000)).length;

    expect((await w.as('player', 'DELETE', '/api/me', { password: PASSWORD })).status).toBe(200);
    const left = await everything(w);
    for (const x of [nameOf('player'), 'Új Név', 'player@x.hu', 'hangos volt', 'legyen sötétebb']) expect(left).not.toContain(x);
    // The others' things stay.
    expect((await w.storage.listUsers(undefined, 1000)).length).toBe(before - 1);
    expect(left).toContain(`${nameOf('mate')} / —`);
    expect((await w.storage.getPlayEvent('pairs'))!.participants.map((p) => p.name)).toEqual(['—', nameOf('mate'), nameOf('rival'), nameOf('barTwo')]);
  });
});
