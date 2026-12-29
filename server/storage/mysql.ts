// MySQL / MariaDB: production.
import mysql from 'mysql2/promise';
import { clearLocalNames } from '../../shared/games/games';
import { upgradeDoc } from '../../shared/logic';
import type { EventKind, Feedback, Game, LocationDoc, LogEvent, PlayEvent, CustomSport, TableType, User } from '../../shared/types';
import { docCache } from '../docCache';
import type { Storage, StoredImage } from './types';
import { likeEscape, norm, worksAt } from './util';

export async function mysqlStorage(config: mysql.PoolOptions): Promise<Storage> {
  const pool = mysql.createPool({ ...config, connectionLimit: 5, charset: 'utf8mb4' });
  await pool.query(`CREATE TABLE IF NOT EXISTS play_users (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    email VARCHAR(255) COLLATE utf8mb4_bin NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    created_at BIGINT NOT NULL,
    data TEXT NOT NULL
  ) DEFAULT CHARSET=utf8mb4`);
  // Added later: the Google account, to find its user.
  const [googleCol] = await pool.query<mysql.RowDataPacket[]>("SHOW COLUMNS FROM play_users LIKE 'google_sub'");
  if (!googleCol.length)
    await pool.query('ALTER TABLE play_users ADD COLUMN google_sub VARCHAR(64) NULL UNIQUE').catch((e: { code?: string }) => {
      if (e.code !== 'ER_DUP_FIELDNAME') throw e; // another server starting at the same time added it
    });
  await pool.query(`CREATE TABLE IF NOT EXISTS play_locations (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    data LONGTEXT NOT NULL,
    updated_at BIGINT NOT NULL
  ) DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS play_qr (
    token VARCHAR(64) COLLATE utf8mb4_bin NOT NULL PRIMARY KEY,
    location_id VARCHAR(64) NOT NULL,
    INDEX (location_id)
  ) DEFAULT CHARSET=utf8mb4`);
  // Emails and QR codes are compared letter by letter. The tables made before took "é" for "e" (one
  // person's address could find another's account), and "A" for "a".
  for (const [table, column, type] of [['play_users', 'email', 'VARCHAR(255)'], ['play_qr', 'token', 'VARCHAR(64)']]) {
    const [cols] = await pool.query<mysql.RowDataPacket[]>(`SHOW FULL COLUMNS FROM ${table} LIKE '${column}'`);
    if (cols[0].Collation !== 'utf8mb4_bin') await pool.query(`ALTER TABLE ${table} MODIFY ${column} ${type} CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL`);
  }
  await pool.query(`CREATE TABLE IF NOT EXISTS play_events (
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
  await pool.query(`CREATE TABLE IF NOT EXISTS play_event_docs (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    location_id VARCHAR(64) NOT NULL,
    starts_at BIGINT NOT NULL,
    data LONGTEXT NOT NULL,
    updated_at BIGINT NOT NULL,
    INDEX (location_id, starts_at),
    INDEX (starts_at)
  ) DEFAULT CHARSET=utf8mb4`);

  // Pictures (JPEG, at most MAX_IMAGE_BYTES): in the database, so a deploy or a backup keeps them.
  await pool.query(`CREATE TABLE IF NOT EXISTS play_images (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    kind VARCHAR(16) NOT NULL,
    owner_id VARCHAR(64) NOT NULL,
    data MEDIUMBLOB NOT NULL,
    created_at BIGINT NOT NULL,
    INDEX (owner_id)
  ) DEFAULT CHARSET=utf8mb4`);

  // Users' feedback (the pictures with it are in play_images).
  await pool.query(`CREATE TABLE IF NOT EXISTS play_feedback (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    created_at BIGINT NOT NULL,
    data TEXT NOT NULL,
    INDEX (created_at),
    INDEX (user_id, created_at)
  ) DEFAULT CHARSET=utf8mb4`);

  // Games played at bookings (PLAN.md 16.). user_ids: ",id1,id2," for finding a player's games;
  // has_locals: a nickname still to clear after LOCAL_NAME_DAYS.
  await pool.query(`CREATE TABLE IF NOT EXISTS play_games (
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
  await pool.query(`CREATE TABLE IF NOT EXISTS play_table_types (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    created_at BIGINT NOT NULL,
    data TEXT NOT NULL
  ) DEFAULT CHARSET=utf8mb4`);

  // The sports the admins added (PLAN.md 21.): a handful of rows.
  await pool.query(`CREATE TABLE IF NOT EXISTS play_sports (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    created_at BIGINT NOT NULL,
    data TEXT NOT NULL
  ) DEFAULT CHARSET=utf8mb4`);

  type Rows = mysql.RowDataPacket[];
  const gameUsers = (g: Game) => `,${g.userIds.join(',')},`;
  const hasLocals = (g: Game) => (g.sides.some((s) => s.some((p) => p.local && p.name)) ? 1 : 0);
  const evOf = (r: mysql.RowDataPacket) => JSON.parse(r.data as string) as PlayEvent;
  // Every change gives a row a later updated_at (never the same), so it tells the versions apart.
  const versionOf = (r: mysql.RowDataPacket) => ({ id: r.id as string, rev: Number(r.updated_at) });
  const locationCache = docCache<LocationDoc>(async (ids) => {
    const [rows] = await pool.query<Rows>('SELECT id, updated_at, data FROM play_locations WHERE id IN (?)', [ids]);
    return rows.map((r) => ({ ...versionOf(r), doc: upgradeDoc(JSON.parse(r.data as string) as LocationDoc) }));
  }, 2000);
  const eventCache = docCache<PlayEvent>(async (ids) => {
    const [rows] = await pool.query<Rows>('SELECT id, updated_at, data FROM play_event_docs WHERE id IN (?)', [ids]);
    return rows.map((r) => ({ ...versionOf(r), doc: evOf(r) }));
  }, 500);
  const userOf = (r: mysql.RowDataPacket) => JSON.parse(r.data as string) as User;
  const inTransaction = async <R>(fn: (conn: mysql.PoolConnection) => Promise<R>): Promise<R> => {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const r = await fn(conn);
      await conn.commit();
      return r;
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  };
  const isTaken = (e: unknown) => (e as { code?: string }).code === 'ER_DUP_ENTRY';
  /** Adds a row; false if there is one with its id. */
  const inserted = async (sql: string, values: unknown[]): Promise<boolean> => {
    try {
      await pool.query(sql, values);
      return true;
    } catch (e) {
      if (isTaken(e)) return false;
      throw e;
    }
  };
  const tokensOf = (doc: LocationDoc) => doc.tables.map((t) => t.qrToken);
  // Only the codes that changed: deleting by location locks the gap beside its rows too, and two
  // locations changed at once would wait for each other (deadlock).
  const indexQr = async (conn: mysql.PoolConnection, id: string, before: string[], after: string[]) => {
    const gone = before.filter((x) => !after.includes(x));
    const added = after.filter((x) => !before.includes(x));
    if (gone.length) await conn.query('DELETE FROM play_qr WHERE token IN (?) AND location_id = ?', [gone, id]);
    if (added.length) await conn.query('INSERT INTO play_qr (token, location_id) VALUES ?', [added.map((x) => [x, id])]);
  };

  return {
    async ping() {
      await pool.query({ sql: 'SELECT 1', timeout: 2000 });
    },
    async createUser(u) {
      try {
        await pool.query('INSERT INTO play_users (id, email, name, created_at, data, google_sub) VALUES (?, ?, ?, ?, ?, ?)', [
          u.id,
          norm(u.email),
          u.name,
          u.createdAt,
          JSON.stringify(u),
          u.googleSub ?? null,
        ]);
        return true;
      } catch (e) {
        if (isTaken(e)) return false;
        throw e;
      }
    },
    async getUser(id) {
      const [rows] = await pool.query<Rows>('SELECT data FROM play_users WHERE id = ?', [id]);
      return rows.length ? userOf(rows[0]) : null;
    },
    async getUsers(ids) {
      if (!ids.length) return [];
      const [rows] = await pool.query<Rows>('SELECT data FROM play_users WHERE id IN (?)', [ids]);
      const found = new Map(rows.map(userOf).map((u) => [u.id, u]));
      return ids.flatMap((id) => found.get(id) ?? []);
    },
    async usersOfLocation(id) {
      // The database narrows it to those whose row mentions the location; where it does is looked at here.
      const [rows] = await pool.query<Rows>('SELECT data FROM play_users WHERE data LIKE ? ORDER BY created_at DESC', [`%"${likeEscape(id)}"%`]);
      return rows.map(userOf).filter((u) => worksAt(u, id));
    },
    async getUserByEmail(email) {
      const [rows] = await pool.query<Rows>('SELECT data FROM play_users WHERE email = ?', [norm(email)]);
      return rows.length ? userOf(rows[0]) : null;
    },
    async getUserByGoogle(sub) {
      const [rows] = await pool.query<Rows>('SELECT data FROM play_users WHERE google_sub = ?', [sub]);
      return rows.length ? userOf(rows[0]) : null;
    },
    updateUser: (id, fn) =>
      inTransaction(async (conn) => {
        const [rows] = await conn.query<Rows>('SELECT data FROM play_users WHERE id = ? FOR UPDATE', [id]);
        if (!rows.length) return null;
        const next = fn(userOf(rows[0]));
        await conn.query('UPDATE play_users SET name = ?, data = ?, google_sub = ? WHERE id = ?', [
          next.name,
          JSON.stringify(next),
          next.googleSub ?? null,
          id,
        ]);
        return next;
      }),
    async deleteUser(id) {
      await pool.query('DELETE FROM play_users WHERE id = ?', [id]);
    },
    async listUsers(q, limit = 100) {
      const s = q?.trim();
      const [rows] = s
        ? await pool.query<Rows>('SELECT data FROM play_users WHERE name LIKE ? OR email LIKE ? ORDER BY created_at DESC LIMIT ?', [
            `%${likeEscape(s)}%`,
            `%${likeEscape(s.toLowerCase())}%`,
            limit,
          ])
        : await pool.query<Rows>('SELECT data FROM play_users ORDER BY created_at DESC LIMIT ?', [limit]);
      return rows.map(userOf);
    },
    async usersByName(q, limit) {
      const [rows] = await pool.query<Rows>('SELECT data FROM play_users WHERE name LIKE ? ORDER BY created_at DESC LIMIT ?', [
        `%${likeEscape(q.trim())}%`,
        limit,
      ]);
      return rows.map(userOf);
    },

    async listLocations() {
      const [rows] = await pool.query<Rows>('SELECT id, updated_at FROM play_locations');
      return locationCache.get(rows.map(versionOf));
    },
    async getLocation(id) {
      const [rows] = await pool.query<Rows>('SELECT data FROM play_locations WHERE id = ?', [id]);
      return rows.length ? upgradeDoc(JSON.parse(rows[0].data as string) as LocationDoc) : null;
    },
    createLocation: (doc) =>
      inTransaction(async (conn) => {
        await conn.query('INSERT INTO play_locations (id, data, updated_at) VALUES (?, ?, ?)', [doc.id, JSON.stringify(doc), Date.now()]);
        await indexQr(conn, doc.id, [], tokensOf(doc));
      }),
    updateLocation: (id, fn) =>
      inTransaction(async (conn) => {
        const [rows] = await conn.query<Rows>('SELECT data FROM play_locations WHERE id = ? FOR UPDATE', [id]);
        if (!rows.length) return null;
        const doc = upgradeDoc(JSON.parse(rows[0].data as string) as LocationDoc);
        const tokens = tokensOf(doc);
        const result = fn(doc);
        await conn.query('UPDATE play_locations SET data = ?, updated_at = GREATEST(?, updated_at + 1) WHERE id = ?', [JSON.stringify(doc), Date.now(), id]);
        await indexQr(conn, id, tokens, tokensOf(doc));
        return { doc, result };
      }),
    async locationOfQr(token) {
      const [rows] = await pool.query<Rows>('SELECT location_id FROM play_qr WHERE token = ?', [token]);
      return rows.length ? (rows[0].location_id as string) : null;
    },

    async listPlayEvents(q = {}) {
      const where: string[] = [];
      const args: unknown[] = [];
      if (q.locationId) where.push('location_id = ?'), args.push(q.locationId);
      if (q.startsFrom !== undefined) where.push('starts_at >= ?'), args.push(q.startsFrom);
      if (q.startsBefore !== undefined) where.push('starts_at < ?'), args.push(q.startsBefore);
      let sql = `SELECT id, updated_at FROM play_event_docs${where.length ? ` WHERE ${where.join(' AND ')}` : ''}`;
      sql += ` ORDER BY starts_at ${q.newestFirst ? 'DESC' : 'ASC'}`;
      if (q.limit !== undefined) sql += ` LIMIT ${Math.max(0, Math.floor(q.limit))}`;
      const [rows] = await pool.query<Rows>(sql, args);
      return eventCache.get(rows.map(versionOf));
    },
    async getPlayEvent(id) {
      const [rows] = await pool.query<Rows>('SELECT data FROM play_event_docs WHERE id = ?', [id]);
      return rows.length ? evOf(rows[0]) : null;
    },
    async createPlayEvent(ev) {
      return inserted('INSERT INTO play_event_docs (id, location_id, starts_at, data, updated_at) VALUES (?, ?, ?, ?, ?)', [
        ev.id,
        ev.locationId,
        ev.startsAt,
        JSON.stringify(ev),
        Date.now(),
      ]);
    },
    updatePlayEvent: (id, fn) =>
      inTransaction(async (conn) => {
        const [rows] = await conn.query<Rows>('SELECT data FROM play_event_docs WHERE id = ? FOR UPDATE', [id]);
        if (!rows.length) return null;
        const ev = evOf(rows[0]);
        const result = fn(ev);
        await conn.query('UPDATE play_event_docs SET starts_at = ?, data = ?, updated_at = GREATEST(?, updated_at + 1) WHERE id = ?', [
          ev.startsAt,
          JSON.stringify(ev),
          Date.now(),
          id,
        ]);
        return { ev, result };
      }),

    async log(e) {
      const { at, kind, locationId, tableId, userId, ...rest } = e;
      await pool.query('INSERT INTO play_events (at, kind, location_id, table_id, user_id, data) VALUES (?, ?, ?, ?, ?, ?)', [
        at,
        kind,
        locationId ?? null,
        tableId ?? null,
        userId ?? null,
        JSON.stringify(rest),
      ]);
    },
    async purgeLog(before) {
      const [r] = await pool.query<mysql.ResultSetHeader>('DELETE FROM play_events WHERE at < ?', [before]);
      return r.affectedRows;
    },
    async events(q) {
      if (q.kinds && !q.kinds.length) return [];
      const where: string[] = [];
      const args: unknown[] = [];
      if (q.locationId) (where.push('location_id = ?'), args.push(q.locationId));
      if (q.tableId) (where.push('table_id = ?'), args.push(q.tableId));
      if (q.userId) (where.push('user_id = ?'), args.push(q.userId));
      if (q.kinds) (where.push('kind IN (?)'), args.push(q.kinds));
      if (q.from !== undefined) (where.push('at >= ?'), args.push(q.from));
      if (q.to !== undefined) (where.push('at < ?'), args.push(q.to));
      const [rows] = await pool.query<Rows>(
        `SELECT * FROM play_events ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY at DESC, id DESC LIMIT ?`,
        [...args, q.limit ?? 500],
      );
      return rows.map((r) => ({
        ...(JSON.parse(r.data as string) as Omit<LogEvent, 'at' | 'kind'>),
        at: Number(r.at),
        kind: r.kind as EventKind,
        locationId: (r.location_id as string | null) ?? undefined,
        tableId: (r.table_id as string | null) ?? undefined,
        userId: (r.user_id as string | null) ?? undefined,
      }));
    },

    async putImage(img) {
      await pool.query('INSERT INTO play_images (id, kind, owner_id, data, created_at) VALUES (?, ?, ?, ?, ?)', [
        img.id,
        img.kind,
        img.ownerId,
        Buffer.from(img.data),
        img.createdAt,
      ]);
    },
    async getImage(id) {
      const [rows] = await pool.query<Rows>('SELECT * FROM play_images WHERE id = ?', [id]);
      if (!rows.length) return null;
      const r = rows[0];
      return {
        id: r.id as string,
        kind: r.kind as StoredImage['kind'],
        ownerId: r.owner_id as string,
        data: new Uint8Array(r.data as Buffer),
        createdAt: Number(r.created_at),
      };
    },
    async deleteImage(id) {
      await pool.query('DELETE FROM play_images WHERE id = ?', [id]);
    },
    async imageIds(ownerId) {
      const [rows] = await pool.query<Rows>('SELECT id FROM play_images WHERE owner_id = ?', [ownerId]);
      return rows.map((r) => r.id as string);
    },

    async createFeedback(f) {
      await pool.query('INSERT INTO play_feedback (id, user_id, created_at, data) VALUES (?, ?, ?, ?)', [f.id, f.userId, f.createdAt, JSON.stringify(f)]);
    },
    async listFeedback(q = {}) {
      const [rows] = q.userId
        ? await pool.query<Rows>('SELECT data FROM play_feedback WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', [q.userId, q.limit ?? 500])
        : await pool.query<Rows>('SELECT data FROM play_feedback ORDER BY created_at DESC LIMIT ?', [q.limit ?? 500]);
      return rows.map((r) => JSON.parse(r.data as string) as Feedback);
    },
    updateFeedback: (id, fn) =>
      inTransaction(async (conn) => {
        const [rows] = await conn.query<Rows>('SELECT data FROM play_feedback WHERE id = ? FOR UPDATE', [id]);
        if (!rows.length) return null;
        const next = fn(JSON.parse(rows[0].data as string) as Feedback);
        await conn.query('UPDATE play_feedback SET data = ? WHERE id = ?', [JSON.stringify(next), id]);
        return next;
      }),
    async createGame(g) {
      return inserted('INSERT INTO play_games (id, booking_id, at, user_ids, has_locals, data) VALUES (?, ?, ?, ?, ?, ?)', [
        g.id,
        g.bookingId,
        g.at,
        gameUsers(g),
        hasLocals(g),
        JSON.stringify(g),
      ]);
    },
    async getGame(id) {
      const [rows] = await pool.query<Rows>('SELECT data FROM play_games WHERE id = ?', [id]);
      return rows[0] ? (JSON.parse(rows[0].data as string) as Game) : null;
    },
    updateGame: (id, fn) =>
      inTransaction(async (conn) => {
        const [rows] = await conn.query<Rows>('SELECT data FROM play_games WHERE id = ? FOR UPDATE', [id]);
        if (!rows[0]) return null;
        const game = JSON.parse(rows[0].data as string) as Game;
        const result = fn(game);
        await conn.query('UPDATE play_games SET user_ids = ?, has_locals = ?, data = ? WHERE id = ?', [gameUsers(game), hasLocals(game), JSON.stringify(game), id]);
        return { game, result };
      }),
    async listGames(q) {
      const where: string[] = [];
      const args: unknown[] = [];
      if (q.userId) where.push('user_ids LIKE ?'), args.push(`%,${likeEscape(q.userId)},%`);
      if (q.bookingId) where.push('booking_id = ?'), args.push(q.bookingId);
      // Not a column of its own: few rows, and the ranking that asks for it is kept for a minute.
      if (q.locationId) where.push('data LIKE ?'), args.push(`%"locationId":"${likeEscape(q.locationId)}"%`);
      if (q.from !== undefined) where.push('at >= ?'), args.push(q.from);
      const [rows] = await pool.query<Rows>(
        `SELECT data FROM play_games ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY at DESC LIMIT ?`,
        [...args, q.limit ?? 10_000],
      );
      return rows.map((r) => JSON.parse(r.data as string) as Game);
    },
    async clearLocalNames(before) {
      const [rows] = await pool.query<Rows>('SELECT id FROM play_games WHERE has_locals = 1 AND at < ?', [before]);
      let n = 0;
      for (const r of rows)
        await inTransaction(async (conn) => {
          const [x] = await conn.query<Rows>('SELECT data FROM play_games WHERE id = ? FOR UPDATE', [r.id]);
          if (!x[0]) return;
          const g = JSON.parse(x[0].data as string) as Game;
          if (clearLocalNames(g)) n++;
          await conn.query('UPDATE play_games SET has_locals = 0, data = ? WHERE id = ?', [JSON.stringify(g), r.id]);
        });
      return n;
    },
    async listTableTypes() {
      const [rows] = await pool.query<Rows>('SELECT data FROM play_table_types ORDER BY created_at');
      return rows.map((r) => JSON.parse(r.data as string) as TableType);
    },
    async putTableType(t) {
      await pool.query('INSERT INTO play_table_types (id, created_at, data) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)', [
        t.id,
        t.createdAt,
        JSON.stringify(t),
      ]);
    },
    async listSports() {
      const [rows] = await pool.query<Rows>('SELECT data FROM play_sports ORDER BY created_at');
      return rows.map((r) => JSON.parse(r.data as string) as CustomSport);
    },
    async putSport(s) {
      await pool.query('INSERT INTO play_sports (id, created_at, data) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)', [
        s.id,
        s.createdAt,
        JSON.stringify(s),
      ]);
    },
    async deleteTableType(id) {
      await pool.query('DELETE FROM play_table_types WHERE id = ?', [id]);
    },
    async deleteFeedback(id) {
      await pool.query('DELETE FROM play_feedback WHERE id = ?', [id]);
    },
  };
}
