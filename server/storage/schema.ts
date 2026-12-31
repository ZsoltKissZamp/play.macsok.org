// The tables of the database, and the steps that bring one from any earlier state to today's.
import type mysql from 'mysql2/promise';

export interface SchemaStep {
  /** Written beside its number in play_schema, for whoever looks at the database. */
  name: string;
  run: (db: mysql.PoolConnection) => Promise<void>;
}

/** So long, in s, a starting server waits for another one that is changing the tables. */
const LOCK_WAIT = 30;

/**
 * What was made before the steps had numbers. It looks at what is there, as it may meet no table at all,
 * the tables of any earlier release, or all of them.
 */
async function firstTables(db: mysql.PoolConnection) {
  await db.query(`CREATE TABLE IF NOT EXISTS play_users (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    email VARCHAR(255) COLLATE utf8mb4_bin NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    created_at BIGINT NOT NULL,
    data TEXT NOT NULL
  ) DEFAULT CHARSET=utf8mb4`);
  // Added later: the Google account, to find its user.
  const [googleCol] = await db.query<mysql.RowDataPacket[]>("SHOW COLUMNS FROM play_users LIKE 'google_sub'");
  if (!googleCol.length) await db.query('ALTER TABLE play_users ADD COLUMN google_sub VARCHAR(64) NULL UNIQUE');
  await db.query(`CREATE TABLE IF NOT EXISTS play_locations (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    data LONGTEXT NOT NULL,
    updated_at BIGINT NOT NULL
  ) DEFAULT CHARSET=utf8mb4`);
  await db.query(`CREATE TABLE IF NOT EXISTS play_qr (
    token VARCHAR(64) COLLATE utf8mb4_bin NOT NULL PRIMARY KEY,
    location_id VARCHAR(64) NOT NULL,
    INDEX (location_id)
  ) DEFAULT CHARSET=utf8mb4`);
  // Emails and QR codes are compared letter by letter. The tables made before took "é" for "e" (one
  // person's address could find another's account), and "A" for "a".
  for (const [table, column, type] of [['play_users', 'email', 'VARCHAR(255)'], ['play_qr', 'token', 'VARCHAR(64)']]) {
    const [cols] = await db.query<mysql.RowDataPacket[]>(`SHOW FULL COLUMNS FROM ${table} LIKE '${column}'`);
    if (cols[0].Collation !== 'utf8mb4_bin') await db.query(`ALTER TABLE ${table} MODIFY ${column} ${type} CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL`);
  }
  await db.query(`CREATE TABLE IF NOT EXISTS play_events (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    at BIGINT NOT NULL,
    kind VARCHAR(32) NOT NULL,
    location_id VARCHAR(64) NULL,
    table_id VARCHAR(64) NULL,
    user_id VARCHAR(64) NULL,
    data TEXT NOT NULL,
    INDEX (location_id, at),
    INDEX (table_id, at),
    INDEX (user_id, at)
  ) DEFAULT CHARSET=utf8mb4`);

  // `play_events` is the log; the gatherings are documents like the locations.
  await db.query(`CREATE TABLE IF NOT EXISTS play_event_docs (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    location_id VARCHAR(64) NOT NULL,
    starts_at BIGINT NOT NULL,
    data LONGTEXT NOT NULL,
    updated_at BIGINT NOT NULL,
    INDEX (location_id, starts_at),
    INDEX (starts_at)
  ) DEFAULT CHARSET=utf8mb4`);

  // Pictures (JPEG, at most MAX_IMAGE_BYTES): in the database, so a deploy or a backup keeps them.
  await db.query(`CREATE TABLE IF NOT EXISTS play_images (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    kind VARCHAR(16) NOT NULL,
    owner_id VARCHAR(64) NOT NULL,
    data MEDIUMBLOB NOT NULL,
    created_at BIGINT NOT NULL,
    INDEX (owner_id)
  ) DEFAULT CHARSET=utf8mb4`);

  // Users' feedback (the pictures with it are in play_images).
  await db.query(`CREATE TABLE IF NOT EXISTS play_feedback (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    created_at BIGINT NOT NULL,
    data TEXT NOT NULL,
    INDEX (created_at),
    INDEX (user_id, created_at)
  ) DEFAULT CHARSET=utf8mb4`);

  // Games played at bookings (PLAN.md 16.). user_ids: ",id1,id2," for finding a player's games;
  // has_locals: a nickname still to clear after LOCAL_NAME_DAYS.
  await db.query(`CREATE TABLE IF NOT EXISTS play_games (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    booking_id VARCHAR(64) NOT NULL,
    at BIGINT NOT NULL,
    user_ids TEXT NOT NULL,
    has_locals TINYINT NOT NULL DEFAULT 0,
    data TEXT NOT NULL,
    INDEX (booking_id),
    INDEX (at),
    INDEX (has_locals, at)
  ) DEFAULT CHARSET=utf8mb4`);

  // The table type catalog (PLAN.md 15.): a handful of rows.
  await db.query(`CREATE TABLE IF NOT EXISTS play_table_types (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    created_at BIGINT NOT NULL,
    data TEXT NOT NULL
  ) DEFAULT CHARSET=utf8mb4`);

  // The sports the admins added (PLAN.md 21.): a handful of rows.
  await db.query(`CREATE TABLE IF NOT EXISTS play_sports (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    created_at BIGINT NOT NULL,
    data TEXT NOT NULL
  ) DEFAULT CHARSET=utf8mb4`);
}

