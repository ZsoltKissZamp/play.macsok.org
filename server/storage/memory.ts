// In memory, and in a JSON file if one is given: for development and the tests.
import { readFileSync, writeFileSync } from 'node:fs';
import { clearLocalNames } from '../../shared/games/games';
import { upgradeDoc } from '../../shared/logic';
import type { Feedback, Game, Id, LocationDoc, LogEvent, PlayEvent, CustomSport, TableType, User } from '../../shared/types';
import { deepFreeze } from '../docCache';
import type { Storage, StoredImage } from './types';
import { norm, worksAt } from './util';

export function memoryStorage(file?: string): Storage {
  let users = new Map<Id, User>();
  let locations = new Map<Id, LocationDoc>();
  let events: LogEvent[] = [];
  let playEvents = new Map<Id, PlayEvent>();
  let feedback = new Map<Id, Feedback>();
  let tableTypes = new Map<Id, TableType>();
  let sports = new Map<Id, CustomSport>();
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
        sports?: CustomSport[];
        games?: Game[];
      };
      users = new Map(d.users.map((u) => [u.id, u]));
      locations = new Map(d.locations.map((l) => [l.id, upgradeDoc(l)]));
      events = d.events;
      playEvents = new Map((d.playEvents ?? []).map((e) => [e.id, e]));
      feedback = new Map((d.feedback ?? []).map((f) => [f.id, f]));
      tableTypes = new Map((d.tableTypes ?? []).map((x) => [x.id, x]));
      sports = new Map((d.sports ?? []).map((x) => [x.id, x]));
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
        sports: [...sports.values()],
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
  /** Runs a change; the lines it gives for the log, to be kept once the change is. Throws: nothing is kept. */
  const withLog = <R>(fn: (logWith: (e: LogEvent) => void) => R): { result: R; lines: LogEvent[] } => {
    const lines: LogEvent[] = [];
    return { result: fn((e) => void lines.push(clone(e))), lines };
  };

  return {
    ping: async () => undefined,
    createUser: (u, log = []) =>
      serial(() => {
        if ([...users.values()].some((x) => norm(x.email) === norm(u.email))) return false;
        events.push(...clone(log));
        users.set(u.id, clone(u));
        save();
        return true;
      }),
    async getUser(id) {
      const u = users.get(id);
      return u ? clone(u) : null;
    },
    async getUsers(ids) {
      return ids.flatMap((id) => (users.has(id) ? [clone(users.get(id)!)] : []));
    },
    async usersOfLocation(id) {
      return [...users.values()]
        .filter((u) => worksAt(u, id))
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(clone);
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
        const { result: next, lines } = withLog((logWith) => fn(clone(u), logWith));
        users.set(id, clone(next));
        events.push(...lines);
        save();
        return clone(next);
      }),
    deleteUser: (id) =>
      serial(() => {
        users.delete(id);
        save();
      }),
    async usersBeingDeleted() {
      return [...users.values()].filter((u) => !!u.deletingAt).map(clone);
    },
    async listUsers(q, limit = 100) {
      const s = q?.trim().toLowerCase();
      return [...users.values()]
        .filter((u) => !s || u.name.toLowerCase().includes(s) || u.email.toLowerCase().includes(s))
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, limit)
        .map(clone);
    },
    async usersByName(q, limit) {
      const s = q.trim().toLowerCase();
      return [...users.values()]
        .filter((u) => u.name.toLowerCase().includes(s))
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
    createLocation: (doc, log = []) =>
      serial(() => {
        events.push(...clone(log));
        locations.set(doc.id, clone(doc));
        save();
      }),
    updateLocation: (id, fn) =>
      serial(() => {
        const l = locations.get(id);
        if (!l) return null;
        const doc = clone(l);
        const { result, lines } = withLog((logWith) => fn(doc, logWith));
        locations.set(id, clone(doc));
        events.push(...lines);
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
    createPlayEvent: (ev, log = []) =>
      serial(() => {
        if (playEvents.has(ev.id)) return false;
        events.push(...clone(log));
        playEvents.set(ev.id, clone(ev));
        save();
        return true;
      }),
    updatePlayEvent: (id, fn) =>
      serial(() => {
        const e = playEvents.get(id);
        if (!e) return null;
        const ev = clone(e);
        const { result, lines } = withLog((logWith) => fn(ev, logWith));
        playEvents.set(id, clone(ev));
        events.push(...lines);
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
      // Newest first, also of those in the same moment.
      return [...events]
        .reverse()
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
    async imageIds(ownerId) {
      return [...images.values()].filter((x) => x.ownerId === ownerId).map((x) => x.id);
    },
    async imagesMade(from, before) {
      return [...images.values()].filter((x) => x.createdAt >= from && x.createdAt < before).map(({ id, kind, ownerId }) => ({ id, kind, ownerId }));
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
    putTableType: (t, log = []) =>
      serial(() => {
        events.push(...clone(log));
        tableTypes.set(t.id, clone(t));
        save();
      }),
    deleteTableType: (id, log = []) =>
      serial(() => {
        events.push(...clone(log));
        tableTypes.delete(id);
        save();
      }),

    async listSports() {
      return [...sports.values()].sort((a, b) => a.createdAt - b.createdAt).map(clone);
    },
    putSport: (s, log = []) =>
      serial(() => {
        events.push(...clone(log));
        sports.set(s.id, clone(s));
        save();
      }),

    createGame: (g, log = []) =>
      serial(() => {
        if (games.has(g.id)) return false;
        events.push(...clone(log));
        games.set(g.id, clone(g));
        save();
        return true;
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
        const { result, lines } = withLog((logWith) => fn(next, logWith));
        games.set(id, clone(next));
        events.push(...lines);
        save();
        return { game: clone(next), result };
      }),
    async listGames(q) {
      return [...games.values()]
        .filter((g) => (!q.userId || g.userIds.includes(q.userId)) && (!q.bookingId || g.bookingId === q.bookingId) && (!q.locationId || g.locationId === q.locationId) && (q.from === undefined || g.at >= q.from))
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
