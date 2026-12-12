// Where the data is kept: MySQL/MariaDB in production, memory (optionally a JSON file) for
// development and tests.
//
// Each location is one JSON document, changed under a row lock, so the booking rules
// (shared/logic.ts) always see a consistent picture. Users are one row each; the log is
// append-only.
import { readFileSync, writeFileSync } from 'node:fs';
import mysql from 'mysql2/promise';
import { clearLocalNames } from '../shared/games';
import type { EventKind, Feedback, Game, Id, LocationDoc, LogEvent, PlayEvent, TableType, User } from '../shared/types';
import { deepFreeze, docCache } from './docCache';
import { upgradeDoc } from '../shared/logic';

export interface EventQuery {
  locationId?: Id;
  tableId?: Id;
  userId?: Id;
  kinds?: EventKind[];
  from?: number;
  to?: number;
  limit?: number;
}

export interface PlayEventQuery {
  locationId?: Id;
  startsFrom?: number;
  startsBefore?: number;
  newestFirst?: boolean;
  limit?: number;
}

/** An uploaded picture: a profile picture, or a photo of a location or one of its tables. */
export interface StoredImage {
  id: Id;
  kind: 'avatar' | 'location' | 'table' | 'feedback';
  /** The user (avatar, feedback) or the location (location and table photos). */
  ownerId: Id;
  /** JPEG bytes. */
  data: Uint8Array;
  createdAt: number;
}

export interface Storage {
  /** False if the email is taken. */
  createUser(u: User): Promise<boolean>;
  getUser(id: Id): Promise<User | null>;
  getUserByEmail(email: string): Promise<User | null>;
  getUserByGoogle(sub: string): Promise<User | null>;
  updateUser(id: Id, fn: (u: User) => User): Promise<User | null>;
  /** Removes the account for good (the user asked; their traces elsewhere are anonymised first). */
  deleteUser(id: Id): Promise<void>;
  /** Newest first; `q` matches name or email. */
  listUsers(q?: string, limit?: number): Promise<User[]>;

  /** Read only, as the events' list: the documents may be shared between requests (frozen). */
  listLocations(): Promise<LocationDoc[]>;
  getLocation(id: Id): Promise<LocationDoc | null>;
  createLocation(doc: LocationDoc): Promise<void>;
  /** Changes one location atomically: `fn` changes the document it gets and returns a result. */
  updateLocation<R>(id: Id, fn: (doc: LocationDoc) => R): Promise<{ doc: LocationDoc; result: R } | null>;
  /** The location a table QR token belongs to. */
  locationOfQr(token: string): Promise<Id | null>;

  /** Gatherings (tournaments, club nights); by start time. */
  /** By start time: oldest first, or newest first with `newestFirst` (the archive). */
  listPlayEvents(q?: PlayEventQuery): Promise<PlayEvent[]>;
  getPlayEvent(id: Id): Promise<PlayEvent | null>;
  createPlayEvent(ev: PlayEvent): Promise<void>;
  /** Changes one event atomically, like updateLocation. */
  updatePlayEvent<R>(id: Id, fn: (ev: PlayEvent) => R): Promise<{ ev: PlayEvent; result: R } | null>;

  log(e: LogEvent): Promise<void>;
  /** Deletes the log before this time (the retention period); returns how many went. */
  purgeLog(before: number): Promise<number>;
  /** Newest first. */
  events(q: EventQuery): Promise<LogEvent[]>;

  putImage(img: StoredImage): Promise<void>;
  getImage(id: Id): Promise<StoredImage | null>;
  deleteImage(id: Id): Promise<void>;

  /** Users' feedback, for the admins. */
  createFeedback(f: Feedback): Promise<void>;
  /** Newest first; only this user's with `userId`. */
  listFeedback(q?: { userId?: Id; limit?: number }): Promise<Feedback[]>;
  updateFeedback(id: Id, fn: (f: Feedback) => Feedback): Promise<Feedback | null>;
  deleteFeedback(id: Id): Promise<void>;

  /** The table type catalog's own entries (the built-in ones are in shared/tableTypes.ts) and the requests. */
  listTableTypes(): Promise<TableType[]>;
  putTableType(t: TableType): Promise<void>;
  deleteTableType(id: Id): Promise<void>;