/** The hourly round deletes the log by its age, and looks in it for one kind: without these it reads all of it. */
async function logByTime(db: mysql.PoolConnection) {
  const [found] = await db.query<mysql.RowDataPacket[]>("SHOW INDEX FROM play_events WHERE Key_name = 'by_time'");
  if (!found.length) await db.query('ALTER TABLE play_events ADD INDEX by_time (at), ADD INDEX by_kind (kind, at)');
}

/**
 * In this order, each once: its number is its place here. Only ever add to the end, and only what the
 * release before can live with (a rollback keeps the database). A step cut off half way runs again from
 * its beginning, since MySQL does not take back a change of a table: IF NOT EXISTS, or a look first.
 */
const STEPS: readonly SchemaStep[] = [
  { name: 'the first tables', run: firstTables },
  { name: 'the log by time', run: logByTime },
];

/** The number of the last step done; 0: none yet. */
async function stepsDone(db: mysql.PoolConnection): Promise<number> {
  const [[row]] = await db.query<mysql.RowDataPacket[]>('SELECT MAX(step) AS last FROM play_schema');
  return Number(row.last ?? 0);
}

/** Does the steps not done yet. Two servers may start at once: one does them, the other waits. */
export async function prepareSchema(pool: mysql.Pool, steps = STEPS): Promise<void> {
  const db = await pool.getConnection();
  try {
    await db.query(`CREATE TABLE IF NOT EXISTS play_schema (
      step INT NOT NULL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      done_at BIGINT NOT NULL
    ) DEFAULT CHARSET=utf8mb4`);
    if ((await stepsDone(db)) < steps.length) await doSteps(db, steps);
    db.release();
  } catch (e) {
    db.destroy(); // the lock goes with the connection
    throw e;
  }
}

async function doSteps(db: mysql.PoolConnection, steps: readonly SchemaStep[]) {
  // Locks are the whole server's, not the database's: the name has the database in it.
  const [[lock]] = await db.query<mysql.RowDataPacket[]>("SELECT GET_LOCK(CONCAT('play_', MD5(DATABASE())), ?) AS got", [LOCK_WAIT]);
  if (lock.got !== 1) throw new Error(`database: another server has been changing the tables for ${LOCK_WAIT} s`);
  // Asked again: the other server may have done them while this one waited.
  for (let step = (await stepsDone(db)) + 1; step <= steps.length; step++) {
    const { name, run } = steps[step - 1];
    try {
      await run(db);
    } catch (e) {
      throw new Error(`database: step ${step} (${name}) failed`, { cause: e });
    }
    await db.query('INSERT INTO play_schema (step, name, done_at) VALUES (?, ?, ?)', [step, name, Date.now()]);
  }
  await db.query("SELECT RELEASE_LOCK(CONCAT('play_', MD5(DATABASE())))");
}
