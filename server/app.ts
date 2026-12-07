// The API. Every change to a location runs the rules in shared/logic.ts inside
// storage.updateLocation, so two people can never take the same table.
import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type {
  AdminLocationRes,
  AdminUserView,
  BarRes,
  EventView,
  MeRes,
  MeUser,
  ReportView,
  TableRes,
} from '../shared/api';
import { Fail, fail } from '../shared/errors';
import * as L from '../shared/logic';
import {
  BOOKING_MINUTES,
  DEFAULT_SETTINGS,
  INTENT_MINUTES,
  LOCK_REASONS,
  RULES_VERSION,
  type BookingMinutes,
  type EventKind,
  type Id,
  type IntentMinutes,
  type LocationDoc,
  type LockReason,
  type LogEvent,
  type Settings,
  type User,
} from '../shared/types';
import { checkPassword, hashPassword, newKey, rateLimiter, sha256, Signer } from './auth';
import { mailText, type Mailer } from './mail';
import type { Storage } from './storage';

export interface AppConfig {
  storage: Storage;
  secret: string;
  mailer: Mailer;
  /** Links in emails and QR codes start with this, e.g. https://play.macsok.org */
  publicUrl: string;
  /** These users administer everything. */
  adminEmails: string[];
  secureCookies: boolean;
  now?: () => number;
}

const SESSION_COOKIE = 'play_s';
const BAR_COOKIE = 'play_b_';
const COOKIE_DAYS = 180;
const MIN = 60_000;

const isStr = (x: unknown, min = 1, max = 200): x is string =>
  typeof x === 'string' && x.trim().length >= min && x.trim().length <= max;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function body<T>(c: Context): Promise<T> {
  try {
    return (await c.req.json()) as T;
  } catch {
    return fail('err_bad_request');
  }
}