  /** Games played at bookings (PLAN.md 16.), newest first. */
  createGame(g: Game): Promise<void>;
  getGame(id: Id): Promise<Game | null>;
  updateGame<R>(id: Id, fn: (g: Game) => R): Promise<{ game: Game; result: R } | null>;
  listGames(q: GameQuery): Promise<Game[]>;
  /** The local players' nicknames go from games before this time; returns how many changed. */
  clearLocalNames(before: number): Promise<number>;
}

export interface GameQuery {
  userId?: Id;
  bookingId?: Id;
  from?: number;
  limit?: number;
}

const norm = (email: string) => email.trim().toLowerCase();
/** A search word taken literally by LIKE (whose escape character is the backslash): % and _ are no wildcards. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (ch) => `\\${ch}`);

// ------------------------------------------------------------------ memory

export function memoryStorage(file?: string): Storage {
  let users = new Map<Id, User>();
  let locations = new Map<Id, LocationDoc>();
  let events: LogEvent[] = [];
  let playEvents = new Map<Id, PlayEvent>();
  let feedback = new Map<Id, Feedback>();
  let tableTypes = new Map<Id, TableType>();
  let games = new Map<Id, Game>();
  // Pictures go to a file of their own, written only when they change.
  const imageFile = file && `${file.replace(/\.json$/, '')}-images.json`;
  let images = new Map<Id, StoredImage>();
  if (imageFile) {
    try {
      const list = JSON.parse(readFileSync(imageFile, 'utf8')) as Array<Omit<StoredImage, 'data'> & { data: string }>;
      images = new Map(list.map((x) => [x.id, { ...x, data: new Uint8Array(Buffer.from(x.data, 'base64')) }]));
    } catch {
      /* new file */
    }
  }
  const saveImages = () =>
    imageFile &&
    writeFileSync(imageFile, JSON.stringify([...images.values()].map((x) => ({ ...x, data: Buffer.from(x.data).toString('base64') }))));
  if (file) {
    try {
      const d = JSON.parse(readFileSync(file, 'utf8')) as {
        users: User[];
        locations: LocationDoc[];
        events: LogEvent[];
        playEvents?: PlayEvent[];
        feedback?: Feedback[];
        tableTypes?: TableType[];
        games?: Game[];
      };
      users = new Map(d.users.map((u) => [u.id, u]));
      locations = new Map(d.locations.map((l) => [l.id, upgradeDoc(l)]));
      events = d.events;
      playEvents = new Map((d.playEvents ?? []).map((e) => [e.id, e]));
      feedback = new Map((d.feedback ?? []).map((f) => [f.id, f]));
      tableTypes = new Map((d.tableTypes ?? []).map((x) => [x.id, x]));
      games = new Map((d.games ?? []).map((x) => [x.id, x]));
    } catch {
      /* new file */
    }
  }
  const save = () =>
    file &&
    writeFileSync(
      file,
      JSON.stringify({
        users: [...users.values()],
        locations: [...locations.values()],
        events,
        playEvents: [...playEvents.values()],
        feedback: [...feedback.values()],
        tableTypes: [...tableTypes.values()],
        games: [...games.values()],
      }),
    );
  const clone = <T>(x: T): T => structuredClone(x);
  // One change at a time, like the row lock in MySQL.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <R>(fn: () => R): Promise<R> => {
    const p = chain.then(fn);
    chain = p.catch(() => undefined);
    return p;
  };

  return {
    createUser: (u) =>
      serial(() => {
        if ([...users.values()].some((x) => norm(x.email) === norm(u.email))) return false;
        users.set(u.id, clone(u));
        save();
        return true;
      }),
    async getUser(id) {
      const u = users.get(id);
      return u ? clone(u) : null;
    },
    async getUserByEmail(email) {
      const u = [...users.values()].find((x) => norm(x.email) === norm(email));
      return u ? clone(u) : null;
    },
    async getUserByGoogle(sub) {
      const u = [...users.values()].find((x) => x.googleSub === sub);
      return u ? clone(u) : null;
    },
    updateUser: (id, fn) =>
      serial(() => {
        const u = users.get(id);
        if (!u) return null;
        const next = fn(clone(u));
        users.set(id, clone(next));
        save();
        return clone(next);
      }),
    deleteUser: (id) =>
      serial(() => {
        users.delete(id);
        save();
      }),
    async listUsers(q, limit = 100) {
      const s = q?.trim().toLowerCase();
      return [...users.values()]
        .filter((u) => !s || u.name.toLowerCase().includes(s) || u.email.toLowerCase().includes(s))
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, limit)
        .map(clone);
    },

    async listLocations() {
      return [...locations.values()].map((x) => deepFreeze(clone(x)));
    },
    async getLocation(id) {
      const l = locations.get(id);
      return l ? clone(l) : null;
    },
    createLocation: (doc) =>
      serial(() => {
        locations.set(doc.id, clone(doc));
        save();
      }),
    updateLocation: (id, fn) =>
      serial(() => {
        const l = locations.get(id);
        if (!l) return null;
        const doc = clone(l);
        const result = fn(doc); // throws: nothing is saved
        locations.set(id, clone(doc));
        save();
        return { doc: clone(doc), result };
      }),
    async locationOfQr(token) {
      for (const l of locations.values()) if (l.tables.some((t) => t.qrToken === token)) return l.id;
      return null;
    },

    async listPlayEvents(q = {}) {
      const list = [...playEvents.values()]
        .filter(
          (e) =>
            (!q.locationId || e.locationId === q.locationId) &&
            (q.startsFrom === undefined || e.startsAt >= q.startsFrom) &&
            (q.startsBefore === undefined || e.startsAt < q.startsBefore),
        )
        .sort((a, b) => (q.newestFirst ? b.startsAt - a.startsAt : a.startsAt - b.startsAt));
      return list.slice(0, q.limit ?? list.length).map((x) => deepFreeze(clone(x)));
    },
    async getPlayEvent(id) {
      const e = playEvents.get(id);
      return e ? clone(e) : null;
    },
    createPlayEvent: (ev) =>
      serial(() => {
        playEvents.set(ev.id, clone(ev));
        save();
      }),
    updatePlayEvent: (id, fn) =>
      serial(() => {
        const e = playEvents.get(id);
        if (!e) return null;
        const ev = clone(e);
        const result = fn(ev);
        playEvents.set(id, clone(ev));
        save();
        return { ev: clone(ev), result };
      }),

    log: (e) =>
      serial(() => {
        events.push(clone(e));
        save();
      }),
    purgeLog: (before) =>
      serial(() => {
        const n = events.length;
        const kept = events.filter((e) => e.at >= before);
        events.splice(0, events.length, ...kept);
        save();
        return n - kept.length;
      }),
    async events(q) {
      return events
        .filter(
          (e) =>
            (!q.locationId || e.locationId === q.locationId) &&
            (!q.tableId || e.tableId === q.tableId) &&
            (!q.userId || e.userId === q.userId) &&
            (!q.kinds || q.kinds.includes(e.kind)) &&
            (q.from === undefined || e.at >= q.from) &&
            (q.to === undefined || e.at < q.to),
        )
        .sort((a, b) => b.at - a.at)
        .slice(0, q.limit ?? 500)
        .map(clone);
    },
    async putImage(img) {
      images.set(img.id, { ...img, data: new Uint8Array(img.data) });
      saveImages();
    },
    async getImage(id) {
      const x = images.get(id);
      return x ? { ...x, data: new Uint8Array(x.data) } : null;
    },
    async deleteImage(id) {
      if (images.delete(id)) saveImages();
    },

    createFeedback: (f) =>
      serial(() => {
        feedback.set(f.id, clone(f));
        save();
      }),
    async listFeedback(q = {}) {
      return [...feedback.values()]
        .filter((f) => !q.userId || f.userId === q.userId)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, q.limit ?? 500)
        .map(clone);
    },
    updateFeedback: (id, fn) =>
      serial(() => {
        const f = feedback.get(id);
        if (!f) return null;
        const next = fn(clone(f));
        feedback.set(id, clone(next));
        save();
        return clone(next);
      }),
    deleteFeedback: (id) =>
      serial(() => {
        if (feedback.delete(id)) save();
      }),

    async listTableTypes() {
      return [...tableTypes.values()].sort((a, b) => a.createdAt - b.createdAt).map(clone);
    },
    putTableType: (t) =>
      serial(() => {
        tableTypes.set(t.id, clone(t));
        save();
      }),
    deleteTableType: (id) =>
      serial(() => {
        if (tableTypes.delete(id)) save();
      }),

    createGame: (g) =>
      serial(() => {
        games.set(g.id, clone(g));
        save();
      }),
    async getGame(id) {
      const g = games.get(id);
      return g ? clone(g) : null;
    },
    updateGame: (id, fn) =>
      serial(() => {
        const g = games.get(id);
        if (!g) return null;
        const next = clone(g);
        const result = fn(next);
        games.set(id, clone(next));
        save();
        return { game: clone(next), result };
      }),
    async listGames(q) {
      return [...games.values()]
        .filter((g) => (!q.userId || g.userIds.includes(q.userId)) && (!q.bookingId || g.bookingId === q.bookingId) && (q.from === undefined || g.at >= q.from))
        .sort((a, b) => b.at - a.at)
        .slice(0, q.limit ?? 10_000)
        .map(clone);
    },
    clearLocalNames: (before) =>
      serial(() => {
        let n = 0;
        for (const g of games.values()) if (g.at < before && clearLocalNames(g)) n++;
        if (n) save();
        return n;
      }),
  };
}

