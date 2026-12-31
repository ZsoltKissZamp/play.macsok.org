import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mysql from 'mysql2/promise';
import { afterAll, describe, expect, it } from 'vitest';
import { memoryStorage, mysqlStorage } from '../../server/storage';
import { aGame, aLocation, anEvent, aUser } from '../helpers/docs';
import { freshDb, hasTestDb, sql } from '../helpers/testDb';
import { storageContract } from './contract';

const dir = mkdtempSync(join(tmpdir(), 'play-storage-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

storageContract('memory', async () => memoryStorage());

it('the JSON file: everything is there after a restart', async () => {
  const file = join(dir, 'data.json');
  const s = memoryStorage(file);
  await s.createUser(aUser('a'));
  await s.createLocation(aLocation('l1'));
  await s.createPlayEvent(anEvent('e1', 'l1', 5));
  await s.createGame(aGame('g1', ['a'], 5));
  await s.log({ at: 1, kind: 'book' });
  await s.createFeedback({ id: 'f1', userId: 'a', kind: 'bug', text: 'x', imageIds: [], createdAt: 1 });
  await s.putTableType({ id: 't', brand: 'B', model: '', status: 'approved', createdAt: 1 });
  await s.putSport({ id: 'x_1', name: 'S', icon: '🎳', createdAt: 1, createdBy: 'a' });
  await s.putImage({ id: 'i1', kind: 'avatar', ownerId: 'a', data: new Uint8Array([1, 2, 255]), createdAt: 1 });
  const again = memoryStorage(file);
  expect([(await again.getUser('a'))?.id, (await again.getLocation('l1'))?.id, (await again.getPlayEvent('e1'))?.id, (await again.getGame('g1'))?.id]).toEqual(['a', 'l1', 'e1', 'g1']);
  expect([(await again.events({})).length, (await again.listFeedback()).length, (await again.listTableTypes()).length, (await again.listSports()).length]).toEqual([1, 1, 1, 1]);
  expect([...(await again.getImage('i1'))!.data]).toEqual([1, 2, 255]);
});

// The real database: npm run test:db. Without one these are shown as skipped.
describe.skipIf(!hasTestDb)('MySQL', () => {
  storageContract('MySQL', async () => mysqlStorage(await freshDb()));

  it('two servers on one database see each other’s changes at once', async () => {
    const db = await freshDb();
    const a = await mysqlStorage(db);
    const b = await mysqlStorage(db);
    await a.createLocation(aLocation('l1'));
    await a.createPlayEvent(anEvent('e1', 'l1', 5));
    for (let i = 0; i < 10; i++) {
      const [w, r] = i % 2 ? [a, b] : [b, a];
      await w.updateLocation('l1', (d) => void (d.name = `N${i}`));
      await w.updatePlayEvent('e1', (e) => void (e.name = `E${i}`));
      expect((await r.listLocations())[0].name).toBe(`N${i}`);
      expect((await r.listPlayEvents())[0].name).toBe(`E${i}`);
    }
    const r = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).updateLocation('l1', (d) => (d.barChangedAt += 1))));
    expect(new Set(r.map((x) => x!.result)).size).toBe(20);
  });

  it('the old log goes without reading what is kept, and in parts', async () => {
    const db = await freshDb();
    const s = await mysqlStorage(db);
    // Kept lines are the most of it, as on the live site: an index is of no use for deleting nearly all.
    const lines = Array.from({ length: 12_000 }, (_, i) => [i, 'book', '{}']);
    await sql('INSERT INTO play_events (at, kind, data) VALUES ?', [lines], db.database);
    await sql('ANALYZE TABLE play_events', [], db.database);
    const other = await mysql.createConnection(db);
    try {
      // A line that is just being written: whoever reads through the whole table waits for it.
      await other.beginTransaction();
      await other.query("INSERT INTO play_events (at, kind, data) VALUES (20000, 'lock', '{}')");
      expect(await s.purgeLog(1500)).toBe(1500);
      expect(await s.purgeLog(1500)).toBe(0);
      await other.commit();
    } finally {
      await other.end();
    }
    const [left] = await sql('SELECT COUNT(*) AS n, MIN(at) AS first FROM play_events', [], db.database);
    expect([Number(left.n), Number(left.first)]).toEqual([10_501, 1500]);
  });

  it('the database does not take the log: the location stays as it was', async () => {
    const db = await freshDb();
    const s = await mysqlStorage(db);
    await s.createLocation(aLocation('l1', { name: 'Régi' }));
    await sql('RENAME TABLE play_events TO away', [], db.database);
    await expect(s.updateLocation('l1', (d, logWith) => ((d.name = 'Új'), logWith({ at: 1, kind: 'lock' })))).rejects.toThrow('play_events');
    expect((await s.getLocation('l1'))!.name).toBe('Régi');
  });

  it('two servers may start at the same time, and again on what is there', async () => {
    const db = await freshDb();
    const [a] = await Promise.all([mysqlStorage(db), mysqlStorage(db)]);
    await a.createUser(aUser('a'));
    expect((await (await mysqlStorage(db)).getUser('a'))?.id).toBe('a');
  });

  it('a users table from before the Google login gets its column, and keeps its users', async () => {
    const db = await freshDb();
    await sql(
      `CREATE TABLE play_users (id VARCHAR(64) NOT NULL PRIMARY KEY, email VARCHAR(255) NOT NULL UNIQUE, name VARCHAR(255) NOT NULL,
       created_at BIGINT NOT NULL, data TEXT NOT NULL) DEFAULT CHARSET=utf8mb4`, [], db.database);
    await sql('INSERT INTO play_users VALUES (?, ?, ?, ?, ?)', ['old', 'old@x.hu', 'Old', 1, JSON.stringify(aUser('old'))], db.database);
    const s = await mysqlStorage(db);
    await s.updateUser('old', (u) => ({ ...u, googleSub: 'g' }));
    expect((await s.getUserByGoogle('g'))?.id).toBe('old');
    // Its addresses are compared letter by letter from now on.
    expect(await s.createUser(aUser('new', { email: 'öld@x.hu' }))).toBe(true);
    expect((await s.getUserByEmail('old@x.hu'))?.id).toBe('old');
  });

  it('what does not fit is refused, not cut off', async () => {
    const s = await mysqlStorage(await freshDb());
    await s.createUser(aUser('a'));
    await expect(s.updateUser('a', (u) => ({ ...u, banNote: 'x'.repeat(70_000) }))).rejects.toThrow();
    expect((await s.getUser('a'))?.banNote).toBeUndefined();
  });

  it('the server’s own start can be repeated on tables from before, with their codes', async () => {
    const db = await freshDb();
    await sql('CREATE TABLE play_qr (token VARCHAR(64) NOT NULL PRIMARY KEY, location_id VARCHAR(64) NOT NULL, INDEX (location_id)) DEFAULT CHARSET=utf8mb4', [], db.database);
    await sql("INSERT INTO play_qr VALUES ('AbC', 'l1')", [], db.database);
    const s = await mysqlStorage(db);
    expect(await s.locationOfQr('AbC')).toBe('l1');
    expect(await s.locationOfQr('abc')).toBeNull();
    expect(await (await mysqlStorage(db)).locationOfQr('AbC')).toBe('l1');
  });
});
