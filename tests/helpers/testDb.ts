// The real database for the tests: only where TEST_DB_HOST is set (npm run test:db starts one).
// Every storage asked for gets a fresh database, named play_test_…; nothing else is touched.
import { randomBytes } from 'node:crypto';
import mysql from 'mysql2/promise';
import { memoryStorage, mysqlStorage, type Storage } from '../../server/storage';

const env = process.env;
export const hasTestDb = !!env.TEST_DB_HOST;

const server = {
  host: env.TEST_DB_HOST,
  port: Number(env.TEST_DB_PORT ?? 3306),
  user: env.TEST_DB_USER ?? 'root',
  password: env.TEST_DB_PASSWORD ?? '',
  // MySQL 8 asks for it without TLS: a throwaway server on this machine.
  allowPublicKeyRetrieval: true,
};

export type DbConfig = typeof server & { database: string };

/** One statement on a connection of its own. */
export async function sql(text: string, args: unknown[] = [], database?: string): Promise<mysql.RowDataPacket[]> {
  const conn = await mysql.createConnection({ ...server, database, charset: 'utf8mb4' });
  try {
    const [rows] = await conn.query<mysql.RowDataPacket[]>(text, args);
    return rows;
  } finally {
    await conn.end();
  }
}

export async function freshDb(): Promise<DbConfig> {
  const database = `play_test_${randomBytes(8).toString('hex')}`;
  await sql(`CREATE DATABASE ${database}`);
  return { ...server, database };
}

/** A MySQL storage usable at once: its first call waits for the database. */
export function lazyMysqlStorage(): Storage {
  const ready = freshDb().then(mysqlStorage);
  ready.catch(() => undefined); // the first call reports it
  const call = (name: keyof Storage) => async (...args: unknown[]) => ((await ready)[name] as (...a: unknown[]) => unknown)(...args);
  const names = Object.keys(memoryStorage()) as Array<keyof Storage>;
  return Object.fromEntries(names.map((name) => [name, call(name)])) as unknown as Storage;
}

/** Time for what the server does by itself, with no answer to wait for. */
export const settle = () => new Promise((r) => setTimeout(r, hasTestDb ? 300 : 20));
