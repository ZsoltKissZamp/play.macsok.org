// The numbered steps of the database's tables: from an empty database, from an earlier release's and from
// today's, one server or two. Only with a real database: npm run test:db.
import mysql from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import { mysqlStorage } from '../../server/storage';
import { prepareSchema, type SchemaStep } from '../../server/storage/schema';
import { type DbConfig, freshDb, hasTestDb, sql } from '../helpers/testDb';

/** What the live site had before the steps were numbered, at its oldest: no Google login, "é" the same as "e". */
const OLDEST = [
  `CREATE TABLE play_users (id VARCHAR(64) NOT NULL PRIMARY KEY, email VARCHAR(255) NOT NULL UNIQUE, name VARCHAR(255) NOT NULL,
   created_at BIGINT NOT NULL, data TEXT NOT NULL) DEFAULT CHARSET=utf8mb4`,
  'CREATE TABLE play_qr (token VARCHAR(64) NOT NULL PRIMARY KEY, location_id VARCHAR(64) NOT NULL, INDEX (location_id)) DEFAULT CHARSET=utf8mb4',
];

/** Every column and index there is, without the order they came in. */
async function schemaOf({ database }: DbConfig) {
  const columns = await sql(
    `SELECT table_name AS t, column_name AS c, column_type AS type, is_nullable AS nullable, collation_name AS collation, column_key AS k, extra
     FROM information_schema.columns WHERE table_schema = ? ORDER BY table_name, column_name`, [database]);
  const indexes = await sql(
    'SELECT table_name AS t, index_name AS i, seq_in_index AS n, column_name AS c, non_unique AS many FROM information_schema.statistics WHERE table_schema = ? ORDER BY 1, 2, 3', [database]);
  return { columns, indexes };
}

const stepsIn = async ({ database }: DbConfig) => (await sql('SELECT step, name FROM play_schema ORDER BY step', [], database)).map((r) => [r.step, r.name]);

describe.skipIf(!hasTestDb)('the steps of the database', () => {
  const pools: mysql.Pool[] = [];
  afterEach(() => Promise.all(pools.splice(0).map((p) => p.end())));
  const poolOf = (db: DbConfig) => (pools.push(mysql.createPool(db)), pools.at(-1)!);

  it('an empty, an old and a present database come to the same tables, once', async () => {
    const [empty, old, present] = [await freshDb(), await freshDb(), await freshDb()];
    for (const create of OLDEST) await sql(create, [], old.database);
    // As every release before this one left it: all the tables, and no numbers.
    await mysqlStorage(present);
    await sql('DROP TABLE play_schema', [], present.database);

    for (const db of [empty, old, present]) await mysqlStorage(db);
    const wanted = await schemaOf(empty);
    expect(new Set(wanted.columns.map((c) => c.t)).size).toBe(11);
    expect(await schemaOf(old)).toEqual(wanted);
    expect(await schemaOf(present)).toEqual(wanted);
    for (const db of [empty, old, present]) expect(await stepsIn(db)).toEqual([[1, 'the first tables'], [2, 'the log by time']]);
  });

  /** A step that fails if it is done twice, and takes a while. */
  const addTable = (name: string): SchemaStep => ({
    name,
    run: async (db) => {
      await db.query('SELECT SLEEP(0.1)');
      await db.query(`CREATE TABLE ${name} (id INT)`);
    },
  });

  it('five servers starting at once do each step once, in order', async () => {
    const db = await freshDb();
    const steps = ['one', 'two', 'three'].map(addTable);
    await Promise.all(Array.from({ length: 5 }, () => prepareSchema(poolOf(db), steps)));
    expect(await stepsIn(db)).toEqual([[1, 'one'], [2, 'two'], [3, 'three']]);
  });

  it('only what is new is done; a release rolled back leaves the later steps alone', async () => {
    const db = await freshDb();
    const [one, two] = ['one', 'two'].map(addTable);
    await prepareSchema(poolOf(db), [one]);
    await prepareSchema(poolOf(db), [one, two]);
    await prepareSchema(poolOf(db), [one]);
    expect(await stepsIn(db)).toEqual([[1, 'one'], [2, 'two']]);
  });

  it('one that fails stops the start and says which; the next start goes on from there', async () => {
    const db = await freshDb();
    const broken: SchemaStep = { name: 'two', run: async (c) => void (await c.query('ALTER TABLE nothing ADD x INT')) };
    const failure = await prepareSchema(poolOf(db), [addTable('one'), broken]).catch((e: unknown) => e as Error);
    expect(failure).toMatchObject({ message: 'database: step 2 (two) failed', cause: { code: 'ER_NO_SUCH_TABLE' } });
    // Its lock is gone too: nobody has to wait for it.
    await prepareSchema(poolOf(db), [addTable('one'), addTable('two')]);
    expect(await stepsIn(db)).toEqual([[1, 'one'], [2, 'two']]);
  });
});