// ------------------------------------------------------------------ MySQL / MariaDB

export async function mysqlStorage(config: mysql.PoolOptions): Promise<Storage> {
  const pool = mysql.createPool({ ...config, connectionLimit: 5, charset: 'utf8mb4' });
  await pool.query(`CREATE TABLE IF NOT EXISTS play_users (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    created_at BIGINT NOT NULL,
    data TEXT NOT NULL
  ) DEFAULT CHARSET=utf8mb4`);
  // Added later: the Google account, to find its user.
  const [googleCol] = await pool.query<mysql.RowDataPacket[]>("SHOW COLUMNS FROM play_users LIKE 'google_sub'");
  if (!googleCol.length) await pool.query('ALTER TABLE play_users ADD COLUMN google_sub VARCHAR(64) NULL UNIQUE');
  await pool.query(`CREATE TABLE IF NOT EXISTS play_locations (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    data LONGTEXT NOT NULL,
    updated_at BIGINT NOT NULL
  ) DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS play_qr (
    token VARCHAR(64) NOT NULL PRIMARY KEY,
    location_id VARCHAR(64) NOT NULL,
    INDEX (location_id)
  ) DEFAULT CHARSET=utf8mb4`);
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
  const indexQr = async (conn: mysql.PoolConnection, doc: LocationDoc) => {
    await conn.query('DELETE FROM play_qr WHERE location_id = ?', [doc.id]);
    if (doc.tables.length)
      await conn.query('INSERT INTO play_qr (token, location_id) VALUES ?', [doc.tables.map((t) => [t.qrToken, doc.id])]);
  };

  return {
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
        if ((e as { code?: string }).code === 'ER_DUP_ENTRY') return false;
        throw e;
      }
    },
    async getUser(id) {
      const [rows] = await pool.query<Rows>('SELECT data FROM play_users WHERE id = ?', [id]);
      return rows.length ? userOf(rows[0]) : null;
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
        await indexQr(conn, doc);
      }),
    updateLocation: (id, fn) =>
      inTransaction(async (conn) => {
        const [rows] = await conn.query<Rows>('SELECT data FROM play_locations WHERE id = ? FOR UPDATE', [id]);
        if (!rows.length) return null;
        const doc = upgradeDoc(JSON.parse(rows[0].data as string) as LocationDoc);
        const tokens = doc.tables.map((t) => t.qrToken).join();
        const result = fn(doc);
        await conn.query('UPDATE play_locations SET data = ?, updated_at = GREATEST(?, updated_at + 1) WHERE id = ?', [JSON.stringify(doc), Date.now(), id]);
        if (doc.tables.map((t) => t.qrToken).join() !== tokens) await indexQr(conn, doc);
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
      await pool.query('INSERT INTO play_event_docs (id, location_id, starts_at, data, updated_at) VALUES (?, ?, ?, ?, ?)', [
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
      const where: string[] = [];
      const args: unknown[] = [];
      if (q.locationId) (where.push('location_id = ?'), args.push(q.locationId));
      if (q.tableId) (where.push('table_id = ?'), args.push(q.tableId));
      if (q.userId) (where.push('user_id = ?'), args.push(q.userId));
      if (q.kinds?.length) (where.push('kind IN (?)'), args.push(q.kinds));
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
      await pool.query('INSERT INTO play_games (id, booking_id, at, user_ids, has_locals, data) VALUES (?, ?, ?, ?, ?, ?)', [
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
    async deleteTableType(id) {
      await pool.query('DELETE FROM play_table_types WHERE id = ?', [id]);
    },
    async deleteFeedback(id) {
      await pool.query('DELETE FROM play_feedback WHERE id = ?', [id]);
    },
  };
}