export function createApp(cfg: AppConfig): Hono {
  const { storage, mailer } = cfg;
  const signer = new Signer(cfg.secret);
  const now = cfg.now ?? Date.now;
  const admins = new Set(cfg.adminEmails.map((e) => e.trim().toLowerCase()).filter(Boolean));
  const authLimit = rateLimiter(20, 10 * MIN);
  const mailLimit = rateLimiter(5, 60 * MIN);
  const actionLimit = rateLimiter(120, MIN);

  const app = new Hono();
  app.use('/api/*', bodyLimit({ maxSize: 64 * 1024 }));
  // Cookies are SameSite=Lax, and every change needs a JSON body, which a form on another
  // site cannot send: together that keeps other sites from acting for the user.
  app.use('/api/*', async (c, next) => {
    if (c.req.method !== 'GET' && !(c.req.header('content-type') ?? '').includes('application/json'))
      return c.json({ error: 'err_bad_request' }, 415);
    c.header('Cache-Control', 'no-store');
    await next();
  });
  app.onError((err, c) => {
    if (err instanceof Fail) return c.json({ error: err.key }, err.status as 400);
    console.error(err);
    return c.json({ error: 'err_server' }, 500);
  });

  // ---------------------------------------------------------------- helpers

  const ip = (c: Context) => c.req.header('x-forwarded-for')?.split(',')[0].trim() ?? c.req.header('x-real-ip') ?? 'local';
  const limit = (ok: boolean) => ok || fail('err_rate_limit', 429);
  const cookieOpts = { httpOnly: true, secure: cfg.secureCookies, sameSite: 'Lax' as const, path: '/', maxAge: COOKIE_DAYS * 86400 };
  const isSuper = (u: User) => admins.has(u.email.toLowerCase());
  const log = (e: Omit<LogEvent, 'at'> & { at?: number }) => storage.log({ at: now(), ...e });

  async function currentUser(c: Context): Promise<User | null> {
    const s = signer.readSession(getCookie(c, SESSION_COOKIE));
    if (!s) return null;
    const u = await storage.getUser(s.userId);
    return u && u.sessionVersion === s.version ? u : null;
  }
  async function needUser(c: Context): Promise<User> {
    return (await currentUser(c)) ?? fail('err_login_required', 401);
  }
  const login = (c: Context, u: User) => setCookie(c, SESSION_COOKIE, signer.session(u.id, u.sessionVersion), cookieOpts);

  function barLocations(c: Context, docs: LocationDoc[]): Id[] {
    const out: Id[] = [];
    for (const [name, value] of Object.entries(getCookie(c))) {
      if (!name.startsWith(BAR_COOKIE)) continue;
      const b = signer.readBar(value);
      const doc = b && docs.find((d) => d.id === b.locationId);
      if (doc && doc.barKeyHash && doc.barKeyVersion === b.version) out.push(doc.id);
    }
    return out;
  }

  async function loadDoc(id: Id): Promise<LocationDoc> {
    return (await storage.getLocation(id)) ?? fail('err_not_found', 404);
  }
  async function update<R>(id: Id, fn: (doc: LocationDoc) => R): Promise<{ doc: LocationDoc; result: R }> {
    const t = now();
    const r = await storage.updateLocation(id, (doc) => {
      L.prune(doc, t);
      return fn(doc);
    });
    return r ?? fail('err_not_found', 404);
  }

  /** 'admin' for the location's admins and superadmins, 'bar' for its bar devices. */
  async function staffOf(c: Context, doc: LocationDoc): Promise<{ role: 'admin' | 'bar'; by: string } | null> {
    const u = await currentUser(c);
    if (u && u.status !== 'banned' && (isSuper(u) || doc.admins.includes(u.id))) return { role: 'admin', by: u.id };
    if (barLocations(c, [doc]).length) return { role: 'bar', by: 'bar' };
    return null;
  }
  async function needStaff(c: Context, doc: LocationDoc) {
    return (await staffOf(c, doc)) ?? fail('err_forbidden', 403);
  }
  async function needAdmin(c: Context, doc: LocationDoc): Promise<User> {
    const u = await needUser(c);
    if (u.status === 'banned' || !(isSuper(u) || doc.admins.includes(u.id))) fail('err_forbidden', 403);
    return u;
  }
  async function needSuper(c: Context): Promise<User> {
    const u = await needUser(c);
    if (!isSuper(u)) fail('err_forbidden', 403);
    return u;
  }

  async function me(c: Context, user: User | null): Promise<MeRes> {
    const docs = await storage.listLocations();
    const t = now();
    const mu: MeUser | null = user && {
      id: user.id,
      name: user.name,
      email: user.email,
      verified: user.verified,
      rulesVersion: user.rulesVersion,
      banned: user.status === 'banned',
      superadmin: isSuper(user),
      adminOf: docs.filter((d) => isSuper(user) || d.admins.includes(user.id)).map((d) => d.id),
      lang: user.lang,
    };
    return { user: mu, activity: user ? L.activityOf(docs, user.id, t) : null, barOf: barLocations(c, docs), serverNow: t };
  }

  async function sendMail(user: User, kind: 'verify' | 'reset') {
    const token =
      kind === 'verify'
        ? signer.emailToken('verify', user.id, 7 * 24 * 60 * MIN, '', now())
        : signer.emailToken('reset', user.id, 60 * MIN, user.passwordHash, now());
    const link = `${cfg.publicUrl}/?${kind}=${encodeURIComponent(token)}`;
    const m = mailText(user.lang, kind, user.name, link);
    try {
      await mailer({ to: user.email, ...m });
    } catch (e) {
      console.error('play: mail failed', e);
    }
  }

  async function tableByQr(qr: string): Promise<{ doc: LocationDoc; tableId: Id }> {
    const locId = await storage.locationOfQr(qr);
    const doc = locId ? await storage.getLocation(locId) : null;
    const table = doc?.tables.find((t) => t.qrToken === qr && t.active);
    if (!doc || !table) return fail('err_not_found', 404);
    return { doc, tableId: table.id };
  }
  function tableRes(doc: LocationDoc, tableId: Id, userId: Id | null): TableRes {
    const t = now();
    return {
      location: { id: doc.id, name: doc.name, barOpen: doc.barOpen, settings: doc.settings },
      table: L.tableView(doc, L.tableOf(doc, tableId), t, userId),
      serverNow: t,
    };
  }
  /** Runs a player action on the table: activity is worked out inside the transaction. */
  async function playerAction<R>(
    c: Context,
    fn: (doc: LocationDoc, tableId: Id, user: User, activity: ReturnType<typeof L.activityOf>, t: number) => R,
  ) {
    const user = await needUser(c);
    limit(actionLimit(user.id));
    const { doc, tableId } = await tableByQr(c.req.param('qr') ?? '');
    const others = (await storage.listLocations()).filter((d) => d.id !== doc.id);
    const t = now();
    const r = await update(doc.id, (d) => fn(d, tableId, user, L.activityOf([d, ...others], user.id, t), t));
    return { user, tableId, ...r };
  }

  // ---------------------------------------------------------------- auth

  app.get('/api/health', (c) => c.json({ ok: true }));

  app.post('/api/auth/register', async (c) => {
    limit(authLimit(ip(c)));
    const b = await body<{ name?: string; email?: string; password?: string; lang?: string }>(c);
    if (!isStr(b.name, 2, 60)) fail('err_bad_name');
    if (!isStr(b.email, 3, 200) || !EMAIL_RE.test(b.email!.trim())) fail('err_bad_email');
    if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 200) fail('err_weak_password');
    const user: User = {
      id: randomUUID(),
      email: b.email!.trim(),
      name: b.name!.trim(),
      passwordHash: await hashPassword(b.password!),
      verified: false,
      createdAt: now(),
      rulesVersion: 0,
      status: 'active',
      sessionVersion: 1,
      lang: isStr(b.lang, 2, 10) ? b.lang : undefined,
    };
    if (!(await storage.createUser(user))) fail('err_email_taken', 409);
    await log({ kind: 'register', userId: user.id, by: user.id });
    await sendMail(user, 'verify');
    login(c, user);
    return c.json(await me(c, user));
  });

  app.post('/api/auth/login', async (c) => {
    const b = await body<{ email?: string; password?: string }>(c);
    limit(authLimit(ip(c)));
    if (!isStr(b.email) || typeof b.password !== 'string') return fail('err_bad_login', 401);
    limit(authLimit(b.email.toLowerCase()));
    const u = await storage.getUserByEmail(b.email);
    if (!u || !(await checkPassword(b.password, u.passwordHash))) return fail('err_bad_login', 401);
    login(c, u);
    return c.json(await me(c, u));
  });

  app.post('/api/auth/logout', async (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.json(await me(c, null));
  });

  app.post('/api/auth/verify', async (c) => {
    const b = await body<{ token?: string }>(c);
    const tok = isStr(b.token, 1, 500) ? signer.readEmailToken('verify', b.token, now()) : null;
    if (!tok) return fail('err_bad_token');
    const u = await storage.updateUser(tok.userId, (x) => ({ ...x, verified: true }));
    if (!u) return fail('err_bad_token');
    return c.json(await me(c, await currentUser(c)));
  });

  app.post('/api/auth/resend', async (c) => {
    const u = await needUser(c);
    limit(mailLimit(u.id));
    if (!u.verified) await sendMail(u, 'verify');
    return c.json({ ok: true });
  });

  app.post('/api/auth/forgot', async (c) => {
    const b = await body<{ email?: string }>(c);
    limit(authLimit(ip(c)));
    if (!isStr(b.email)) return fail('err_bad_email');
    limit(mailLimit(b.email.toLowerCase()));
    const u = await storage.getUserByEmail(b.email);
    if (u) await sendMail(u, 'reset');
    return c.json({ ok: true }); // the same answer either way: no way to probe for accounts
  });

  app.post('/api/auth/reset', async (c) => {
    const b = await body<{ token?: string; password?: string }>(c);
    limit(authLimit(ip(c)));
    const tok = isStr(b.token, 1, 500) ? signer.readEmailToken('reset', b.token, now()) : null;
    if (!tok) return fail('err_bad_token');
    if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 200) return fail('err_weak_password');
    const old = await storage.getUser(tok.userId);
    if (!old || !signer.boundMatches(tok.bound, old.passwordHash)) return fail('err_bad_token');
    const hash = await hashPassword(b.password);
    const u = await storage.updateUser(old.id, (x) => ({ ...x, passwordHash: hash, verified: true, sessionVersion: x.sessionVersion + 1 }));
    login(c, u!);
    return c.json(await me(c, u));
  });

  app.get('/api/me', async (c) => c.json(await me(c, await currentUser(c))));

  app.patch('/api/me', async (c) => {
    const u = await needUser(c);
    const b = await body<{ name?: string; lang?: string }>(c);
    if (b.name !== undefined && !isStr(b.name, 2, 60)) fail('err_bad_name');
    const next = await storage.updateUser(u.id, (x) => ({
      ...x,
      name: b.name !== undefined ? b.name.trim() : x.name,
      lang: isStr(b.lang, 2, 10) ? b.lang : x.lang,
    }));
    return c.json(await me(c, next));
  });

  app.post('/api/rules/accept', async (c) => {
    const u = await needUser(c);
    const b = await body<{ version?: number }>(c);
    if (b.version !== RULES_VERSION) fail('err_bad_request');
    const next = await storage.updateUser(u.id, (x) => ({ ...x, rulesVersion: RULES_VERSION, rulesAcceptedAt: now() }));
    await log({ kind: 'rules_accept', userId: u.id, by: u.id, data: { version: RULES_VERSION, ip: ip(c) } });
    return c.json(await me(c, next));
  });

  // ---------------------------------------------------------------- locations, intents

  app.get('/api/locations', async (c) => {
    const t = now();
    const docs = await storage.listLocations();
    return c.json(docs.sort((a, b) => a.name.localeCompare(b.name)).map((d) => L.locationSummary(d, t)));
  });

  app.get('/api/locations/:id', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    const u = await currentUser(c);
    return c.json({ location: L.locationView(doc, now(), u?.id ?? null), serverNow: now() });
  });

  app.post('/api/locations/:id/intents', async (c) => {
    const u = await needUser(c);
    limit(actionLimit(u.id));
    const b = await body<{ at?: number; minutes?: number }>(c);
    if (!INTENT_MINUTES.includes(b.minutes as IntentMinutes)) fail('err_bad_request');
    const id = c.req.param('id');
    const t = now();
    const { doc, result } = await update(id, (d) => L.addIntent(d, u, Number(b.at), b.minutes as IntentMinutes, t, randomUUID()));
    // One plan at a time: drop the user's plans elsewhere.
    for (const other of await storage.listLocations())
      if (other.id !== id && other.intents.some((i) => i.userId === u.id))
        await update(other.id, (d) => void (d.intents = d.intents.filter((i) => i.userId !== u.id)));
    await log({ kind: 'intent', locationId: id, userId: u.id, by: u.id, data: { at: result.at, minutes: result.minutes } });
    return c.json({ location: L.locationView(doc, now(), u.id), serverNow: now() });
  });

  app.delete('/api/locations/:id/intents/:intentId', async (c) => {
    const u = await needUser(c);
    const { doc } = await update(c.req.param('id'), (d) => L.removeIntent(d, u.id, c.req.param('intentId')));
    return c.json({ location: L.locationView(doc, now(), u.id), serverNow: now() });
  });

  // ---------------------------------------------------------------- the table page

  app.get('/api/t/:qr', async (c) => {
    const { doc, tableId } = await tableByQr(c.req.param('qr'));
    const u = await currentUser(c);
    return c.json(tableRes(doc, tableId, u?.id ?? null));
  });

  app.post('/api/t/:qr/book', async (c) => {
    const b = await body<{ minutes?: number; conditionOk?: boolean; note?: string }>(c);
    if (!BOOKING_MINUTES.includes(b.minutes as BookingMinutes) || typeof b.conditionOk !== 'boolean') fail('err_bad_request');
    const note = isStr(b.note, 1, 1000) ? b.note.trim() : undefined;
    const r = await playerAction(c, (d, tableId, user, act, t) =>
      L.book(d, tableId, user, act, b.minutes as BookingMinutes, b.conditionOk!, t, randomUUID()),
    );
    const base = { locationId: r.doc.id, tableId: r.tableId, userId: r.user.id, by: r.user.id, bookingId: r.result.id };
    await log({ ...base, kind: 'book', data: { minutes: b.minutes, conditionOk: b.conditionOk } });
    if (!b.conditionOk || note) await log({ ...base, kind: 'report', data: { note: note ?? '', atBooking: true } });
    return c.json(tableRes(r.doc, r.tableId, r.user.id));
  });

  app.post('/api/t/:qr/extend', async (c) => {
    const b = await body<{ minutes?: number }>(c);
    if (!BOOKING_MINUTES.includes(b.minutes as BookingMinutes)) fail('err_bad_request');
    const r = await playerAction(c, (d, tableId, user, _a, t) => L.extend(d, tableId, user.id, b.minutes as BookingMinutes, t));
    await log({
      kind: 'extend',
      locationId: r.doc.id,
      tableId: r.tableId,
      userId: r.user.id,
      by: r.user.id,
      bookingId: r.result.id,
      data: { minutes: b.minutes },
    });
    return c.json(tableRes(r.doc, r.tableId, r.user.id));
  });

  app.post('/api/t/:qr/end', async (c) => {
    const r = await playerAction(c, (d, tableId, user, _a, t) => L.endOwn(d, tableId, user.id, t));
    await log({ kind: 'end', locationId: r.doc.id, tableId: r.tableId, userId: r.user.id, by: r.user.id, bookingId: r.result.id });
    return c.json(tableRes(r.doc, r.tableId, r.user.id));
  });

  app.post('/api/t/:qr/queue', async (c) => {
    const r = await playerAction(c, (d, tableId, user, act, t) => {
      const fresh = !d.queue.some((e) => e.tableId === tableId && e.userId === user.id);
      return { entry: L.joinQueue(d, tableId, user, act, t, randomUUID()), fresh };
    });
    if (r.result.fresh) await log({ kind: 'queue_join', locationId: r.doc.id, tableId: r.tableId, userId: r.user.id, by: r.user.id });
    return c.json(tableRes(r.doc, r.tableId, r.user.id));
  });

  app.delete('/api/t/:qr/queue', async (c) => {
    const r = await playerAction(c, (d, _t, user) => L.leaveQueue(d, user.id));
    if (r.result) await log({ kind: 'queue_leave', locationId: r.doc.id, tableId: r.tableId, userId: r.user.id, by: r.user.id });
    return c.json(tableRes(r.doc, r.tableId, r.user.id));
  });

  app.post('/api/t/:qr/report', async (c) => {
    const u = await needUser(c);
    limit(actionLimit(u.id));
    const b = await body<{ note?: string }>(c);
    if (!isStr(b.note, 1, 1000)) fail('err_bad_request');
    const { doc, tableId } = await tableByQr(c.req.param('qr'));
    const running = L.runningBooking(doc, tableId, now());
    await log({ kind: 'report', locationId: doc.id, tableId, userId: u.id, by: u.id, bookingId: running?.id, data: { note: b.note!.trim() } });
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------- bar

  app.post('/api/bar/login', async (c) => {
    limit(authLimit(ip(c)));
    const b = await body<{ locationId?: string; key?: string }>(c);
    const doc = isStr(b.locationId, 1, 64) ? await storage.getLocation(b.locationId) : null;
    if (!doc || !doc.barKeyHash || !isStr(b.key, 1, 200) || sha256(b.key) !== doc.barKeyHash) return fail('err_bad_bar_key', 403);
    setCookie(c, BAR_COOKIE + doc.id, signer.bar(doc.id, doc.barKeyVersion), { ...cookieOpts, maxAge: 400 * 86400 });
    return c.json({ ok: true });
  });

  app.post('/api/bar/:id/logout', async (c) => {
    deleteCookie(c, BAR_COOKIE + c.req.param('id'), { path: '/' });
    return c.json({ ok: true });
  });

  async function barRes(doc: LocationDoc): Promise<BarRes> {
    const t = now();
    const reports = await storage.events({ locationId: doc.id, kinds: ['report'], from: t - 24 * 60 * MIN, limit: 30 });
    return {
      location: L.locationView(doc, t, null, true),
      ballsOut: doc.bookings
        .filter((b) => b.ball === 'out')
        .sort((a, b) => (a.ballOutAt ?? 0) - (b.ballOutAt ?? 0))
        .map((b) => ({
          bookingId: b.id,
          tableName: doc.tables.find((x) => x.id === b.tableId)?.name ?? '?',
          player: b.userName,
          since: b.ballOutAt ?? b.startsAt,
          endedAt: L.bookingEnd(b),
          overdue: !L.isRunning(b, t) && t > L.bookingEnd(b) + doc.settings.ballGraceMin * MIN,
        })),
      reports: await reportViews(doc, reports),
      serverNow: t,
    };
  }

  async function names(ids: Iterable<string | undefined>): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const id of new Set(ids)) {
      if (!id || id === 'bar' || id === 'system' || out.has(id)) continue;
      const u = await storage.getUser(id);
      if (u) out.set(id, u.name);
    }
    return out;
  }

  async function reportViews(doc: LocationDoc, events: LogEvent[]): Promise<ReportView[]> {
    const n = await names(events.map((e) => e.userId));
    return events.map((e) => ({
      at: e.at,
      kind: e.kind,
      tableId: e.tableId,
      tableName: doc.tables.find((t) => t.id === e.tableId)?.name,
      userName: e.userId ? n.get(e.userId) : undefined,
      note: String(e.data?.note ?? ''),
    }));
  }

  app.get('/api/bar/:id', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    await needStaff(c, doc);
    return c.json(await barRes(doc));
  });

  /** A bar/admin action on a location, logged. */
  async function staffAction(
    c: Context,
    fn: (doc: LocationDoc, by: string, t: number) => Array<Omit<LogEvent, 'at' | 'locationId' | 'by'>>,
  ) {
    const doc0 = await loadDoc(c.req.param('id') ?? '');
    const staff = await needStaff(c, doc0);
    const t = now();
    const { doc, result } = await update(doc0.id, (d) => fn(d, staff.by, t));
    for (const e of result) await log({ ...e, at: t, locationId: doc.id, by: staff.by });
    return c.json(await barRes(doc));
  }

  app.post('/api/bar/:id/open', async (c) => {
    const b = await body<{ open?: boolean }>(c);
    if (typeof b.open !== 'boolean') fail('err_bad_request');
    return staffAction(c, (d, _by, t) => {
      if (d.barOpen === b.open) return [];
      const ended = L.setBarOpen(d, b.open!, t);
      return [
        { kind: b.open ? 'bar_open' : 'bar_close' },
        ...ended.map((x) => ({ kind: 'end' as EventKind, tableId: x.tableId, userId: x.userId, bookingId: x.id, data: { reason: 'close' } })),
      ];
    });
  });

  app.post('/api/bar/:id/bookings/:bid/ball', async (c) => {
    const b = await body<{ ball?: string }>(c);
    if (b.ball !== 'out' && b.ball !== 'back' && b.ball !== 'lost') return fail('err_bad_request');
    const ball = b.ball;
    return staffAction(c, (d, _by, t) => {
      const x = L.setBall(d, c.req.param('bid'), ball, t);
      const kind: EventKind = ball === 'out' ? 'ball_out' : ball === 'back' ? 'ball_back' : 'ball_lost';
      return [{ kind, tableId: x.tableId, userId: x.userId, bookingId: x.id }];
    });
  });

  app.post('/api/bar/:id/bookings/:bid/end', async (c) =>
    staffAction(c, (d, by, t) => {
      const x = L.staffEnd(d, c.req.param('bid'), by === 'bar' ? 'bar' : 'admin', t);
      return [{ kind: 'end', tableId: x.tableId, userId: x.userId, bookingId: x.id, data: { reason: 'staff' } }];
    }),
  );

  app.post('/api/bar/:id/tables/:tid/lock', async (c) => {
    const b = await body<{ reason?: string; note?: string }>(c);
    if (!LOCK_REASONS.includes(b.reason as LockReason)) fail('err_bad_request');
    const note = isStr(b.note, 1, 300) ? b.note.trim() : undefined;
    return staffAction(c, (d, by, t) => {
      const tid = c.req.param('tid');
      const ended = L.lockTable(d, tid, b.reason as LockReason, note, by, t);
      return [
        { kind: 'lock', tableId: tid, data: { reason: b.reason, note } },
        ...(ended ? [{ kind: 'end' as EventKind, tableId: tid, userId: ended.userId, bookingId: ended.id, data: { reason: 'lock' } }] : []),
      ];
    });
  });

  app.post('/api/bar/:id/tables/:tid/unlock', async (c) =>
    staffAction(c, (d, _by, t) => {
      L.unlockTable(d, c.req.param('tid'), t);
      return [{ kind: 'unlock', tableId: c.req.param('tid') }];
    }),
  );

  // ---------------------------------------------------------------- admin

  async function adminRes(doc: LocationDoc): Promise<AdminLocationRes> {
    const list = [];
    for (const id of doc.admins) {
      const u = await storage.getUser(id);
      if (u) list.push({ id: u.id, name: u.name, email: u.email });
    }
    return { location: L.locationView(doc, now(), null, true), admins: list, hasBarKey: !!doc.barKeyHash, serverNow: now() };
  }

  app.post('/api/admin/locations', async (c) => {
    await needSuper(c);
    const b = await body<{ name?: string; address?: string }>(c);
    if (!isStr(b.name, 2, 100)) fail('err_bad_name');
    const t = now();
    const doc: LocationDoc = {
      id: randomUUID(),
      name: b.name!.trim(),
      address: isStr(b.address, 1, 200) ? b.address.trim() : '',
      createdAt: t,
      settings: { ...DEFAULT_SETTINGS },
      admins: [],
      barKeyVersion: 0,
      barOpen: false,
      barChangedAt: t,
      tables: [],
      bookings: [],
      queue: [],
      intents: [],
    };
    await storage.createLocation(doc);
    return c.json(await adminRes(doc));
  });

  app.get('/api/admin/locations/:id', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    await needAdmin(c, doc);
    return c.json(await adminRes(doc));
  });

  /** An admin change to a location's setup. */
  async function adminChange(c: Context, fn: (doc: LocationDoc) => void) {
    const doc0 = await loadDoc(c.req.param('id') ?? '');
    await needAdmin(c, doc0);
    const { doc } = await update(doc0.id, fn);
    return c.json(await adminRes(doc));
  }

  const SETTING_RANGES: Record<keyof Settings, [number, number]> = {
    extendWindowMin: [1, 60],
    maxTotalMin: [30, 600],
    offerMin: [1, 30],
    queueTtlMin: [10, 300],
    ballGraceMin: [0, 120],
    pickupMin: [1, 60],
  };

  app.patch('/api/admin/locations/:id', async (c) => {
    const b = await body<{ name?: string; address?: string; settings?: Partial<Settings> }>(c);
    if (b.name !== undefined && !isStr(b.name, 2, 100)) fail('err_bad_name');
    const settings: Partial<Settings> = {};
    for (const [k, v] of Object.entries(b.settings ?? {})) {
      const range = SETTING_RANGES[k as keyof Settings];
      if (!range || !Number.isInteger(v) || v < range[0] || v > range[1]) fail('err_bad_request');
      settings[k as keyof Settings] = v;
    }
    return adminChange(c, (d) => {
      if (b.name !== undefined) d.name = b.name.trim();
      if (typeof b.address === 'string') d.address = b.address.trim().slice(0, 200);
      d.settings = { ...d.settings, ...settings };
    });
  });

  app.post('/api/admin/locations/:id/tables', async (c) => {
    const b = await body<{ name?: string }>(c);
    if (!isStr(b.name, 1, 60)) fail('err_bad_name');
    return adminChange(c, (d) => {
      d.tables.push({ id: randomUUID(), name: b.name!.trim(), qrToken: newKey(9), active: true });
    });
  });

  app.patch('/api/admin/locations/:id/tables/:tid', async (c) => {
    const b = await body<{ name?: string; active?: boolean }>(c);
    if (b.name !== undefined && !isStr(b.name, 1, 60)) fail('err_bad_name');
    return adminChange(c, (d) => {
      const t = L.tableOf(d, c.req.param('tid'));
      if (b.name !== undefined) t.name = b.name.trim();
      if (typeof b.active === 'boolean') t.active = b.active;
    });
  });

  // A new QR token: the old sticker stops working (e.g. it was copied and misused).
  app.post('/api/admin/locations/:id/tables/:tid/qr', async (c) =>
    adminChange(c, (d) => {
      L.tableOf(d, c.req.param('tid')).qrToken = newKey(9);
    }),
  );

  app.post('/api/admin/locations/:id/admins', async (c) => {
    const b = await body<{ email?: string }>(c);
    const u = isStr(b.email) ? await storage.getUserByEmail(b.email) : null;
    if (!u) return fail('err_not_found', 404);
    return adminChange(c, (d) => {
      if (!d.admins.includes(u.id)) d.admins.push(u.id);
    });
  });

  app.delete('/api/admin/locations/:id/admins/:uid', async (c) =>
    adminChange(c, (d) => {
      d.admins = d.admins.filter((x) => x !== c.req.param('uid'));
    }),
  );

  app.post('/api/admin/locations/:id/bar-key', async (c) => {
    const doc0 = await loadDoc(c.req.param('id'));
    await needAdmin(c, doc0);
    const key = newKey(12);
    await update(doc0.id, (d) => {
      d.barKeyHash = sha256(key);
      d.barKeyVersion += 1;
    });
    return c.json({ key, link: `${cfg.publicUrl}/#/bar/${doc0.id}?key=${encodeURIComponent(key)}` });
  });

  app.get('/api/admin/locations/:id/events', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    await needAdmin(c, doc);
    const q = c.req.query();
    const num = (s?: string) => (s && Number.isFinite(Number(s)) ? Number(s) : undefined);
    const events = await storage.events({
      locationId: doc.id,
      tableId: q.tableId || undefined,
      from: num(q.from),
      to: num(q.to),
      limit: Math.min(num(q.limit) ?? 300, 1000),
    });
    const n = await names(events.flatMap((e) => [e.userId, e.by]));
    const out: EventView[] = events.map((e) => ({
      ...e,
      userName: e.userId ? n.get(e.userId) : undefined,
      byName: e.by ? n.get(e.by) : undefined,
      tableName: doc.tables.find((t) => t.id === e.tableId)?.name,
    }));
    return c.json(out);
  });

  app.get('/api/admin/users', async (c) => {
    await needSuper(c);
    const users = await storage.listUsers(c.req.query('q'), 200);
    return c.json(
      users.map(
        (u): AdminUserView => ({
          id: u.id,
          name: u.name,
          email: u.email,
          verified: u.verified,
          createdAt: u.createdAt,
          banned: u.status === 'banned',
          banNote: u.banNote,
        }),
      ),
    );
  });

  app.post('/api/admin/users/:uid/ban', async (c) => {
    const admin = await needSuper(c);
    const b = await body<{ banned?: boolean; note?: string }>(c);
    if (typeof b.banned !== 'boolean') fail('err_bad_request');
    const note = isStr(b.note, 1, 500) ? b.note.trim() : undefined;
    const u = await storage.updateUser(c.req.param('uid'), (x) => ({
      ...x,
      status: b.banned ? 'banned' : 'active',
      banNote: b.banned ? note : undefined,
      sessionVersion: b.banned ? x.sessionVersion + 1 : x.sessionVersion,
    }));
    if (!u) return fail('err_not_found', 404);
    await log({ kind: b.banned ? 'ban' : 'unban', userId: u.id, by: admin.id, data: note ? { note } : undefined });
    return c.json({ ok: true });
  });

  return app;
}
