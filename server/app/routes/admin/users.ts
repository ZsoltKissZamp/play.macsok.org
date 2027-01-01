// The admins' list of users: roles, bans, where they came from.
import type { Context, Hono } from 'hono';
import {
  type AdminUsersRes,
  type AdminUserView,
  type EventView,
  type SignupStatsRes,
  USER_FILTERS,
  USER_SORTS,
  type UserFilter,
  type UserSort,
} from '../../../../shared/api';
import { fail } from '../../../../shared/errors';
import { countSources } from '../../../../shared/account/source';
import { type Id, type LocationDoc, type Role, ROLES, type User } from '../../../../shared/types';
import { body, DAY, isStr } from '../../config';
import type { Ctx } from '../../context';

export function adminUsersRoutes(app: Hono, ctx: Ctx) {
  const { storage, now, isFixedAdmin, roleOf, logLine, liveLocations, needAdmin, names } = ctx;

  /** The names a user's sign-up source is shown with: locations (with their tables) and events. */
  type SourceNames = { docs: LocationDoc[]; events: Map<Id, string> };

  const sourceView = (src: NonNullable<User['source']>, names?: SourceNames): NonNullable<AdminUserView['source']> => {
    const doc = names?.docs.find((d) => d.id === src.locationId);
    return {
      kind: src.kind,
      ...(src.locationId ? { locationId: src.locationId } : {}),
      ...(doc ? { locationName: doc.name } : {}),
      ...(src.tableId && doc ? { tableName: doc.tables.find((t) => t.id === src.tableId)?.name } : {}),
      ...(src.eventId ? { eventId: src.eventId, eventName: names?.events.get(src.eventId) } : {}),
      ...(src.invite ? { invite: true as const } : {}),
    };
  };

  const userView = (u: User, locationBans: AdminUserView['locationBans'] = [], names?: SourceNames): AdminUserView => ({
    id: u.id,
    name: u.name,
    email: u.email,
    verified: u.verified,
    createdAt: u.createdAt,
    banned: u.status === 'banned',
    banNote: u.banNote,
    role: roleOf(u),
    barOf: u.barOf ?? [],
    managerOf: u.managerOf ?? [],
    fixedAdmin: isFixedAdmin(u),
    ...(u.avatarId ? { avatarId: u.avatarId } : {}),
    ...(u.source ? { source: sourceView(u.source, names) } : {}),
    locationBans,
  });

  /** An admin changing another user: never themselves, never an ADMIN_EMAILS admin. */
  async function otherUser(c: Context, admin: User): Promise<User> {
    const u = (await storage.getUser(c.req.param('uid') ?? '')) ?? fail('err_not_found', 404);
    if (u.id === admin.id || isFixedAdmin(u)) fail('err_role_locked', 403);
    return u;
  }

  app.get('/api/admin/users', async (c) => {
    await needAdmin(c);
    const filter = (USER_FILTERS as readonly string[]).includes(c.req.query('filter') ?? '') ? (c.req.query('filter') as UserFilter) : 'all';
    const sort = (USER_SORTS as readonly string[]).includes(c.req.query('sort') ?? '') ? (c.req.query('sort') as UserSort) : 'new';
    const limit = Math.min(Math.max(1, Math.floor(Number(c.req.query('limit')) || 50)), 10_000);
    const [all, allDocs] = await Promise.all([storage.listUsers(c.req.query('q'), 100_000), storage.listLocations()]);
    const docs = allDocs.filter((d) => !d.deletedAt);
    const bansOf = (id: Id) =>
      docs.flatMap((d) => (d.bans ?? []).filter((b) => b.userId === id).map((b) => ({ locationId: d.id, locationName: d.name, note: b.note })));
    const bannedSomewhere = new Set(docs.flatMap((d) => (d.bans ?? []).map((b) => b.userId)));
    // A plain user: no role, no location of their own. Banned: in the whole app, or at a location.
    const keep: Record<UserFilter, (u: User) => boolean> = {
      all: () => true,
      user: (u) => roleOf(u) === 'user' && !u.managerOf?.length,
      bar: (u) => roleOf(u) === 'bar',
      manager: (u) => !!u.managerOf?.length,
      admin: (u) => roleOf(u) === 'admin',
      banned: (u) => u.status === 'banned' || bannedSomewhere.has(u.id),
    };
    const order: Record<UserSort, (a: User, b: User) => number> = {
      new: (a, b) => b.createdAt - a.createdAt || a.name.localeCompare(b.name, 'hu'),
      old: (a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name, 'hu'),
      name: (a, b) => a.name.localeCompare(b.name, 'hu') || a.createdAt - b.createdAt,
    };
    const found = all.filter(keep[filter]).sort(order[sort]);
    const offset = Math.max(0, Math.floor(Number(c.req.query('offset')) || 0));
    const shown = found.slice(offset, offset + limit);
    // Only the events these people came from, not all of them.
    const eventIds = new Set(shown.flatMap((u) => u.source?.eventId ?? []));
    const events = await Promise.all([...eventIds].map((id) => storage.getPlayEvent(id)));
    const names: SourceNames = { docs: allDocs, events: new Map(events.flatMap((e) => (e ? [[e.id, e.name] as const] : []))) };
    const res: AdminUsersRes = { users: shown.map((u) => userView(u, bansOf(u.id), names)), total: found.length };
    return c.json(res);
  });

  /** One user's log, at every location, newest first (without the IP addresses kept with acceptances). */
  app.get('/api/admin/users/:uid/events', async (c) => {
    await needAdmin(c);
    const u = (await storage.getUser(c.req.param('uid'))) ?? fail('err_not_found', 404);
    const limit = Math.min(Math.max(1, Math.floor(Number(c.req.query('limit')) || 50)), 1000);
    const [events, docs] = await Promise.all([storage.events({ userId: u.id, limit }), storage.listLocations()]);
    const n = await names(events.map((e) => e.by));
    const out: EventView[] = events.map((e) => {
      const doc = docs.find((d) => d.id === e.locationId);
      const { ip: _ip, ...data } = e.data ?? {};
      return {
        ...e,
        data,
        userName: u.name,
        byName: e.by ? n.get(e.by) : undefined,
        locationName: doc?.name,
        tableName: doc?.tables.find((t) => t.id === e.tableId)?.name,
      };
    });
    return c.json(out);
  });

  /** Sign-ups by where they came from (PLAN.md 17): in the last `days` days, or all (0). */
  app.get('/api/admin/signups', async (c) => {
    await needAdmin(c);
    const days = Math.max(0, Math.min(3650, Number(c.req.query('days')) || 0));
    const [all, docs] = await Promise.all([storage.listUsers(undefined, 1_000_000), storage.listLocations()]);
    const r = countSources(all, days ? now() - days * DAY : 0);
    const res: SignupStatsRes = {
      days,
      total: r.total,
      kinds: r.kinds,
      // A location that is gone for good (not only deleted) has no name and no page to open.
      locations: r.locations.flatMap((x) => {
        const doc = docs.find((d) => d.id === x.locationId);
        return doc ? [{ ...x, name: doc.name }] : [];
      }),
    };
    return c.json(res);
  });

  // Roles: a plain user, a bar user (for the given locations), or an admin.
  app.post('/api/admin/users/:uid/role', async (c) => {
    const admin = await needAdmin(c);
    const b = await body<{ role?: string; barOf?: unknown }>(c);
    if (!ROLES.includes(b.role as Role)) fail('err_bad_request');
    const role = b.role as Role;
    let barOf: Id[] = [];
    if (role === 'bar') {
      const ids = new Set((await liveLocations()).map((d) => d.id));
      if (!Array.isArray(b.barOf) || !b.barOf.length || !b.barOf.every((x) => typeof x === 'string' && ids.has(x))) fail('err_bad_request');
      barOf = [...new Set(b.barOf as Id[])];
    }
    const target = await otherUser(c, admin);
    const u = await storage.updateUser(target.id, (x, logWith) => {
      logWith(logLine({ kind: 'role', userId: x.id, by: admin.id, data: { role, barOf: role === 'bar' ? barOf : undefined } }));
      return { ...x, role, barOf: role === 'bar' ? barOf : undefined };
    });
    if (!u) return fail('err_not_found', 404);
    return c.json(userView(u));
  });

  app.post('/api/admin/users/:uid/ban', async (c) => {
    const admin = await needAdmin(c);
    const b = await body<{ banned?: boolean; note?: string }>(c);
    if (typeof b.banned !== 'boolean') fail('err_bad_request');
    const note = isStr(b.note, 1, 500) ? b.note.trim() : undefined;
    const target = await otherUser(c, admin);
    const u = await storage.updateUser(target.id, (x, logWith) => {
      logWith(logLine({ kind: b.banned ? 'ban' : 'unban', userId: x.id, by: admin.id, data: note ? { note } : undefined }));
      return {
        ...x,
        status: b.banned ? 'banned' : 'active',
        banNote: b.banned ? note : undefined,
        sessionVersion: b.banned ? x.sessionVersion + 1 : x.sessionVersion,
      };
    });
    if (!u) return fail('err_not_found', 404);
    return c.json({ ok: true });
  });

  // An unfitting profile picture: an admin takes it down (anyone's, their own and fixed admins' too).
  app.delete('/api/admin/users/:uid/avatar', async (c) => {
    const admin = await needAdmin(c);
    const target = (await storage.getUser(c.req.param('uid'))) ?? fail('err_not_found', 404);
    if (!target.avatarId) return c.json(userView(target));
    const u = await storage.updateUser(target.id, (x, logWith) => {
      const y = { ...x };
      delete y.avatarId;
      logWith(logLine({ kind: 'photo', userId: x.id, by: admin.id, data: { action: 'avatar_remove', imageId: target.avatarId } }));
      return y;
    });
    await storage.deleteImage(target.avatarId);
    return c.json(userView(u ?? target));
  });
}
