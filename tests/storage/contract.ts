// What the server relies on from a storage, whichever it is: run on both (storage.test.ts), so what
// the other tests see with the memory one holds for the real database too.
import { describe, expect, it } from 'vitest';
import type { Storage } from '../../server/storage';
import type { Feedback, LogEvent, TableType } from '../../shared/types';
import { aGame, aLocation, anEvent, aUser } from '../helpers/docs';

const ids = (list: Array<{ id: string }>) => list.map((x) => x.id);

export function storageContract(name: string, make: () => Promise<Storage>) {
  describe(`storage: ${name}`, () => {
    it('answers when asked whether it is there', async () => {
      await expect((await make()).ping()).resolves.toBeUndefined();
    });

    it('users: kept whole, found by id, email and Google account', async () => {
      const s = await make();
      const u = aUser('anna', { email: 'Anna.Kiss@X.hu', name: 'Őrült Űr 🏓 "\\\'%_', googleSub: 'g1', managerOf: ['l1'], lang: 'uk' });
      expect(await s.createUser(u)).toBe(true);
      expect(await s.getUser('anna')).toEqual(u);
      expect(await s.getUserByEmail(' anna.kiss@x.HU ')).toEqual(u);
      expect(await s.getUserByGoogle('g1')).toEqual(u);
      expect(await s.getUser('nobody')).toBeNull();
      expect(await s.getUserByEmail('nobody@x.hu')).toBeNull();
      expect(await s.getUserByGoogle('g2')).toBeNull();
    });

    it('an email belongs to one user, whatever its case; of two at once one gets it', async () => {
      const s = await make();
      expect(await s.createUser(aUser('a', { email: 'same@x.hu' }))).toBe(true);
      expect(await s.createUser(aUser('b', { email: 'SAME@x.hu' }))).toBe(false);
      expect(await s.getUser('b')).toBeNull();
      const both = await Promise.all([s.createUser(aUser('c', { email: 'race@x.hu' })), s.createUser(aUser('d', { email: 'race@x.hu' }))]);
      expect(both.filter(Boolean)).toHaveLength(1);
    });

    it('addresses that differ in an accent are two users', async () => {
      const s = await make();
      expect(await s.createUser(aUser('a', { email: 'jozsef@x.hu' }))).toBe(true);
      expect(await s.createUser(aUser('b', { email: 'józsef@x.hu' }))).toBe(true);
      expect((await s.getUserByEmail('józsef@x.hu'))?.id).toBe('b');
      expect((await s.getUserByEmail('jozsef@x.hu'))?.id).toBe('a');
    });

    it('a user is changed and deleted; a Google account joined later finds them', async () => {
      const s = await make();
      await s.createUser(aUser('a'));
      const next = await s.updateUser('a', (u) => ({ ...u, name: 'Új Név', googleSub: 'g9' }));
      expect(next).toMatchObject({ name: 'Új Név', email: 'a@x.hu' });
      expect(await s.getUserByGoogle('g9')).toEqual(next);
      expect(ids(await s.listUsers('új n'))).toEqual(['a']);
      expect(await s.updateUser('nobody', (u) => u)).toBeNull();
      await expect(s.updateUser('a', () => { throw new Error('no'); })).rejects.toThrow('no');
      expect(await s.getUser('a')).toEqual(next);
      await s.deleteUser('a');
      expect(await s.getUser('a')).toBeNull();
      expect(await s.createUser(aUser('a2', { email: 'a@x.hu' }))).toBe(true);
    });

    it('several users at once, in the order asked; and those who work at a location', async () => {
      const s = await make();
      await s.createUser(aUser('a', { createdAt: 1, barOf: ['l1', 'l2'] }));
      await s.createUser(aUser('b', { createdAt: 2, managerOf: ['l1'] }));
      await s.createUser(aUser('c', { createdAt: 3, source: { kind: 'table', locationId: 'l1', at: 1 } }));
      await s.createUser(aUser('d', { createdAt: 4, managerOf: ['l11'] }));
      expect(ids(await s.getUsers(['c', 'nobody', 'a']))).toEqual(['c', 'a']);
      expect(await s.getUsers([])).toEqual([]);
      expect(ids(await s.usersOfLocation('l1'))).toEqual(['b', 'a']);
      expect(ids(await s.usersOfLocation('l_'))).toEqual([]);
    });

    it('those whose account is being deleted, and nobody who only has the word in a text', async () => {
      const s = await make();
      await s.createUser(aUser('a', { name: '"deletingAt":1' }));
      await s.createUser(aUser('b'));
      await s.createUser(aUser('c'));
      expect(await s.usersBeingDeleted()).toEqual([]);
      for (const id of ['b', 'c']) await s.updateUser(id, (u) => ({ ...u, deletingAt: 5 }));
      await s.deleteUser('c');
      expect((await s.usersBeingDeleted()).map((u) => u.id)).toEqual(['b']);
    });

    it('changes of one user at the same time are all kept', async () => {
      const s = await make();
      await s.createUser(aUser('a', { sessionVersion: 0 }));
      await Promise.all(Array.from({ length: 12 }, () => s.updateUser('a', (u) => ({ ...u, sessionVersion: u.sessionVersion + 1 }))));
      expect((await s.getUser('a'))!.sessionVersion).toBe(12);
    });

    it('users are listed newest first, searched by name or email, taken literally', async () => {
      const s = await make();
      await s.createUser(aUser('u1', { name: 'Kiss Anna', createdAt: 1 }));
      await s.createUser(aUser('u2', { name: '100% Béla', createdAt: 3 }));
      await s.createUser(aUser('u3', { name: 'a_b\\c', email: 'kissp@x.hu', createdAt: 2 }));
      expect(ids(await s.listUsers())).toEqual(['u2', 'u3', 'u1']);
      expect(ids(await s.listUsers(undefined, 2))).toEqual(['u2', 'u3']);
      expect(ids(await s.listUsers(' KISS '))).toEqual(['u3', 'u1']);
      expect(ids(await s.listUsers('%'))).toEqual(['u2']);
      expect(ids(await s.listUsers('_'))).toEqual(['u3']);
      expect(ids(await s.listUsers('\\'))).toEqual(['u3']);
      expect(ids(await s.listUsers("' OR 1=1 --"))).toEqual([]);
      // By name only: what is in the email finds nobody.
      expect(ids(await s.usersByName('kiss', 5))).toEqual(['u1']);
      expect(ids(await s.usersByName(' KISS ', 5))).toEqual(['u1']);
      expect(ids(await s.usersByName('x.hu', 5))).toEqual([]);
      expect(ids(await s.usersByName('%', 5))).toEqual(['u2']);
      expect(ids(await s.usersByName('a', 1))).toEqual(['u2']);
    });

    it('locations: changed all or nothing; the list sees every change and is read only', async () => {
      const s = await make();
      const doc = aLocation('l1', { name: 'Gábor „bár” 🎯' });
      await s.createLocation(doc);
      expect(await s.getLocation('l1')).toMatchObject(doc);
      expect(await s.getLocation('l9')).toBeNull();
      expect((await s.listLocations())[0].name).toBe(doc.name);
      const r = await s.updateLocation('l1', (d) => ((d.name = 'Új'), 42));
      expect(r).toMatchObject({ result: 42, doc: { name: 'Új' } });
      await expect(s.updateLocation('l1', (d) => { d.name = 'Rossz'; throw new Error('rule'); })).rejects.toThrow('rule');
      expect((await s.getLocation('l1'))!.name).toBe('Új');
      const [listed] = await s.listLocations();
      expect(listed.name).toBe('Új');
      expect(() => (listed.name = 'x')).toThrow();
      expect(await s.updateLocation('l9', () => 1)).toBeNull();
    });

    it('a location and the log of its change are written together, or neither', async () => {
      const s = await make();
      await s.createLocation(aLocation('l1', { name: 'Régi' }));
      await s.updateLocation('l1', (d, logWith) => {
        d.name = 'Új';
        logWith({ at: 5, kind: 'bar_open', locationId: 'l1', by: 'a' });
        logWith({ at: 5, kind: 'end', locationId: 'l1', tableId: 't1', userId: 'b', bookingId: 'x', data: { reason: 'close' } });
      });
      const written = [
        { at: 5, kind: 'end', locationId: 'l1', tableId: 't1', userId: 'b', bookingId: 'x', data: { reason: 'close' } },
        { at: 5, kind: 'bar_open', locationId: 'l1', by: 'a' },
      ];
      expect(await s.events({})).toEqual(written);

      const unwritable = { toJSON: () => { throw new Error('unwritable'); } };
      const broken = s.updateLocation('l1', (d, logWith) => {
        d.name = 'Rossz';
        logWith({ at: 6, kind: 'lock', locationId: 'l1' });
        logWith({ at: 6, kind: 'unlock', locationId: 'l1', data: unwritable });
      });
      await expect(broken).rejects.toThrow();
      const refused = s.updateLocation('l1', (_d, logWith) => {
        logWith({ at: 7, kind: 'lock', locationId: 'l1' });
        throw new Error('rule');
      });
      await expect(refused).rejects.toThrow('rule');
      expect((await s.getLocation('l1'))!.name).toBe('Új');
      expect(await s.events({})).toEqual(written);
    });

    it('users, events and games: what is made or changed, and its line in the log, together or neither', async () => {
      const s = await make();
      const line = (at: number): LogEvent => ({ at, kind: 'role', by: 'a', data: { at } });
      const unwritable: LogEvent = { at: 9, kind: 'role', data: { toJSON: () => { throw new Error('unwritable'); } } };
      const made = {
        user: (log: LogEvent[]) => s.createUser(aUser('a'), log),
        location: (log: LogEvent[]) => s.createLocation(aLocation('l1'), log),
        event: (log: LogEvent[]) => s.createPlayEvent(anEvent('e1', 'l1', 1000), log),
        game: (log: LogEvent[]) => s.createGame(aGame('g1', ['a'], 1), log),
      };
      for (const make of Object.values(made)) await expect(make([line(1), unwritable])).rejects.toThrow();
      const stored = () => Promise.all([s.getUser('a'), s.getLocation('l1'), s.getPlayEvent('e1'), s.getGame('g1')]);
      expect(await stored()).toEqual([null, null, null, null]);
      expect(await s.events({})).toEqual([]);

      for (const make of Object.values(made)) await make([line(1)]);
      for (const make of [made.user, made.event, made.game]) expect(await make([line(2)])).toBe(false); // there already: nothing to log
      expect(await s.events({})).toEqual([line(1), line(1), line(1), line(1)]);

      const before = await stored();
      const changes = (e: LogEvent) => [
        s.updateUser('a', (u, logWith) => (logWith(e), { ...u, name: 'Új' })),
        s.updatePlayEvent('e1', (ev, logWith) => (logWith(e), void (ev.name = 'Új'))),
        s.updateGame('g1', (g, logWith) => (logWith(e), void (g.score = [1, 1]))),
      ];
      for (const r of await Promise.allSettled(changes(unwritable))) expect(r).toMatchObject({ status: 'rejected' });
      expect(await stored()).toEqual(before);
      expect(await s.events({})).toHaveLength(4);
      await Promise.all(changes(line(3)));
      expect((await stored()).map((x) => x && 'name' in x && x.name)).toEqual(['Új', before[1]!.name, 'Új', false]);
      expect((await s.events({})).slice(0, 3)).toEqual([line(3), line(3), line(3)]);
    });

    it('a QR code leads to its location; a replaced or removed one nowhere', async () => {
      const s = await make();
      await Promise.all([s.createLocation(aLocation('l1')), s.createLocation(aLocation('l2')), s.createLocation(aLocation('l3', { tables: [] }))]);
      expect(await s.locationOfQr('qr-l1-1')).toBe('l1');
      expect(await s.locationOfQr('qr-l2-1')).toBe('l2');
      await s.updateLocation('l1', (d) => {
        d.tables[0].qrToken = 'new-1';
        d.tables.push({ ...d.tables[0], id: 'l1-t2', qrToken: 'new-2' });
      });
      expect(await Promise.all(['qr-l1-1', 'new-1', 'new-2'].map((t) => s.locationOfQr(t)))).toEqual([null, 'l1', 'l1']);
      await s.updateLocation('l1', (d) => void (d.tables = []));
      expect(await s.locationOfQr('new-1')).toBeNull();
    });

    it('QR codes that differ only in case are different codes', async () => {
      const s = await make();
      const table = aLocation('x').tables[0];
      await s.createLocation(aLocation('l1', { tables: [{ ...table, qrToken: 'AbCdEf' }] }));
      await s.createLocation(aLocation('l2', { tables: [{ ...table, qrToken: 'aBcDeF' }] }));
      expect(await s.locationOfQr('AbCdEf')).toBe('l1');
      expect(await s.locationOfQr('aBcDeF')).toBe('l2');
      expect(await s.locationOfQr('abcdef')).toBeNull();
    });

    it('of many taking the same table at once, one gets it', async () => {
      const s = await make();
      await s.createLocation(aLocation('l1'));
      const take = (who: string) =>
        s.updateLocation('l1', (d) => {
          if (d.visitors?.table) throw new Error('taken');
          d.visitors = { table: 1, [who]: 1 };
        });
      const r = await Promise.allSettled(Array.from({ length: 15 }, (_, i) => take(`u${i}`)));
      expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
      expect(r.flatMap((x) => (x.status === 'rejected' ? [x.reason.message] : []))).toEqual(Array(14).fill('taken'));
      expect(Object.keys((await s.getLocation('l1'))!.visitors!)).toHaveLength(2);
    });

    it('many new locations, and new tables at several of them, at the same time', async () => {
      const s = await make();
      const n = Array.from({ length: 10 }, (_, i) => `l${i}`);
      await Promise.all(n.map((id) => s.createLocation(aLocation(id))));
      await Promise.all(n.map((id) => s.updateLocation(id, (d) => void d.tables.push({ ...d.tables[0], id: `${id}-t2`, qrToken: `qr-${id}-2` }))));
      expect(await Promise.all(n.map((id) => s.locationOfQr(`qr-${id}-2`)))).toEqual(n);
      expect(await s.listLocations()).toHaveLength(10);
    });

    it('events: by start time, filtered, changed all or nothing', async () => {
      const s = await make();
      const e2 = anEvent('e2', 'l1', 2000, { name: 'Kupa 🏆' });
      await s.createPlayEvent(e2);
      expect(await s.createPlayEvent(anEvent('e1', 'l1', 1000))).toBe(true);
      expect(await s.createPlayEvent(anEvent('e1', 'l2', 9000))).toBe(false); // the first one stays
      await s.createPlayEvent(anEvent('e3', 'l2', 3000));
      expect(await s.getPlayEvent('e2')).toEqual(e2);
      expect(await s.getPlayEvent('e9')).toBeNull();
      expect(ids(await s.listPlayEvents())).toEqual(['e1', 'e2', 'e3']);
      expect(ids(await s.listPlayEvents({ newestFirst: true, limit: 2 }))).toEqual(['e3', 'e2']);
      expect(ids(await s.listPlayEvents({ locationId: 'l1' }))).toEqual(['e1', 'e2']);
      expect(ids(await s.listPlayEvents({ startsFrom: 2000, startsBefore: 3000 }))).toEqual(['e2']);
      expect(await s.listPlayEvents({ limit: 0 })).toEqual([]);
      expect(await s.updatePlayEvent('e1', (ev) => ((ev.startsAt = 9000), 'ok'))).toMatchObject({ result: 'ok', ev: { startsAt: 9000 } });
      expect(ids(await s.listPlayEvents())).toEqual(['e2', 'e3', 'e1']);
      await expect(s.updatePlayEvent('e1', (ev) => { ev.name = 'x'; throw new Error('no'); })).rejects.toThrow('no');
      expect((await s.getPlayEvent('e1'))!.name).toBe('e1');
      expect(await s.updatePlayEvent('e9', () => 1)).toBeNull();
      const [first] = await s.listPlayEvents();
      expect(() => (first.name = 'x')).toThrow();
    });

    it('the log: newest first, also within the same moment; every filter; purged by time', async () => {
      const s = await make();
      const a = { at: 10, kind: 'book', locationId: 'l1', tableId: 't1', userId: 'u1', by: 'u1', bookingId: 'b1', data: { note: 'ő 🎯', n: 1 } } as const;
      await s.log(a);
      await s.log({ at: 20, kind: 'end', locationId: 'l1', tableId: 't2', userId: 'u2' });
      await s.log({ at: 20, kind: 'report', locationId: 'l2', tableId: 't1', userId: 'u1' });
      await s.log({ at: 30, kind: 'book' });
      const kinds = async (q: Parameters<Storage['events']>[0]) => (await s.events(q)).map((e) => `${e.at}${e.kind}`);
      expect(await kinds({})).toEqual(['30book', '20report', '20end', '10book']);
      expect((await s.events({ to: 20 }))[0]).toEqual(a);
      expect(await kinds({ limit: 2 })).toEqual(['30book', '20report']);
      expect(await kinds({ locationId: 'l1' })).toEqual(['20end', '10book']);
      expect(await kinds({ tableId: 't1' })).toEqual(['20report', '10book']);
      expect(await kinds({ userId: 'u1', kinds: ['book'] })).toEqual(['10book']);
      expect(await kinds({ kinds: ['book', 'end'] })).toEqual(['30book', '20end', '10book']);
      expect(await kinds({ kinds: [] })).toEqual([]);
      expect(await kinds({ from: 20, to: 30 })).toEqual(['20report', '20end']);
      expect(await s.purgeLog(20)).toBe(1);
      expect(await kinds({})).toEqual(['30book', '20report', '20end']);
    });

    it('pictures: the same bytes back, also a big one; by owner', async () => {
      const s = await make();
      const data = Uint8Array.from({ length: 1_500_000 }, (_, i) => (i * 7) % 256);
      await s.putImage({ id: 'i1', kind: 'avatar', ownerId: 'u1', data, createdAt: 5 });
      await s.putImage({ id: 'i2', kind: 'location', ownerId: 'l1', data: data.slice(0, 3), createdAt: 6 });
      const back = (await s.getImage('i1'))!;
      expect({ ...back, data: 0 }).toEqual({ id: 'i1', kind: 'avatar', ownerId: 'u1', data: 0, createdAt: 5 });
      expect(Buffer.compare(back.data, data)).toBe(0);
      expect(await s.imageIds('u1')).toEqual(['i1']);
      expect(await s.imageIds('u2')).toEqual([]);
      const made = async (from: number, before: number) => (await s.imagesMade(from, before)).sort((a, b) => a.id.localeCompare(b.id));
      expect(await made(5, 7)).toEqual([{ id: 'i1', kind: 'avatar', ownerId: 'u1' }, { id: 'i2', kind: 'location', ownerId: 'l1' }]);
      expect(await made(6, 7)).toEqual([{ id: 'i2', kind: 'location', ownerId: 'l1' }]);
      expect(await made(5, 6)).toEqual([{ id: 'i1', kind: 'avatar', ownerId: 'u1' }]);
      await s.deleteImage('i1');
      await s.deleteImage('i1');
      expect(await s.getImage('i1')).toBeNull();
    });

    it('feedback: newest first, one user’s, changed, deleted', async () => {
      const s = await make();
      const f = (id: string, userId: string, createdAt: number): Feedback => ({ id, userId, kind: 'bug', text: 'Hiba 🐛', imageIds: [], createdAt });
      for (const x of [f('f1', 'u1', 1), f('f2', 'u2', 2), f('f3', 'u1', 3)]) await s.createFeedback(x);
      expect(ids(await s.listFeedback())).toEqual(['f3', 'f2', 'f1']);
      expect(ids(await s.listFeedback({ userId: 'u1' }))).toEqual(['f3', 'f1']);
      expect(ids(await s.listFeedback({ userId: 'u1', limit: 1 }))).toEqual(['f3']);
      expect(await s.updateFeedback('f1', (x) => ({ ...x, doneAt: 9 }))).toEqual({ ...f('f1', 'u1', 1), doneAt: 9 });
      expect(await s.updateFeedback('f9', (x) => x)).toBeNull();
      await s.deleteFeedback('f3');
      expect(ids(await s.listFeedback())).toEqual(['f2', 'f1']);
    });

    it('table types and sports: the oldest first; put again, changed', async () => {
      const s = await make();
      const t = (id: string, createdAt: number): TableType => ({ id, brand: 'Garlando', model: id, status: 'pending', createdAt });
      await s.putTableType(t('b', 2));
      await s.putTableType(t('a', 1));
      await s.putTableType({ ...t('b', 2), status: 'approved' });
      expect(await s.listTableTypes()).toEqual([t('a', 1), { ...t('b', 2), status: 'approved' }]);
      await s.deleteTableType('a');
      expect(ids(await s.listTableTypes())).toEqual(['b']);
      const sport = { id: 'x_1', name: 'Bowling', icon: '🎳', createdAt: 2, createdBy: 'a' } as const;
      await s.putSport(sport);
      await s.putSport({ ...sport, id: 'x_0', createdAt: 1 });
      await s.putSport({ ...sport, deletedAt: 5 });
      expect(await s.listSports()).toEqual([{ ...sport, id: 'x_0', createdAt: 1 }, { ...sport, deletedAt: 5 }]);
    });

    it('table types and sports are stored with their lines in the log, or neither is', async () => {
      const s = await make();
      const line = (at: number): LogEvent => ({ at, kind: 'sport', by: 'a', data: { at } });
      const unwritable: LogEvent = { at: 9, kind: 'sport', data: { toJSON: () => { throw new Error('unwritable'); } } };
      const type: TableType = { id: 't', brand: 'Garlando', model: 'X', status: 'approved', createdAt: 1 };
      const sport = { id: 'x_1', name: 'Bowling', icon: '🎳', createdAt: 1, createdBy: 'a' } as const;
      const stored = async () => [await s.listTableTypes(), await s.listSports(), await s.events({})];

      for (const put of [() => s.putTableType(type, [line(1), unwritable]), () => s.putSport(sport, [line(1), unwritable])]) await expect(put()).rejects.toThrow();
      expect(await stored()).toEqual([[], [], []]);
      await s.putTableType(type, [line(1)]);
      await s.putSport(sport, [line(2)]);
      await expect(s.deleteTableType('t', [unwritable])).rejects.toThrow();
      expect(await stored()).toEqual([[type], [sport], [line(2), line(1)]]);
      await s.deleteTableType('t', [line(3)]);
      expect(await stored()).toEqual([[], [sport], [line(3), line(2), line(1)]]);
    });

    it('games: newest first, by player, booking, place and time; nicknames cleared after their time', async () => {
      const s = await make();
      const g1 = aGame('g1', ['u1'], 10);
      expect(await s.createGame(g1)).toBe(true);
      expect(await s.createGame({ ...g1, score: [0, 0] })).toBe(false); // the first one stays
      await s.createGame(aGame('g2', ['u1', 'u2'], 20, { bookingId: 'b2', locationId: 'l2' }));
      await s.createGame(aGame('g3', ['u11'], 30));
      expect(await s.getGame('g1')).toEqual(g1);
      expect(await s.getGame('g9')).toBeNull();
      expect(ids(await s.listGames({}))).toEqual(['g3', 'g2', 'g1']);
      expect(ids(await s.listGames({ userId: 'u1' }))).toEqual(['g2', 'g1']);
      expect(ids(await s.listGames({ userId: 'u_' }))).toEqual([]);
      expect(ids(await s.listGames({ bookingId: 'b1' }))).toEqual(['g3', 'g1']);
      expect(ids(await s.listGames({ locationId: 'l2' }))).toEqual(['g2']);
      expect(ids(await s.listGames({ from: 20, limit: 1 }))).toEqual(['g3']);
      expect(await s.updateGame('g3', (g) => ((g.userIds = ['u5']), 1))).toMatchObject({ result: 1, game: { userIds: ['u5'] } });
      expect(ids(await s.listGames({ userId: 'u5' }))).toEqual(['g3']);
      expect(await s.updateGame('g9', () => 1)).toBeNull();
      await expect(s.updateGame('g3', () => { throw new Error('no'); })).rejects.toThrow('no');
      expect(await s.clearLocalNames(25)).toBe(2);
      expect(await s.clearLocalNames(25)).toBe(0);
      expect((await s.getGame('g1'))!.sides[1][0].name).toBe('');
      expect((await s.getGame('g3'))!.sides[1][0].name).toBe('Béla');
    });
  });
}
