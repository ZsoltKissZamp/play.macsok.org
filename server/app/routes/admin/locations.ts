// Setting up locations: making, deleting, official ones, their people and settings.
import type { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import type { AdminLocationSummary, LocationUserView, UsageRes } from '../../../../shared/api';
import { withoutBar, withoutManager } from '../../../../shared/account/roles';
import { SESSION_KINDS } from '../../../../shared/account/stats';
import { fail } from '../../../../shared/errors';
import { EVENT_MAX_MS } from '../../../../shared/events/eventForm';
import { featureOn, parseFeatures } from '../../../../shared/location/features';
import { dateAt, isZone, parseExceptions, parseHours } from '../../../../shared/location/hours';
import * as L from '../../../../shared/logic';
import * as O from '../../../../shared/location/official';
import { freeSlug, setSlug, slugClashes } from '../../../../shared/location/slug';
import { USAGE_DAYS, usageOf } from '../../../../shared/location/usage';
import { sportIds } from '../../../../shared/location/sports';
import { parseTableInfo } from '../../../../shared/location/tableInfo';
import {
  DEFAULT_SETTINGS,
  type Id,
  type LocationDoc,
  type LogEvent,
  MAX_NEW_TABLES,
  OWN_MAX_TABLES,
  type Settings,
  type CustomSport,
  type Sport,
  type User,
} from '../../../../shared/types';
import { newKey } from '../../../auth';
import { locationMailText, officialRequestMailText, wantsMail } from '../../../mail';
import { body, isStr, MIN } from '../../config';
import type { Ctx } from '../../context';

/** Making a location takes a moment; a mark older than this was left by a server that stopped meanwhile. */
const MAKING_AT_MOST = MIN;

export function adminLocationsRoutes(app: Hono, ctx: Ctx) {
  const {
    cfg, storage, mailLater, mailAdmins, now, roleOf, isAdmin, logLine, needActive, loadDoc, update, needAdmin, needLocalAdmin,
    recheckHours, zoneAt, names, adminRes, visitorsOf, adminChange,
  } = ctx;

  app.get('/api/admin/locations/:id/users', async (c) => {
    const doc = await loadDoc(c.req.param('id'), true);
    const by = await needLocalAdmin(c, doc);
    const seen = await visitorsOf(doc);
    const users = await storage.getUsers([...seen.keys()]);
    const banners = await names((doc.bans ?? []).map((b) => b.by));
    const q = (c.req.query('q') ?? '').trim().toLocaleLowerCase();
    const list = users
      .filter((u) => seen.has(u.id) && (!q || u.name.toLocaleLowerCase().includes(q)))
      .map((u): LocationUserView => {
        const ban = doc.bans?.find((b) => b.userId === u.id);
        return {
          id: u.id,
          name: u.name,
          ...(u.avatarId ? { avatarId: u.avatarId } : {}),
          lastSeen: seen.get(u.id)!,
          ...(ban ? { bannedHere: { note: ban.note, at: ban.at, byName: banners.get(ban.by) } } : {}),
          bannedEverywhere: u.status === 'banned',
          locked: isAdmin(u) || !!u.managerOf?.includes(doc.id) || u.id === by.id,
        };
      })
      .sort((a, b) => Number(!!b.bannedHere) - Number(!!a.bannedHere) || b.lastSeen - a.lastSeen);
    return c.json(list);
  });

  /** How much the tables are booked; ?days= back from now. No names in it. */
  app.get('/api/admin/locations/:id/usage', async (c) => {
    const doc = await loadDoc(c.req.param('id'), true);
    await needLocalAdmin(c, doc);
    if (!featureOn(doc, 'usage')) fail('err_not_found', 404);
    const days = Number(c.req.query('days'));
    if (!(USAGE_DAYS as readonly number[]).includes(days)) fail('err_bad_request');
    const t = now();
    const from = Math.max(t - days * 24 * 60 * MIN, doc.createdAt);
    const log = await storage.events({ locationId: doc.id, kinds: [...SESSION_KINDS], from, limit: 100_000 });
    const res: UsageRes = { ...usageOf(log, doc.tables, zoneAt(doc), from, t), serverNow: t };
    return c.json(res);
  });

  /** The local admin bars someone who has been here (with the reason), or lets them back. */
  app.post('/api/admin/locations/:id/users/:uid/ban', async (c) => {
    const doc0 = await loadDoc(c.req.param('id'), true);
    const by = await needLocalAdmin(c, doc0);
    const b = await body<{ banned?: unknown; note?: unknown }>(c);
    if (typeof b.banned !== 'boolean') fail('err_bad_request');
    const note = isStr(b.note, 3, 500) ? b.note.trim() : '';
    if (b.banned && !note) fail('err_ban_note');
    const target = (await storage.getUser(c.req.param('uid'))) ?? fail('err_not_found', 404);
    if (isAdmin(target) || target.managerOf?.includes(doc0.id) || target.id === by.id) fail('err_role_locked', 403);
    if (!(await visitorsOf(doc0)).has(target.id)) fail('err_not_found', 404);
    const t = now();
    await update(doc0.id, (d, logWith) => {
      logWith({ kind: b.banned ? 'loc_ban' : 'loc_unban', userId: target.id, by: by.id, data: b.banned ? { note } : undefined });
      d.bans = (d.bans ?? []).filter((x) => x.userId !== target.id);
      if (b.banned) {
        d.bans.push({ userId: target.id, note, by: by.id, at: t });
        // Off the queue and the plans here; a running booking ends as usual (the bar sees it).
        L.leaveQueue(d, target.id, t);
        d.intents = d.intents.filter((x) => x.userId !== target.id);
      }
      if (!d.bans.length) delete d.bans;
    });
    return c.json({ ok: true });
  });

  // Every location, the soft-deleted ones too (marked).
  app.get('/api/admin/locations', async (c) => {
    await needAdmin(c);
    const t = now();
    const docs = await storage.listLocations();
    const owners = new Map<Id, User>();
    for (const d of docs) {
      const u = d.createdBy && !owners.has(d.createdBy) ? await storage.getUser(d.createdBy) : null;
      if (u) owners.set(u.id, u);
    }
    return c.json(
      docs
        .sort((a, b) => Number(!!a.deletedAt) - Number(!!b.deletedAt) || a.name.localeCompare(b.name))
        .map((d): AdminLocationSummary => {
          const owner = d.createdBy ? owners.get(d.createdBy) : undefined;
          return {
            ...L.locationSummary(d, t, true),
            ...(d.deletedAt ? { deletedAt: d.deletedAt } : {}),
            official: O.officialState(d),
            ...(d.official?.changedAt ? { changedAt: d.official.changedAt } : {}),
            ...(owner ? { owner: { id: owner.id, name: owner.name, email: owner.email } } : {}),
            ...(d.official?.state === 'pending' ? { requestedAt: d.official.requestedAt, note: d.official.note } : {}),
          };
        }),
    );
  });

  // Soft delete: the bar closes (running bookings end), the queue and the plans go, and the
  // location disappears for everyone but the admins. Not while it has events ahead.
  app.post('/api/admin/locations/:id/delete', async (c) => {
    const doc0 = await loadDoc(c.req.param('id'));
    const admin = await needLocalAdmin(c, doc0);
    // A local admin deletes only their own location, while it is not official (PLAN.md 13.2/8.).
    if (!isAdmin(admin) && (doc0.createdBy !== admin.id || O.isOfficial(doc0))) fail('err_forbidden', 403);
    const t = now();
    const ahead = (await storage.listPlayEvents({ locationId: doc0.id, startsFrom: t - EVENT_MAX_MS })).filter(
      (ev) => !ev.booking && ev.status === 'published' && ev.endsAt > t,
    );
    if (ahead.length) fail('err_location_events');
    const { doc } = await update(doc0.id, (d, logWith) => {
      for (const x of L.setBarOpen(d, false, t))
        logWith({
          kind: x.status === 'cancelled' ? 'request_cancel' : 'end',
          tableId: x.tableId,
          userId: x.userId,
          bookingId: x.id,
          by: admin.id,
          data: { reason: 'close' },
        });
      d.queue = [];
      d.intents = [];
      d.deletedAt = t;
      d.deletedBy = admin.id;
      logWith({ kind: 'location_delete', by: admin.id, data: { name: d.name } });
    });
    return c.json(await adminRes(doc, admin));
  });

  app.post('/api/admin/locations/:id/restore', async (c) => {
    const admin = await needAdmin(c);
    const doc0 = await loadDoc(c.req.param('id'), true);
    if (!doc0.deletedAt) return c.json(await adminRes(doc0, admin));
    const { doc } = await update(doc0.id, (d, logWith) => {
      delete d.deletedAt;
      delete d.deletedBy;
      logWith({ kind: 'location_restore', by: admin.id, data: { name: d.name } });
    });
    return c.json(await adminRes(doc, admin));
  });

  // A new location. Its bar may be given right away to a registered user, who gets the bar
  // role for it; an admin needs no role (admins can open every bar), and it may be left empty.
  // Its first tables can be made at once: "#1", "#2"… (renamed later on the location page).
  /**
   * The sport of each of a new location's tables: so many of each sport (`sports`), or a number of
   * one sport (`tables`, `sport`).
   */
  function tableSports(b: { tables?: unknown; sport?: unknown; sports?: unknown }, missing: number, max: number, own: CustomSport[]): Array<Sport | undefined> | 'too_many' {
    const rows = b.sports === undefined ? [{ sport: b.sport, count: b.tables ?? missing }] : b.sports;
    if (!Array.isArray(rows) || rows.length > sportIds(own).length) return fail('err_bad_request');
    const out: Array<Sport | undefined> = [];
    for (const x of rows as Array<{ sport?: unknown; count?: unknown } | null>) {
      const n = x?.count;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) return fail('err_bad_request');
      const { sport } = parseTableInfo({ sport: x!.sport }, own);
      if (out.length + n > max) return 'too_many';
      for (let i = 0; i < n; i++) out.push(sport);
    }
    return out;
  }

  /** A new location's tables: #1, #2… (each can be changed later). */
  const newTables = (sports: Array<Sport | undefined>) =>
    sports.map((sport, i) => ({ id: randomUUID(), name: `#${i + 1}`, qrToken: newKey(9), active: true, ...(sport ? { sport } : {}) }));

  /** A new location, empty and with the bar closed; `more` is what an admin's and a user's own differ in. */
  async function newLocation(b: { name?: string; address?: unknown; tz?: unknown }, sports: Array<Sport | undefined>, more: Pick<LocationDoc, 'public'> & Partial<LocationDoc>): Promise<LocationDoc> {
    const t = now();
    return {
      id: randomUUID(),
      name: b.name!.trim(),
      slug: freeSlug(b.name!, await storage.listLocations()),
      address: isStr(b.address, 1, 200) ? b.address.trim() : '',
      // The browser's; one it knows and the server does not is no reason to refuse the location.
      ...(isZone(b.tz) ? { tz: b.tz } : {}),
      createdAt: t,
      settings: { ...DEFAULT_SETTINGS },
      barOpen: false,
      barChangedAt: t,
      tables: newTables(sports),
      bookings: [],
      queue: [],
      intents: [],
      ...more,
    };
  }

  /** Of locations made or renamed at the same moment with the same address, all but one get another. */
  async function settleSlugs() {
    // Looked at again after every change: others may be putting the same ones right.
    for (let clashes = slugClashes(await storage.listLocations()); clashes.length; clashes = slugClashes(await storage.listLocations()))
      for (const { id, from, to } of clashes)
        await storage.updateLocation(id, (d) => {
          if (d.slug === from) d.slug = to;
        });
  }

  /** Stores it with an address of its own; as it is then. */
  async function addLocation(doc: LocationDoc, log: LogEvent[] = []): Promise<LocationDoc> {
    await storage.createLocation(doc, log);
    await settleSlugs();
    return (await storage.getLocation(doc.id)) ?? doc;
  }

  /**
   * Makes the user's own location, of which there can be one. The mark on the user is set under a lock, so
   * of two requests at once only one gets to look whether there is one already.
   */
  async function addOwnLocation(u: User, make: () => Promise<LocationDoc>): Promise<{ doc: LocationDoc; owner: User }> {
    const t = now();
    await storage.updateUser(u.id, (x) => {
      if (x.makingLocationAt && t - x.makingLocationAt < MAKING_AT_MOST) fail('err_own_location_limit');
      return { ...x, makingLocationAt: t };
    });
    const ready = (madeId?: Id) =>
      storage.updateUser(u.id, ({ makingLocationAt: _, ...x }) => (madeId ? { ...x, managerOf: [...new Set([...(x.managerOf ?? []), madeId])] } : x));
    try {
      if (!O.canCreateOwn(await storage.listLocations(), u.id)) fail('err_own_location_limit');
      const made = await make();
      const doc = await addLocation(made, [logLine({ kind: 'location_create', locationId: made.id, userId: u.id, by: u.id, data: { name: made.name } })]);
      return { doc, owner: (await ready(doc.id)) ?? u };
    } catch (e) {
      await ready();
      throw e;
    }
  }

  /** Gives a user the bar of one more location; `had`: the ones they keep. */
  const giveBar = (userId: Id, locationId: Id, by: User, had: (u: User) => Id[] | undefined) =>
    storage.updateUser(userId, (x, logWith) => {
      const barOf = [...new Set([...(had(x) ?? []), locationId])];
      logWith(logLine({ kind: 'role', userId, by: by.id, locationId, data: { role: 'bar', barOf } }));
      return { ...x, role: 'bar', barOf };
    });

  app.post('/api/admin/locations', async (c) => {
    const admin = await needAdmin(c);
    const b = await body<{ name?: string; address?: string; barEmail?: string; public?: boolean; tz?: unknown; tables?: number; sport?: unknown; sports?: unknown }>(c);
    if (!isStr(b.name, 2, 100)) fail('err_bad_name');
    const sports = tableSports(b, 0, MAX_NEW_TABLES, await storage.listSports());
    if (sports === 'too_many') return fail('err_bad_request');
    const barEmail = typeof b.barEmail === 'string' ? b.barEmail.trim() : '';
    const barUser = barEmail ? await storage.getUserByEmail(barEmail) : null;
    if (barEmail && (!barUser || barUser.status === 'banned')) fail('err_bar_user');
    // Hidden until the admin has set it up, unless asked otherwise.
    const doc = await addLocation(await newLocation(b, sports, { public: b.public === true }));
    if (barUser && !isAdmin(barUser)) await giveBar(barUser.id, doc.id, admin, (x) => x.barOf);
    return c.json(await adminRes(doc, admin));
  });

  // PLAN.md 13.: a user makes their own location and is its local admin at once. Not official
  // (hidden, its events by invitation, at most OWN_MAX_TABLES tables) until an admin approves it.
  app.post('/api/locations', async (c) => {
    const u = await needActive(c);
    if (!u.verified) fail('err_not_verified', 403);
    if (isAdmin(u)) fail('err_forbidden', 403);
    const b = await body<{ name?: string; address?: string; tz?: unknown; tables?: number; sport?: unknown; sports?: unknown }>(c);
    if (!isStr(b.name, 2, 100)) fail('err_bad_name');
    const sports = tableSports(b, 1, OWN_MAX_TABLES, await storage.listSports());
    if (sports === 'too_many') return fail('err_too_many_tables');
    const { doc, owner } = await addOwnLocation(u, () => newLocation(b, sports, { public: false, createdBy: u.id, official: { state: 'none' } }));
    return c.json(await adminRes(doc, owner));
  });

  // A local admin asks for the official approval; the admins get an email.
  app.post('/api/admin/locations/:id/official-request', async (c) => {
    const doc0 = await loadDoc(c.req.param('id'));
    const by = await needLocalAdmin(c, doc0);
    const note = O.officialText((await body<{ note?: unknown }>(c)).note);
    const { doc } = await update(doc0.id, (d, logWith) => {
      O.requestOfficial(d, by.id, note, now());
      logWith({ kind: 'location_request', by: by.id, data: note ? { note } : undefined });
    });
    const m = officialRequestMailText({ name: doc.name, address: doc.address, tables: doc.tables.length, note }, by, `${cfg.publicUrl}/#/admin?tab=locations`);
    mailAdmins({ replyTo: by.email, ...m });
    return c.json(await adminRes(doc, by));
  });

  // An admin decides: approve (public too, when asked), reject or revoke (with a reason), or
  // ack a renamed official location. The maker gets an email in their language.
  app.post('/api/admin/locations/:id/official', async (c) => {
    const admin = await needAdmin(c);
    const doc0 = await loadDoc(c.req.param('id'));
    const b = await body<{ decision?: unknown; reason?: unknown; public?: unknown }>(c);
    const decision = b.decision as O.OfficialDecision;
    if (!['approve', 'reject', 'revoke', 'ack'].includes(decision)) fail('err_bad_request');
    const reason = O.officialText(b.reason);
    const { doc } = await update(doc0.id, (d, logWith) => {
      O.decideOfficial(d, decision, admin.id, reason, now(), b.public === true);
      if (decision === 'ack') return;
      const kind = ({ approve: 'location_approve', reject: 'location_reject', revoke: 'location_revoke' } as const)[decision];
      logWith({ kind, by: admin.id, data: { name: d.name, ...(reason ? { reason } : {}), ...(d.public ? { public: true } : {}) } });
    });
    if (decision === 'ack') return c.json(await adminRes(doc, admin));
    const owner = doc.createdBy ? await storage.getUser(doc.createdBy) : null;
    if (owner && wantsMail(owner)) {
      const m = locationMailText(owner.lang, decision, { name: owner.name, location: doc.name, reason, link: `${cfg.publicUrl}/#/l/${doc.slug ?? doc.id}?tab=details` });
      mailLater([{ to: owner.email, ...m }]);
    }
    return c.json(await adminRes(doc, admin));
  });

  app.get('/api/admin/locations/:id', async (c) => {
    const doc = await loadDoc(c.req.param('id'), true);
    return c.json(await adminRes(doc, await needLocalAdmin(c, doc)));
  });

  /** A registered user by e-mail, to be given something at a location: no admins, no banned ones. */
  async function grantee(email: unknown, err: 'err_bar_user' | 'err_manager_user'): Promise<User> {
    const u = typeof email === 'string' && email.trim() ? await storage.getUserByEmail(email.trim()) : null;
    if (!u || u.status === 'banned' || isAdmin(u)) return fail(err);
    return u;
  }

  /**
   * The bar users of a location are given and taken by an admin or its local admin. A local admin
   * cannot change themselves or another local admin of the location (they work its bar anyway).
   */
  function barTarget(doc: LocationDoc, by: User, u: User): void {
    if (isAdmin(by)) return;
    if (u.id === by.id || u.managerOf?.includes(doc.id)) fail('err_role_locked', 403);
  }

  app.post('/api/admin/locations/:id/bar-users', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    const by = await needLocalAdmin(c, doc);
    // Until a user's own location is official, its local admin works the bar alone (an admin may still add one).
    if (!isAdmin(by) && !O.isOfficial(doc)) fail('err_bar_not_official');
    const target = await grantee((await body<{ email?: string }>(c)).email, 'err_bar_user');
    barTarget(doc, by, target);
    await giveBar(target.id, doc.id, by, (x) => (roleOf(x) === 'bar' ? x.barOf : []));
    return c.json(await adminRes(doc, by));
  });

  /** Takes a right from the user as they are now (locked), and logs it: not if it was gone already. */
  const takeRight = (userId: Id, without: (u: User) => User, line: (next: User) => LogEvent) =>
    storage.updateUser(userId, (x, logWith) => {
      const next = without(x);
      if (next !== x) logWith(line(next));
      return next;
    });

  // Taking the bar of the last location makes a plain user again.
  app.delete('/api/admin/locations/:id/bar-users/:uid', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    const by = await needLocalAdmin(c, doc);
    const target = (await storage.getUser(c.req.param('uid'))) ?? fail('err_not_found', 404);
    if (roleOf(target) !== 'bar' || !target.barOf?.includes(doc.id)) return c.json(await adminRes(doc, by));
    barTarget(doc, by, target);
    await takeRight(
      target.id,
      (x) => withoutBar(x, doc.id),
      (next) => logLine({ kind: 'role', userId: target.id, by: by.id, locationId: doc.id, data: { role: next.role, barOf: next.barOf } }),
    );
    return c.json(await adminRes(doc, by));
  });

  // Local admins: only an admin gives and takes them.
  app.post('/api/admin/locations/:id/managers', async (c) => {
    const admin = await needAdmin(c);
    const doc = await loadDoc(c.req.param('id'), true);
    const target = await grantee((await body<{ email?: string }>(c)).email, 'err_manager_user');
    if (!target.managerOf?.includes(doc.id))
      await storage.updateUser(target.id, (x, logWith) => {
        logWith(logLine({ kind: 'manager', userId: target.id, by: admin.id, locationId: doc.id, data: { action: 'add' } }));
        return { ...x, managerOf: [...new Set([...(x.managerOf ?? []), doc.id])] };
      });
    return c.json(await adminRes(doc, admin));
  });

  app.delete('/api/admin/locations/:id/managers/:uid', async (c) => {
    const admin = await needAdmin(c);
    const doc = await loadDoc(c.req.param('id'), true);
    const target = (await storage.getUser(c.req.param('uid'))) ?? fail('err_not_found', 404);
    await takeRight(
      target.id,
      (x) => withoutManager(x, doc.id),
      () => logLine({ kind: 'manager', userId: target.id, by: admin.id, locationId: doc.id, data: { action: 'remove' } }),
    );
    return c.json(await adminRes(doc, admin));
  });

  const SETTING_RANGES: Record<keyof Settings, [number, number]> = {
    extendWindowMin: [1, 60],
    maxTotalMin: [30, 600],
    offerMin: [1, 30],
    queueTtlMin: [10, 300],
    ballGraceMin: [0, 120],
    confirmMin: [2, 30],
  };

  app.patch('/api/admin/locations/:id', async (c) => {
    const b = await body<{ name?: string; address?: string; public?: boolean; tz?: unknown; settings?: Partial<Settings>; hours?: unknown; exceptions?: unknown; features?: unknown }>(c);
    if (b.name !== undefined && !isStr(b.name, 2, 100)) fail('err_bad_name');
    if (b.public !== undefined && typeof b.public !== 'boolean') fail('err_bad_request');
    const tz = b.tz === undefined ? undefined : isZone(b.tz) ? b.tz : fail('err_bad_request');
    const settings: Partial<Settings> = {};
    for (const [k, v] of Object.entries(b.settings ?? {})) {
      const range = SETTING_RANGES[k as keyof Settings];
      if (!range || !Number.isInteger(v) || v < range[0] || v > range[1]) fail('err_bad_request');
      settings[k as keyof Settings] = v;
    }
    const hours = b.hours ? parseHours(b.hours) : null;
    if (b.hours && !hours) fail('err_bad_request');
    const features = b.features === undefined ? undefined : (parseFeatures(b.features) ?? fail('err_bad_request'));
    const all = b.name !== undefined ? await storage.listLocations() : [];
    const res = await adminChange(c, (d, by) => {
      if (b.name !== undefined && b.name.trim() !== d.name) setSlug(d, freeSlug(b.name, all, d.id));
      const before = `${d.name}\n${d.address}`;
      if (b.name !== undefined) d.name = b.name.trim();
      if (typeof b.address === 'string') d.address = b.address.trim().slice(0, 200);
      if (typeof b.public === 'boolean') {
        O.checkMayBePublic(d, b.public);
        d.public = b.public;
      }
      d.settings = { ...d.settings, ...settings };
      if (hours) d.hours = { ...hours, since: now() };
      else if (tz && d.hours) d.hours = { ...d.hours, tz, since: now() };
      // One zone for both; it stays when the hours go.
      const zone = d.hours?.tz ?? tz;
      if (zone) d.tz = zone;
      if (b.hours === null) delete d.hours;
      if (b.exceptions !== undefined) {
        const list = d.hours ? parseExceptions(b.exceptions, dateAt(now(), d.hours.tz)) : null;
        if (!list) return fail('err_bad_request');
        if (list.length) d.hoursExceptions = list;
        else delete d.hoursExceptions;
      }
      if (features) d.features = { ...d.features, ...features };
      // As with the hours themselves: they act from now on, never on what was before.
      if (d.hours && (b.exceptions !== undefined || features?.hoursExceptions !== undefined)) d.hours.since = now();
      if (b.hours !== undefined || tz || b.exceptions !== undefined || features) recheckHours();
      if (!isAdmin(by) && before !== `${d.name}\n${d.address}`) O.noteOfficialChange(d, now());
    });
    if (b.name !== undefined) await settleSlugs();
    return res;
  });
}
