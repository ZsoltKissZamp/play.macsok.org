// The API. Every change to a location runs the rules in shared/logic.ts inside
// storage.updateLocation, so two people can never take the same table.
import { randomInt, randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import type {
  AdminLocationRes,
  AdminLocationSummary,
  GameRes,
  GameRowView,
  MyGamesRes,
  TableTypesRes,
  TableTypeView,
  AdminFeedbackView,
  AdminUserView,
  SignupStatsRes,
  LocationUserView,
  UserFilter,
  UserSort,
  BarRes,
  ConfirmView,
  EventView,
  MeRes,
  MeUser,
  PlayEventRes,
  PlayEventSummary,
  ReportView,
  TableRes,
  TournamentRes,
  UserStatsRes,
} from '../shared/api';
import { USER_FILTERS, USER_SORTS } from '../shared/api';
import { Fail, fail } from '../shared/errors';
import * as T from '../shared/engine/tournament';
import type { Tournament } from '../shared/engine/types';
import * as E from '../shared/events';
import { cleanJpeg } from '../shared/images';
import * as L from '../shared/logic';
import * as O from '../shared/official';
import * as G from '../shared/games';
import * as Q from '../shared/playQueue';
import * as C from '../shared/cup';
import { applyTableInfo, parseTableInfo, sportOf, type TableInfoInput } from '../shared/tableInfo';
import * as TT from '../shared/tableTypes';
import { hoursAround, parseHours } from '../shared/hours';
import { findLocation, freeSlug, setSlug } from '../shared/slug';
import { computeUserStats, SESSION_KINDS } from '../shared/stats';
import { EVENT_MAX_MS, isMultiDay } from '../shared/eventForm';
import { countSources, parseSourceToken, toSignupSource } from '../shared/source';
import { LOG_RETENTION_DAYS, TERMS_VERSION } from '../shared/legal';
import { anonymizeEvent, anonymizeLocation, blocksDeletion, DELETED_NAME } from '../shared/privacy';
import {
  ARCHIVE_PAGE,
  FEEDBACK_KINDS,
  FEEDBACK_PER_DAY,
  MAX_FEEDBACK_IMAGES,
  MAX_FEEDBACK_TEXT,
  BOOKING_MINUTES,
  MAX_IMAGE_BYTES,
  MAX_LOCATION_PHOTOS,
  MAX_NEW_TABLES,
  OWN_MAX_TABLES,
  SPORTS,
  MAX_TABLE_PHOTOS,
  DEFAULT_SETTINGS,
  INTENT_MINUTES,
  LOCK_MINUTES,
  LOCK_REASONS,
  REJECT_REASONS,
  RESULT_CONFIRMS,
  ROLES,
  RULES_VERSION,
  THEMES,
  type Booking,
  type BookingMinutes,
  type EventKind,
  type Feedback,
  type FeedbackKind,
  type Game,
  type GameFormat,
  GAME_FORMATS,
  type Id,
  type IntentMinutes,
  type LocationDoc,
  type LockReason,
  type LogEvent,
  type Participant,
  type PlayEvent,
  type RejectReason,
  type ResultConfirm,
  type Role,
  type Settings,
  type Sport,
  type TableType,
  type Theme,
  type User,
} from '../shared/types';
import { checkPassword, hashPassword, newKey, rateLimiter, Signer } from './auth';
import { eventMailText, feedbackMailText, locationMailText, mailText, officialRequestMailText, tableTypeRequestMailText, type EventMailKind, type Mailer } from './mail';
import { authUrl, identify, newFlow, type GoogleConfig, type GoogleFlow } from './google';
import type { Storage, StoredImage } from './storage';

export interface AppConfig {
  storage: Storage;
  secret: string;
  mailer: Mailer;
  /** Links in emails and QR codes start with this, e.g. https://play.macsok.org */
  publicUrl: string;
  /** These users administer everything. */
  adminEmails: string[];
  secureCookies: boolean;
  /** The key of /api/cron (reminders); without it the endpoint is off. */
  cronSecret?: string;
  /** Times in emails are written in this zone. */
  timeZone?: string;
  /** "Continue with Google"; without it the button is not shown. */
  google?: GoogleConfig;
  /** For the tests: Google's token endpoint. */
  fetch?: typeof fetch;
  now?: () => number;
}

const SESSION_COOKIE = 'play_s';
/** While the user is at Google: the login's state, nonce, PKCE verifier and where to go back. */
const GOOGLE_COOKIE = 'play_g';
const COOKIE_DAYS = 180;
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** What a player does at a location that shows they have been there (not what is done to them by staff). */
const VISIT_KINDS = ['book', 'request', 'request_cancel', 'extend', 'queue_join', 'intent', 'report', 'event_join', 'match_result'] as const satisfies readonly EventKind[];
/** How often a visit to a location is written down (per person). */
const VISIT_EVERY = 6 * 60 * MIN;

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
  const timeZone = cfg.timeZone ?? 'Europe/Bucharest';
  const admins = new Set(cfg.adminEmails.map((e) => e.trim().toLowerCase()).filter(Boolean));
  const authLimit = rateLimiter(20, 10 * MIN);
  const mailLimit = rateLimiter(5, 60 * MIN);
  const actionLimit = rateLimiter(120, MIN);
  const uploadLimit = rateLimiter(40, 60 * MIN);

  const app = new Hono();
  // Pictures come as base64 in JSON (a third bigger than the bytes); everything else is small.
  const smallBody = bodyLimit({ maxSize: 64 * 1024 });
  const imageBody = bodyLimit({ maxSize: Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 4096 });
  // Feedback may bring a few pictures at once.
  const feedbackBody = bodyLimit({ maxSize: MAX_FEEDBACK_IMAGES * (Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 64) + 64 * 1024 });
  const UPLOADS = /^\/api\/(me\/avatar|locations\/[^/]+\/photos)$/;
  app.use('/api/*', (c, next) =>
    (c.req.method === 'POST' && UPLOADS.test(c.req.path) ? imageBody : c.req.method === 'POST' && c.req.path === '/api/feedback' ? feedbackBody : smallBody)(c, next),
  );
  // Cookies are SameSite=Lax, and every change needs a JSON body, which a form on another
  // site cannot send: together that keeps other sites from acting for the user. The one form
  // taken is Google's answer, which only passes code and state on (see the Google section).
  // The same security headers as public/.htaccess, for what this server answers itself (the API,
  // and the built app where no web server stands in front).
  app.use('*', async (c, next) => {
    await next();
    c.header('Strict-Transport-Security', 'max-age=15552000');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
    c.header('Cross-Origin-Opener-Policy', 'same-origin');
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
    if (!c.res.headers.has('Content-Security-Policy'))
      c.header(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; " +
          "manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      );
    c.header('X-Content-Type-Options', 'nosniff');
  });
  app.use('/api/*', async (_c, next) => {
    slugsDone ??= fillSlugs().catch((e) => {
      slugsDone = null; // the next request tries again; until then the ids do
      console.error('play: location names', e);
    });
    await slugsDone;
    // Nothing runs between requests: the first one after an opening or a closing does it.
    if (now() >= hoursCheckAt) hoursRun ??= followHours().finally(() => (hoursRun = null));
    await hoursRun;
    return next();
  });
  app.use('/api/*', async (c, next) => {
    const googleForm = c.req.method === 'POST' && c.req.path === '/api/auth/google/callback';
    // GET and HEAD read; every change needs a JSON body.
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && !googleForm && !(c.req.header('content-type') ?? '').includes('application/json'))
      return c.json({ error: 'err_bad_request' }, 415);
    c.header('Cache-Control', 'no-store');
    // Answers are what their Content-Type says: browsers must not guess (an upload posing as HTML).
    c.header('X-Content-Type-Options', 'nosniff');
    await next();
  });
  app.onError((err, c) => {
    // Hono's own refusals (a body over the limit: 413) keep their status; not a server error.
    if (err instanceof HTTPException) return c.json({ error: 'err_bad_request' }, err.status);
    if (err instanceof Fail) return c.json({ error: err.key, ...(err.params ? { params: err.params } : {}) }, err.status as 400);
    console.error(err);
    return c.json({ error: 'err_server' }, 500);
  });

  // ---------------------------------------------------------------- helpers

  /**
   * The client's address, for the rate limits. The proxy in front (Plesk's nginx) appends the
   * address it saw to X-Forwarded-For, so the last entry is the real one; the entries before it
   * are whatever the client sent, and taking those would let anyone dodge the limits.
   */
  const ip = (c: Context) => {
    const last = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim();
    if (last) return last;
    try {
      return getConnInfo(c).remote.address ?? 'local';
    } catch {
      return 'local'; // the tests call the app without a socket
    }
  };
  const limit = (ok: boolean) => ok || fail('err_rate_limit', 429);
  const cookieOpts = { httpOnly: true, secure: cfg.secureCookies, sameSite: 'Lax' as const, path: '/', maxAge: COOKIE_DAYS * 86400 };
  /**
   * ADMIN_EMAILS are admins whatever their stored role: nobody can lock them out. Only once the
   * address is proven (verified, or Google): otherwise anyone could register an admin's address
   * that has no account yet and be an admin at once.
   */
  const isFixedAdmin = (u: User) => u.verified && admins.has(u.email.toLowerCase());
  const roleOf = (u: User): Role => (isFixedAdmin(u) ? 'admin' : (u.role ?? 'user'));
  const isAdmin = (u: User) => roleOf(u) === 'admin';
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
  /** A logged-in user who is not banned. */
  async function needActive(c: Context): Promise<User> {
    const u = await needUser(c);
    return u.status === 'banned' ? fail('err_banned', 403) : u;
  }
  const login = (c: Context, u: User) => setCookie(c, SESSION_COOKIE, signer.session(u.id, u.sessionVersion), cookieOpts);

  /** A location that is not public exists only for admins and its bar users. */
  const canSee = (u: User | null, doc: LocationDoc) =>
    (!doc.deletedAt && doc.public) || (!!u && u.status !== 'banned' && (isAdmin(u) || barLocations(u, [doc]).length > 0));

  /**
   * The locations whose bar this user works: those given to them with the bar role, and those
   * they are the local admin of.
   */
  function barLocations(u: User | null, docs: LocationDoc[]): Id[] {
    if (!u || u.status === 'banned') return [];
    const bar = roleOf(u) === 'bar';
    return docs.filter((d) => !d.deletedAt && ((bar && u.barOf?.includes(d.id)) || u.managerOf?.includes(d.id))).map((d) => d.id);
  }
  /** The locations this user is the local admin of (a deleted one pauses it). */
  function managedLocations(u: User | null, docs: LocationDoc[]): Id[] {
    if (!u || u.status === 'banned' || isAdmin(u)) return [];
    return docs.filter((d) => !d.deletedAt && u.managerOf?.includes(d.id)).map((d) => d.id);
  }

  /** The locations in use: the soft-deleted ones are left out. */
  const liveLocations = async () => (await storage.listLocations()).filter((d) => !d.deletedAt);
  /** When the opening hours may ask for something next; at most a minute ahead. */
  let hoursCheckAt = 0;
  let hoursRun: Promise<void> | null = null;
  /** The bars that open and close by their opening hours (PLAN.md 20.). */
  async function followHours() {
    const t = now();
    let next = t + MIN;
    try {
      for (const d of await liveLocations()) {
        if (!d.hours?.auto) continue;
        next = Math.min(next, hoursAround(d.hours, t).next?.at ?? next);
        if (!L.dueByHours(d, t)) continue;
        const { doc, result } = await update(d.id, (x) => {
          const due = L.dueByHours(x, t);
          return due ? { due, ended: L.setBarOpen(x, due.open, due.at) } : null;
        });
        if (result) await logBar(doc.id, 'system', result.due.open, result.ended, result.due.at);
      }
    } catch (e) {
      console.error('play: opening hours', e); // again in a minute; the bar can do it by hand
    }
    hoursCheckAt = next;
  }
  const barLog = (open: boolean, ended: Booking[]) => [
    { kind: (open ? 'bar_open' : 'bar_close') as EventKind },
    ...ended.map((x) => ({
      kind: (x.status === 'cancelled' ? 'request_cancel' : 'end') as EventKind,
      tableId: x.tableId,
      userId: x.userId,
      bookingId: x.id,
      data: { reason: 'close' },
    })),
  ];
  async function logBar(locationId: Id, by: Id, open: boolean, ended: Booking[], at: number) {
    for (const e of barLog(open, ended)) await log({ ...e, locationId, by, at });
  }

  /** Those made before locations had a name in the address get theirs: once, at the first request. */
  let slugsDone: Promise<void> | null = null;
  const fillSlugs = async () => {
    const all = (await storage.listLocations()).map((d) => ({ id: d.id, name: d.name, createdAt: d.createdAt, slug: d.slug, oldSlugs: d.oldSlugs }));
    for (const d of all.sort((a, b) => a.createdAt - b.createdAt)) {
      if (d.slug) continue;
      const slug = (d.slug = freeSlug(d.name, all, d.id));
      await storage.updateLocation(d.id, (x) => void (x.slug ??= slug));
    }
  };
  /** A location; a soft-deleted one only when asked for (admin pages). */
  async function loadDoc(id: Id, withDeleted = false): Promise<LocationDoc> {
    const doc = await storage.getLocation(id);
    return doc && (withDeleted || !doc.deletedAt) ? doc : fail('err_not_found', 404);
  }
  async function update<R>(id: Id, fn: (doc: LocationDoc) => R): Promise<{ doc: LocationDoc; result: R }> {
    const t = now();
    const r = await storage.updateLocation(id, (doc) => {
      L.prune(doc, t);
      return fn(doc);
    });
    return r ?? fail('err_not_found', 404);
  }

  type Staff = { role: 'admin' | 'bar'; by: Id };
  /**
   * Who may work this location's bar: the bar users given this location, and admins (they have
   * no bar button, but can step in).
   */
  async function needStaff(c: Context, doc: LocationDoc): Promise<Staff> {
    const u = await needUser(c);
    if (u.status === 'banned') fail('err_forbidden', 403);
    if (isAdmin(u)) return { role: 'admin', by: u.id };
    if (!barLocations(u, [doc]).length) fail('err_forbidden', 403);
    return { role: 'bar', by: u.id };
  }
  async function needAdmin(c: Context): Promise<User> {
    const u = await needUser(c);
    if (u.status === 'banned' || !isAdmin(u)) fail('err_forbidden', 403);
    return u;
  }
  /** An admin, or this location's local admin (who sees the deleted one no more). */
  async function needLocalAdmin(c: Context, doc: LocationDoc): Promise<User> {
    const u = await needUser(c);
    if (u.status === 'banned') fail('err_forbidden', 403);
    if (!isAdmin(u) && !managedLocations(u, [doc]).length) fail('err_forbidden', 403);
    return u;
  }

  /** PLAN.md 13.: a verified user who is not banned (nor an admin: they have the admin form) makes one own location. */
  const mayCreateOwn = (u: User, all: LocationDoc[]) => u.verified && u.status !== 'banned' && !isAdmin(u) && O.canCreateOwn(all, u.id);

  /** What the user takes part in: now (bookings, running tournaments), and published events not over yet, soonest first. */
  async function takesPartIn(u: User, docs: LocationDoc[], t: number): Promise<Pick<MeRes, 'myNow' | 'myEvents'>> {
    const live = new Map(docs.map((d) => [d.id, d]));
    const res: Pick<MeRes, 'myNow' | 'myEvents'> = { myNow: L.sessionsOf(docs, u.id, t), myEvents: [] };
    for (const ev of await storage.listPlayEvents({ startsFrom: t - EVENT_MAX_MS - E.OVERRUN_MS })) {
      const doc = live.get(ev.locationId);
      if (!doc || !canSeeEvent(u, ev, doc)) continue;
      res.myNow.push(...E.tournamentsNow(ev, doc, u.id, t));
      // Waiting in line counts too.
      if (!ev.booking && ev.status === 'published' && ev.endsAt > t && E.isSignedUp(ev, u.id)) res.myEvents.push(ev.id);
    }
    return res;
  }

  async function me(_c: Context, user: User | null): Promise<MeRes> {
    const all = await storage.listLocations();
    const docs = all.filter((d) => !d.deletedAt);
    const t = now();
    const mu: MeUser | null = user && {
      id: user.id,
      name: user.name,
      email: user.email,
      verified: user.verified,
      rulesVersion: user.rulesVersion,
      termsVersion: user.termsVersion ?? 0,
      hasPassword: !!user.passwordHash,
      banned: user.status === 'banned',
      role: roleOf(user),
      lang: user.lang,
      ...(user.theme ? { theme: user.theme } : {}),
      ...(user.avatarId ? { avatarId: user.avatarId } : {}),
    };
    return {
      user: mu,
      activity: user ? L.activityOf(docs, user.id, t) : null,
      barOf: barLocations(user, docs),
      manageOf: managedLocations(user, docs),
      ...(user ? await takesPartIn(user, docs, t) : { myNow: [], myEvents: [] }),
      ...(user && O.ownLocationOf(all, user.id) ? { ownLocationId: O.ownLocationOf(all, user.id)!.id } : {}),
      canCreateLocation: !!user && mayCreateOwn(user, all),
      google: !!cfg.google,
      serverNow: t,
    };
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

  async function tableByQr(qr: string, viewer: User | null): Promise<{ doc: LocationDoc; tableId: Id }> {
    const locId = await storage.locationOfQr(qr);
    const doc = locId ? await storage.getLocation(locId) : null;
    const table = doc?.tables.find((t) => t.qrToken === qr && t.active);
    if (!doc || doc.deletedAt || !table || !canSee(viewer, doc)) return fail('err_not_found', 404);
    return { doc, tableId: table.id };
  }
  function tableRes(doc: LocationDoc, tableId: Id, userId: Id | null): TableRes {
    const t = now();
    const closesAt = L.closesAt(doc, t);
    return {
      location: { id: doc.id, name: doc.name, barOpen: doc.barOpen, settings: doc.settings, ...(closesAt ? { closesAt } : {}) },
      table: L.tableView(doc, L.tableOf(doc, tableId), t, userId),
      ...(userId && L.bannedHere(doc, userId) ? { bannedHere: true } : {}),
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
    const { doc, tableId } = await tableByQr(c.req.param('qr') ?? '', user);
    const others = (await liveLocations()).filter((d) => d.id !== doc.id);
    const t = now();
    const r = await update(doc.id, (d) => fn(d, tableId, user, L.activityOf([d, ...others], user.id, t), t));
    return { user, tableId, ...r };
  }

  // ---------------------------------------------------------------- auth

  app.get('/api/health', (c) => c.json({ ok: true }));

  /** Where a new user came from (PLAN.md 17): the client's token, with its ids looked up. */
  async function signupSource(x: unknown): Promise<User['source']> {
    const p = parseSourceToken(x);
    if (!p) return undefined;
    if (p.kind === 'table') {
      const locationId = await storage.locationOfQr(p.qr);
      const doc = locationId ? await storage.getLocation(locationId) : null;
      return toSignupSource(p, { locationId: doc?.id, tableId: doc?.tables.find((t) => t.qrToken === p.qr)?.id }, now());
    }
    if (p.kind === 'event') {
      const ev = await storage.getPlayEvent(p.eventId);
      return toSignupSource(p, { eventId: ev?.id, locationId: ev?.locationId }, now());
    }
    return toSignupSource(p, {}, now());
  }
  const sourceLog = (u: User) => (u.source ? { source: u.source.kind, ...(u.source.locationId ? { locationId: u.source.locationId } : {}) } : undefined);

  app.post('/api/auth/register', async (c) => {
    limit(authLimit(ip(c)));
    const b = await body<{ name?: string; email?: string; password?: string; lang?: string; acceptTerms?: unknown; ageOk?: unknown; source?: unknown }>(c);
    // The terms and the privacy notice, and the age: before anything is stored.
    if (b.acceptTerms !== true || b.ageOk !== true) fail('err_terms');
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
      termsVersion: TERMS_VERSION,
      termsAcceptedAt: now(),
      status: 'active',
      sessionVersion: 1,
      lang: isStr(b.lang, 2, 10) ? b.lang : undefined,
      source: await signupSource(b.source),
    };
    if (!(await storage.createUser(user))) fail('err_email_taken', 409);
    await log({ kind: 'register', userId: user.id, by: user.id, data: sourceLog(user) });
    await log({ kind: 'terms_accept', userId: user.id, by: user.id, data: { version: TERMS_VERSION, ageOk: true, ip: ip(c) } });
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

  // ---------------------------------------------------------------- Google

  const googleRedirect = `${cfg.publicUrl}/api/auth/google/callback`;
  const googleCookie = { ...cookieOpts, path: '/api/auth/google', maxAge: 10 * 60 };
  /** Where the app may send the user back: a path of its own (#/…), nothing else. */
  const safeNext = (x: string | undefined) => (x && /^\/(?![/\\])[^\s]{0,300}$/.test(x) ? x : '/');

  app.get('/api/auth/google/start', (c) => {
    const g = cfg.google ?? fail('err_not_found', 404);
    limit(authLimit(ip(c)));
    const flow = newFlow();
    const next = Buffer.from(safeNext(c.req.query('next'))).toString('base64url');
    const lang = /^[a-z]{2}$/.test(c.req.query('lang') ?? '') ? c.req.query('lang')! : '-';
    // Where they came from, for a new account (checked again when it is used).
    const src = parseSourceToken(c.req.query('src')) ? Buffer.from(c.req.query('src')!).toString('base64url') : '-';
    setCookie(c, GOOGLE_COOKIE, signer.sign('g', flow.state, flow.nonce, flow.verifier, next, lang, src, now() + 10 * MIN), googleCookie);
    return c.redirect(authUrl(g, googleRedirect, flow), 302);
  });

  // Google posts its answer here (response_mode=form_post). The flow cookie is SameSite=Lax, so
  // a post from Google's site does not bring it: the answer goes on to the GET below as a plain
  // top-level navigation, which does. Only code, state and error go on; nothing is done here.
  app.post('/api/auth/google/callback', async (c) => {
    const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
    const q = new URLSearchParams();
    for (const k of ['state', 'code', 'error'] as const) {
      const v = form[k];
      if (typeof v === 'string' && v.length <= 2000) q.set(k, v);
    }
    return c.redirect(`/api/auth/google/callback?${q}`, 303);
  });

  app.get('/api/auth/google/callback', async (c) => {
    const g = cfg.google ?? fail('err_not_found', 404);
    const p = signer.verify(getCookie(c, GOOGLE_COOKIE));
    deleteCookie(c, GOOGLE_COOKIE, { path: '/api/auth/google' });
    const failed = () => c.redirect('/#/login?error=err_google', 302);
    // Cancelled at Google: simply back to the login.
    if (c.req.query('error')) return c.redirect('/#/login', 302);
    if (!p || p.length !== 8 || p[0] !== 'g' || Number(p[7]) < now()) return failed();
    const [, state, nonce, verifier, next, lang, src] = p;
    const code = c.req.query('code');
    if (c.req.query('state') !== state || !isStr(code, 1, 2000)) return failed();
    const flow: GoogleFlow = { state, nonce, verifier };
    const id = await identify(g, googleRedirect, code, flow, now(), cfg.fetch);
    if (!id) return failed();
    const user = await googleUser(id, lang === '-' ? undefined : lang, src === '-' ? undefined : Buffer.from(src, 'base64url').toString('utf8'));
    if (!user) return failed();
    login(c, user);
    return c.redirect(`/#${safeNext(Buffer.from(next, 'base64url').toString('utf8'))}`, 302);
  });

  /** The user of a Google account: found by it, or by its (verified) address, or new. */
  async function googleUser(id: { sub: string; email: string; name: string }, lang?: string, src?: string): Promise<User | null> {
    const known = (await storage.getUserByGoogle(id.sub)) ?? (await storage.getUserByEmail(id.email));
    if (known) {
      // The address belongs to another Google account already.
      if (known.googleSub && known.googleSub !== id.sub) return null;
      if (known.googleSub) return known;
      // Linking. Someone may have registered this address without owning it (it was never
      // verified): their password and sessions go, the owner of the address takes it over.
      const takeover = !known.verified;
      const linked = await storage.updateUser(known.id, (x) => ({
        ...x,
        googleSub: id.sub,
        verified: true,
        ...(takeover ? { passwordHash: '', sessionVersion: x.sessionVersion + 1 } : {}),
      }));
      await log({ kind: 'google_link', userId: known.id, by: known.id, data: takeover ? { unverifiedBefore: true } : undefined });
      return linked;
    }
    const user: User = {
      id: randomUUID(),
      email: id.email,
      name: id.name,
      passwordHash: '', // none: Google, or a password set later with "forgot password"
      verified: true,
      createdAt: now(),
      rulesVersion: 0,
      status: 'active',
      sessionVersion: 1,
      googleSub: id.sub,
      lang,
      source: await signupSource(src),
    };
    if (!(await storage.createUser(user))) return storage.getUserByEmail(id.email); // created meanwhile
    await log({ kind: 'register', userId: user.id, by: user.id, data: { google: true, ...sourceLog(user) } });
    return user;
  }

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
    const b = await body<{ name?: string; lang?: string; theme?: unknown }>(c);
    if (b.name !== undefined && !isStr(b.name, 2, 60)) fail('err_bad_name');
    if (b.theme !== undefined && !THEMES.includes(b.theme as Theme)) fail('err_bad_request');
    // A banned user keeps the language, but not a new name (shown to the bar and to players).
    if (b.name !== undefined && b.name.trim() !== u.name && u.status === 'banned') fail('err_banned', 403);
    const next = await storage.updateUser(u.id, (x) => ({
      ...x,
      name: b.name !== undefined ? b.name.trim() : x.name,
      lang: isStr(b.lang, 2, 10) ? b.lang : x.lang,
      theme: b.theme !== undefined ? (b.theme as Theme) : x.theme,
    }));
    return c.json(await me(c, next));
  });

  // ---------------------------------------------------------------- the player's own summary

  /** Recent answers (a minute): the page asks again when the period changes or it is reopened. */
  const statsCache = new Map<string, { at: number; res: UserStatsRes }>();

  /** The player's own summary; ?from=<ms> limits it to a period (by start). Nobody else's. */
  app.get('/api/me/stats', async (c) => {
    const u = await needUser(c);
    const raw = c.req.query('from');
    const from = raw === undefined || raw === '' ? null : Number(raw);
    if (from !== null && !(Number.isInteger(from) && from >= 0)) fail('err_bad_request');
    const t = now();
    const key = `${u.id}:${from ?? ''}`;
    const hit = statsCache.get(key);
    if (hit && t - hit.at < MIN) return c.json({ ...hit.res, serverNow: t });
    limit(actionLimit(u.id));
    const [log, events, docs, games] = await Promise.all([
      storage.events({ userId: u.id, kinds: [...SESSION_KINDS], from: from ?? undefined, limit: 20_000 }),
      // One starting earlier than the longest event before the period cannot be in it.
      storage.listPlayEvents(from === null ? {} : { startsFrom: from - EVENT_MAX_MS }),
      storage.listLocations(),
      storage.listGames({ userId: u.id, from: from ?? undefined }),
    ]);
    const byId = new Map(docs.map((d) => [d.id, d]));
    const stats = computeUserStats(
      u.id,
      log,
      events,
      { location: (id) => byId.get(id)?.name, table: (l, tid) => byId.get(l)?.tables.find((x) => x.id === tid)?.name },
      t,
      from === null ? {} : { from },
      games,
    );
    // The link to each table's page: not once its QR code was replaced (that is to stop the old links).
    for (const x of stats.tables.top) {
      const d = byId.get(x.locationId);
      const table = d && !d.deletedAt && canSee(u, d) ? d.tables.find((y) => y.id === x.tableId && y.active) : undefined;
      if (table && (table.qrAt ?? 0) <= x.lastAt) x.qrToken = table.qrToken;
    }
    const res: UserStatsRes = { stats, from, serverNow: t };
    if (statsCache.size > 5000) statsCache.clear();
    statsCache.set(key, { at: t, res });
    return c.json(res);
  });

  // ---------------------------------------------------------------- terms, privacy, own data

  /** The terms of use and the privacy notice (and the age), for those who signed up before them or with Google. */
  app.post('/api/terms/accept', async (c) => {
    const u = await needUser(c);
    const b = await body<{ version?: unknown; ageOk?: unknown }>(c);
    if (b.version !== TERMS_VERSION || b.ageOk !== true) fail('err_terms');
    const next = await storage.updateUser(u.id, (x) => ({ ...x, termsVersion: TERMS_VERSION, termsAcceptedAt: now() }));
    await log({ kind: 'terms_accept', userId: u.id, by: u.id, data: { version: TERMS_VERSION, ageOk: true, ip: ip(c) } });
    return c.json(await me(c, next));
  });

  /** Everything kept about the user, as a JSON file (GDPR art. 15 and 20). */
  app.get('/api/me/export', async (c) => {
    const u = await needUser(c);
    limit(mailLimit(`export:${u.id}`));
    const [log, events, docs, feedback, games] = await Promise.all([
      storage.events({ userId: u.id, limit: 100_000 }),
      storage.listPlayEvents(),
      storage.listLocations(),
      storage.listFeedback({ userId: u.id, limit: 100_000 }),
      storage.listGames({ userId: u.id }),
    ]);
    const mine = events.filter((ev) => ev.participants.some((p) => p.userId === u.id) || ev.interested?.some((x) => x.userId === u.id) || ev.tournaments?.some((t) => t.participants.some((p) => p.playerIds.includes(u.id))));
    const t = now();
    const data = {
      exportedAt: new Date(t).toISOString(),
      account: {
        id: u.id,
        name: u.name,
        email: u.email,
        verified: u.verified,
        createdAt: new Date(u.createdAt).toISOString(),
        role: roleOf(u),
        language: u.lang ?? null,
        theme: u.theme ?? null,
        googleLinked: !!u.googleSub,
        profilePicture: u.avatarId ? `${cfg.publicUrl}/api/img/${u.avatarId}` : null,
        rulesVersion: u.rulesVersion,
        rulesAcceptedAt: u.rulesAcceptedAt ? new Date(u.rulesAcceptedAt).toISOString() : null,
        termsVersion: u.termsVersion ?? 0,
        termsAcceptedAt: u.termsAcceptedAt ? new Date(u.termsAcceptedAt).toISOString() : null,
        banned: u.status === 'banned',
        signupSource: u.source ? { ...u.source, at: new Date(u.source.at).toISOString() } : null,
      },
      current: docs.flatMap((d) => [
        ...d.bookings.filter((b) => b.userId === u.id).map((b) => ({ kind: 'booking', location: d.name, ...b, confirmToken: undefined, confirmCode: undefined })),
        ...d.queue.filter((q) => q.userId === u.id).map((q) => ({ kind: 'queue', location: d.name, ...q })),
        ...d.intents.filter((i) => i.userId === u.id).map((i) => ({ kind: 'plan', location: d.name, ...i })),
        ...(d.visitors?.[u.id] ? [{ kind: 'visit', location: d.name, lastSeen: new Date(d.visitors[u.id]).toISOString() }] : []),
        ...(d.bans ?? []).filter((b) => b.userId === u.id).map((b) => ({ kind: 'location_ban', location: d.name, note: b.note, at: new Date(b.at).toISOString() })),
      ]),
      events: mine.map((ev) => ({
        id: ev.id,
        name: ev.name,
        location: docs.find((d) => d.id === ev.locationId)?.name,
        startsAt: new Date(ev.startsAt).toISOString(),
        status: ev.status,
        participation: ev.participants.find((p) => p.userId === u.id) ?? null,
        interestedAt: ev.interested?.find((x) => x.userId === u.id) ? new Date(ev.interested.find((x) => x.userId === u.id)!.at).toISOString() : null,
        resultsEntered: (ev.matchReports ?? []).filter((r) => r.userId === u.id),
        breaks: (ev.breaks ?? []).filter((b) => b.userId === u.id).map((b) => ({ at: new Date(b.at).toISOString(), until: new Date(b.endedAt ?? b.until).toISOString() })),
      })),
      stats: computeUserStats(
        u.id,
        log,
        events,
        { location: (id) => docs.find((d) => d.id === id)?.name, table: (l, tid) => docs.find((d) => d.id === l)?.tables.find((x) => x.id === tid)?.name },
        t,
        {},
        games,
      ),
      games: games.map((g) => ({
        at: new Date(g.at).toISOString(),
        location: docs.find((d) => d.id === g.locationId)?.name,
        format: g.format,
        sides: g.sides.map((s) => s.map((p) => (p.local ? `${p.name || '?'} (local)` : p.name))),
        score: g.score,
        status: g.status,
      })),
      feedback: feedback.map((f) => ({
        kind: f.kind,
        text: f.text,
        pictures: f.imageIds.map((id) => `${cfg.publicUrl}/api/img/${id}`),
        page: f.page ?? null,
        device: f.device ?? null,
        sentAt: new Date(f.createdAt).toISOString(),
        handled: !!f.doneAt,
      })),
      log: log.map((e) => ({ ...e, at: new Date(e.at).toISOString() })),
    };
    c.header('Content-Disposition', `attachment; filename="macsok-play-${new Date(t).toISOString().slice(0, 10)}.json"`);
    return c.json(data);
  });

  /**
   * The user deletes their account (GDPR art. 17): with their password (or, without one, their
   * email address). Not while a booking or a ball of theirs is open, nor when banned (the club
   * may need it for the damage; they write to the club). Their name goes from everywhere; the
   * log keeps the bare id until the retention period ends.
   */
  app.delete('/api/me', async (c) => {
    const u = await needUser(c);
    limit(authLimit(`delete:${u.id}`));
    const b = await body<{ password?: unknown; email?: unknown }>(c);
    const ok = u.passwordHash
      ? typeof b.password === 'string' && (await checkPassword(b.password, u.passwordHash))
      : typeof b.email === 'string' && b.email.trim().toLowerCase() === u.email.toLowerCase();
    if (!ok) fail('err_delete_confirm', 403);
    if (u.status === 'banned') fail('err_banned', 403);
    const t = now();
    const docs = await liveLocations();
    if (docs.some((d) => d.bookings.some((x) => x.userId === u.id && blocksDeletion(x, t)))) fail('err_delete_active');
    for (const d of docs) if (anonymizeLocation(structuredClone(d), u.id)) await update(d.id, (x) => void anonymizeLocation(x, u.id));
    for (const ev of await storage.listPlayEvents())
      if (anonymizeEvent(structuredClone(ev), u.id, u.name)) await storage.updatePlayEvent(ev.id, (x) => void anonymizeEvent(x, u.id, u.name));
    for (const g of await storage.listGames({ userId: u.id })) await storage.updateGame(g.id, (x) => G.anonymizeGame(x, u.id, DELETED_NAME));
    if (u.avatarId) await storage.deleteImage(u.avatarId);
    for (const f of await storage.listFeedback({ userId: u.id, limit: 100_000 })) await dropFeedback(f);
    await log({ kind: 'account_delete', userId: u.id, by: u.id });
    await storage.deleteUser(u.id);
    statsCache.forEach((_, k) => k.startsWith(`${u.id}:`) && statsCache.delete(k));
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.json(await me(c, null));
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

  // Who is coming is for registered players only: visitors see neither the names nor the count.
  app.get('/api/locations', async (c) => {
    const t = now();
    const u = await currentUser(c);
    const docs = await liveLocations();
    return c.json(
      docs
        .filter((d) => canSee(u, d))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((d) => L.locationSummary(d, t, !!u))
        .map((s) => (u ? s : { ...s, intents: 0 })),
    );
  });

  /** The location behind what is in an address: its name (or a former one), or its id. */
  app.get('/api/where/:key', async (c) => {
    const u = await currentUser(c);
    const doc = findLocation(await storage.listLocations(), c.req.param('key'));
    if (!doc || !canSee(u, doc)) return fail('err_not_found', 404);
    return c.json({ id: doc.id, slug: doc.slug ?? doc.id });
  });

  app.get('/api/locations/:id', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    const u = await currentUser(c);
    if (!canSee(u, doc)) fail('err_not_found', 404);
    const view = L.locationView(doc, now(), u?.id ?? null);
    if (!u) view.intents = [];
    return c.json({ location: view, serverNow: now() });
  });

  app.post('/api/locations/:id/intents', async (c) => {
    const u = await needUser(c);
    limit(actionLimit(u.id));
    const b = await body<{ at?: number; minutes?: number }>(c);
    if (!INTENT_MINUTES.includes(b.minutes as IntentMinutes)) fail('err_bad_request');
    const id = c.req.param('id');
    if (!canSee(u, await loadDoc(id))) fail('err_not_found', 404);
    const t = now();
    const { doc, result } = await update(id, (d) => L.addIntent(d, u, Number(b.at), b.minutes as IntentMinutes, t, randomUUID()));
    // One plan at a time: drop the user's plans elsewhere.
    for (const other of await liveLocations())
      if (other.id !== id && other.intents.some((i) => i.userId === u.id))
        await update(other.id, (d) => void (d.intents = d.intents.filter((i) => i.userId !== u.id)));
    await log({ kind: 'intent', locationId: id, userId: u.id, by: u.id, data: { at: result.at, minutes: result.minutes } });
    return c.json({ location: L.locationView(doc, now(), u.id), serverNow: now() });
  });

  // PLAN.md 16.1: others say they would join a plan; nothing is held by it.
  app.post('/api/locations/:id/intents/:intentId/join', async (c) => {
    const u = await needUser(c);
    limit(actionLimit(u.id));
    const id = c.req.param('id');
    if (!canSee(u, await loadDoc(id))) fail('err_not_found', 404);
    const { doc } = await update(id, (d) => G.joinIntent(d, u, c.req.param('intentId'), now()));
    await log({ kind: 'intent_join', locationId: id, userId: u.id, by: u.id });
    return c.json({ location: L.locationView(doc, now(), u.id), serverNow: now() });
  });

  app.delete('/api/locations/:id/intents/:intentId/join', async (c) => {
    const u = await needUser(c);
    const { doc, result } = await update(c.req.param('id'), (d) => G.leaveIntent(d, u.id, c.req.param('intentId')));
    if (result) await log({ kind: 'intent_leave', locationId: doc.id, userId: u.id, by: u.id });
    return c.json({ location: L.locationView(doc, now(), u.id), serverNow: now() });
  });

  app.delete('/api/locations/:id/intents/:intentId', async (c) => {
    const u = await needUser(c);
    const { doc } = await update(c.req.param('id'), (d) => L.removeIntent(d, u.id, c.req.param('intentId')));
    return c.json({ location: L.locationView(doc, now(), u.id), serverNow: now() });
  });

  // ---------------------------------------------------------------- pictures

  /** The JPEG in an upload's body ({ data: base64 }), checked and without its metadata. */
  function uploadedImage(b: { data?: unknown }): Uint8Array {
    if (typeof b.data !== 'string') return fail('err_bad_image');
    const raw = Buffer.from(b.data.replace(/^data:image\/jpeg;base64,/, ''), 'base64');
    if (!raw.length || raw.length > MAX_IMAGE_BYTES) return fail('err_bad_image');
    return cleanJpeg(new Uint8Array(raw)).data;
  }

  /** Profile pictures are for logged-in users; photos follow their location (L.photosShown). */
  async function mayView(u: User | null, img: StoredImage): Promise<boolean> {
    if (img.kind === 'avatar') return !!u && u.status !== 'banned';
    // Feedback pictures: the admins, and who sent them.
    if (img.kind === 'feedback') return !!u && u.status !== 'banned' && (isAdmin(u) || img.ownerId === u.id);
    const doc = await storage.getLocation(img.ownerId);
    if (!doc || doc.deletedAt || !canSee(u, doc)) return false;
    const held = doc.photos?.includes(img.id) || doc.tables.some((t) => t.photos?.includes(img.id));
    return !!held && L.photosShown(doc, !!u);
  }

  app.get('/api/img/:id', async (c) => {
    const img = await storage.getImage(c.req.param('id'));
    const u = await currentUser(c);
    if (!img || !(await mayView(u, img))) return fail('err_not_found', 404);
    // A picture never changes (a new one gets a new id); "private": it may depend on the login.
    c.header('Cache-Control', 'private, max-age=86400');
    c.header('Content-Type', 'image/jpeg');
    c.header('Content-Disposition', 'inline');
    // Opened on its own, an uploaded file runs nothing, whatever it hides (an <img> is not affected).
    c.header('Content-Security-Policy', "default-src 'none'; sandbox");
    return c.body(new Uint8Array(img.data));
  });

  app.post('/api/me/avatar', async (c) => {
    const u = await needActive(c);
    limit(uploadLimit(u.id));
    const data = uploadedImage(await body<{ data?: unknown }>(c));
    const id = randomUUID();
    await storage.putImage({ id, kind: 'avatar', ownerId: u.id, data, createdAt: now() });
    const next = await storage.updateUser(u.id, (x) => ({ ...x, avatarId: id }));
    if (u.avatarId) await storage.deleteImage(u.avatarId);
    return c.json(await me(c, next));
  });

  app.delete('/api/me/avatar', async (c) => {
    const u = await needUser(c);
    const next = await storage.updateUser(u.id, (x) => {
      const y = { ...x };
      delete y.avatarId;
      return y;
    });
    if (u.avatarId) await storage.deleteImage(u.avatarId);
    return c.json(await me(c, next));
  });

  // Photos of a location and its tables: added and removed by its bar and the admins.
  // ------------------------------------------------------------------ feedback

  /** Removes feedback with its pictures. */
  async function dropFeedback(f: Feedback) {
    for (const id of f.imageIds) await storage.deleteImage(id);
    await storage.deleteFeedback(f.id);
  }

  /**
   * A logged-in user sends feedback: { kind, text, images?: base64 JPEG[], page?, device? }.
   * Only the admins see it. Banned users may write too (to object, say).
   */
  app.post('/api/feedback', async (c) => {
    const u = await needUser(c);
    limit(uploadLimit(`feedback:${u.id}`));
    const b = await body<{ kind?: unknown; text?: unknown; images?: unknown; page?: unknown; device?: unknown }>(c);
    const kind = FEEDBACK_KINDS.includes(b.kind as FeedbackKind) ? (b.kind as FeedbackKind) : 'other';
    const text = typeof b.text === 'string' ? b.text.trim() : '';
    if (text.length < 3 || text.length > MAX_FEEDBACK_TEXT) fail('err_feedback_text');
    const images = b.images === undefined ? [] : b.images;
    if (!Array.isArray(images) || images.length > MAX_FEEDBACK_IMAGES) fail('err_bad_image');
    const t = now();
    const recent = await storage.listFeedback({ userId: u.id, limit: FEEDBACK_PER_DAY });
    if (recent.filter((f) => f.createdAt > t - DAY).length >= FEEDBACK_PER_DAY) fail('err_too_many_feedback', 429);
    const datas = (images as unknown[]).map((data) => uploadedImage({ data })); // all checked before any is kept
    const short = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined);
    const f: Feedback = { id: randomUUID(), userId: u.id, kind, text, imageIds: [], page: short(b.page, 200), device: short(b.device, 300), createdAt: t };
    for (const data of datas) {
      const id = randomUUID();
      await storage.putImage({ id, kind: 'feedback', ownerId: u.id, data, createdAt: t });
      f.imageIds.push(id);
    }
    await storage.createFeedback(f);
    // The admins (ADMIN_EMAILS) get it by email; a reply goes to the sender.
    const m = feedbackMailText({ ...f, images: f.imageIds.length }, u, `${cfg.publicUrl}/#/admin/feedback`);
    for (const to of admins) {
      try {
        await mailer({ to, replyTo: u.email, ...m });
      } catch (e) {
        console.error('play: mail failed', e);
      }
    }
    return c.json({ ok: true });
  });

  app.get('/api/admin/feedback', async (c) => {
    await needAdmin(c);
    const list = await storage.listFeedback({ limit: 300 });
    const users = new Map<Id, User | null>();
    for (const f of list) if (!users.has(f.userId)) users.set(f.userId, await storage.getUser(f.userId));
    const out: AdminFeedbackView[] = list.map((f) => {
      const x = users.get(f.userId);
      return {
        id: f.id,
        kind: f.kind,
        text: f.text,
        imageIds: f.imageIds,
        page: f.page,
        device: f.device,
        createdAt: f.createdAt,
        doneAt: f.doneAt,
        user: x ? { id: x.id, name: x.name, email: x.email, avatarId: x.avatarId } : null,
      };
    });
    return c.json(out);
  });

  /** { done: boolean }: an admin dealt with it (or opens it again). */
  app.patch('/api/admin/feedback/:id', async (c) => {
    await needAdmin(c);
    const b = await body<{ done?: unknown }>(c);
    if (typeof b.done !== 'boolean') fail('err_bad_request');
    const t = now();
    const next = await storage.updateFeedback(c.req.param('id'), (f) => {
      const y = { ...f };
      if (b.done) y.doneAt = t;
      else delete y.doneAt;
      return y;
    });
    if (!next) fail('err_not_found', 404);
    return c.json({ ok: true });
  });

  app.delete('/api/admin/feedback/:id', async (c) => {
    await needAdmin(c);
    const f = (await storage.listFeedback({ limit: 100_000 })).find((x) => x.id === c.req.param('id'));
    if (!f) fail('err_not_found', 404);
    await dropFeedback(f!);
    return c.json({ ok: true });
  });

  async function photosRes(doc: LocationDoc, u: Id) {
    return { location: L.locationView(doc, now(), u, true), serverNow: now() };
  }

  app.get('/api/locations/:id/photos', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    const staff = await needStaff(c, doc);
    return c.json(await photosRes(doc, staff.by));
  });

  app.post('/api/locations/:id/photos', async (c) => {
    const doc0 = await loadDoc(c.req.param('id'));
    const staff = await needStaff(c, doc0);
    limit(uploadLimit(staff.by));
    const b = await body<{ data?: unknown; tableId?: string }>(c);
    const tableId = isStr(b.tableId, 1, 64) ? b.tableId : undefined;
    const data = uploadedImage(b);
    const id = randomUUID();
    await storage.putImage({ id, kind: tableId ? 'table' : 'location', ownerId: doc0.id, data, createdAt: now() });
    try {
      const { doc } = await update(doc0.id, (d) => {
        const list = tableId ? (L.tableOf(d, tableId).photos ??= []) : (d.photos ??= []);
        if (list.length >= (tableId ? MAX_TABLE_PHOTOS : MAX_LOCATION_PHOTOS)) fail('err_too_many_photos');
        list.push(id);
      });
      await log({ kind: 'photo', locationId: doc.id, tableId, by: staff.by, data: { action: 'add', imageId: id } });
      return c.json(await photosRes(doc, staff.by));
    } catch (e) {
      await storage.deleteImage(id);
      throw e;
    }
  });

  // { photosPublic } or { cover: <image id> } (moves it first in its list).
  app.patch('/api/locations/:id/photos', async (c) => {
    const doc0 = await loadDoc(c.req.param('id'));
    const staff = await needStaff(c, doc0);
    const b = await body<{ photosPublic?: unknown; cover?: unknown }>(c);
    if (b.photosPublic !== undefined && typeof b.photosPublic !== 'boolean') fail('err_bad_request');
    const cover = isStr(b.cover, 1, 64) ? b.cover : undefined;
    const { doc } = await update(doc0.id, (d) => {
      if (typeof b.photosPublic === 'boolean') d.photosPublic = b.photosPublic;
      if (cover) {
        const list = [d.photos ?? [], ...d.tables.map((t) => t.photos ?? [])].find((l) => l.includes(cover));
        if (!list) fail('err_not_found', 404);
        list!.splice(list!.indexOf(cover), 1);
        list!.unshift(cover);
      }
    });
    if (typeof b.photosPublic === 'boolean')
      await log({ kind: 'photo', locationId: doc.id, by: staff.by, data: { action: b.photosPublic ? 'public' : 'members' } });
    return c.json(await photosRes(doc, staff.by));
  });

  app.delete('/api/locations/:id/photos/:img', async (c) => {
    const doc0 = await loadDoc(c.req.param('id'));
    const staff = await needStaff(c, doc0);
    const id = c.req.param('img');
    const { doc, result: tableId } = await update(doc0.id, (d) => {
      if (d.photos?.includes(id)) {
        d.photos = d.photos.filter((x) => x !== id);
        return undefined;
      }
      const t = d.tables.find((x) => x.photos?.includes(id));
      if (!t) return fail('err_not_found', 404);
      t.photos = t.photos!.filter((x) => x !== id);
      return t.id;
    });
    await storage.deleteImage(id);
    await log({ kind: 'photo', locationId: doc.id, tableId, by: staff.by, data: { action: 'remove', imageId: id } });
    return c.json(await photosRes(doc, staff.by));
  });

  // ---------------------------------------------------------------- the table page

  app.get('/api/t/:qr', async (c) => {
    const u = await currentUser(c);
    const { doc, tableId } = await tableByQr(c.req.param('qr'), u);
    if (u) await noteVisit(doc.id, u.id);
    return c.json(tableRes(doc, tableId, u?.id ?? null));
  });

  app.post('/api/t/:qr/book', async (c) => {
    const b = await body<{ minutes?: number; conditionOk?: boolean; note?: string; game?: unknown }>(c);
    if (!BOOKING_MINUTES.includes(b.minutes as BookingMinutes) || typeof b.conditionOk !== 'boolean') fail('err_bad_request');
    if (b.game !== undefined && b.game !== null && !GAME_FORMATS.includes(b.game as GameFormat)) fail('err_bad_request');
    const note = isStr(b.note, 1, 1000) ? b.note.trim() : undefined;
    const req: L.BookRequest = {
      minutes: b.minutes as BookingMinutes,
      conditionOk: b.conditionOk!,
      conditionNote: note,
      token: newKey(16),
      newCode: () => String(randomInt(10_000)).padStart(4, '0'),
      ...(b.game ? { game: b.game as GameFormat } : {}),
    };
    const r = await playerAction(c, (d, tableId, user, act, t) => L.book(d, tableId, user, act, req, t, randomUUID()));
    const base = { locationId: r.doc.id, tableId: r.tableId, userId: r.user.id, by: r.user.id, bookingId: r.result.id };
    await log({ ...base, kind: 'request', data: { minutes: b.minutes, conditionOk: b.conditionOk, ...(b.game ? { game: b.game } : {}) } });
    if (!b.conditionOk || note) await log({ ...base, kind: 'report', data: { note: note ?? '', atBooking: true } });
    return c.json(tableRes(r.doc, r.tableId, r.user.id));
  });

  // The player withdraws a request the bar has not approved yet.
  app.delete('/api/t/:qr/book', async (c) => {
    const r = await playerAction(c, (d, tableId, user, _a, t) => L.cancelOwn(d, tableId, user.id, t));
    await log({ kind: 'request_cancel', locationId: r.doc.id, tableId: r.tableId, userId: r.user.id, by: r.user.id, bookingId: r.result.id });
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

  // ---------------------------------------------------------------- the game at a booking (PLAN.md 16.)

  /** The booking holding the table (asked for or running). */
  const heldOn = (d: LocationDoc, tableId: Id, t: number) => L.holdingBooking(d, tableId, t);

  function gameRow(g: Game, viewerId: Id, names?: { location?: string; table?: string }): GameRowView {
    const side = (ps: Game['sides'][0]) => ps.map((p) => ({ key: p.key, name: p.name, local: !!p.local, me: !!viewerId && p.userId === viewerId }));
    return {
      id: g.id,
      at: g.at,
      format: g.format,
      sides: [side(g.sides[0]), side(g.sides[1])],
      score: g.score,
      status: g.status,
      winLoss: g.winLoss,
      canConfirm: g.status === 'pending' && G.confirmers(g).includes(viewerId),
      canDelete: g.status === 'pending' && g.reportedBy === viewerId,
      ...(names?.location ? { locationName: names.location } : {}),
      ...(names?.table ? { tableName: names.table } : {}),
    };
  }

  async function gameRes(b: Booking, viewer: User): Promise<GameRes> {
    const g = b.game!;
    const joinedPlan = new Set((b.joiners ?? []).map((j) => j.userId));
    const games = await storage.listGames({ bookingId: b.id, limit: 200 });
    const cup = b.cupId ? await storage.getPlayEvent(b.cupId) : null;
    const old = !cup && b.userId === viewer.id && L.isRunning(b, now()) ? await resumable(b) : null;
    return {
      ...(cup ? { cup: { eventId: cup.id, tournaments: (cup.tournaments ?? []).map(E.tournamentSummary) } } : {}),
      ...(old ? { resumable: { eventId: old.id, names: (old.tournaments ?? []).filter((x) => x.status === 'running').map((x) => x.name) } } : {}),
      format: g.format,
      isBooker: b.userId === viewer.id,
      booker: b.userName,
      joined: g.players.some((p) => p.userId === viewer.id),
      players: g.players.map((p) => ({ key: p.key, name: p.name, local: !!p.local, joinedPlan: !!p.userId && joinedPlan.has(p.userId), me: p.userId === viewer.id })),
      games: games.map((x) => gameRow(x, viewer.id)),
      target: G.DEFAULT_TARGET,
      maxPlayers: G.MAX_GAME_PLAYERS,
      serverNow: now(),
    };
  }

  /** The booker's unfinished tournaments from an earlier booking here, the latest. */
  async function resumable(b: Booking): Promise<PlayEvent | null> {
    const doc = (await liveLocations()).find((d) => d.bookings.some((x) => x.id === b.id));
    if (!doc) return null;
    const t = now();
    const list = await storage.listPlayEvents({ locationId: doc.id, startsFrom: t - 7 * DAY, newestFirst: true });
    return list.find((ev) => C.canResume(ev, b, doc, t)) ?? null;
  }

  /** A change to the game at the table's booking; `booker`: only its booker may. */
  async function gameAction<R>(c: Context, booker: boolean, fn: (d: LocationDoc, b: Booking | undefined, u: User, t: number) => R) {
    const u = await needActive(c);
    limit(actionLimit(u.id));
    const { doc, tableId } = await tableByQr(c.req.param('qr') ?? '', u);
    const t = now();
    const r = await update(doc.id, (d) => {
      const b = heldOn(d, tableId, t);
      if (booker && (!b || b.userId !== u.id)) fail('err_not_yours');
      return { b, out: fn(d, b, u, t) };
    });
    const b = r.result.b;
    // Its tournaments choose from the game's players.
    if (b?.cupId) {
      const cup = await storage.getPlayEvent(b.cupId);
      if (cup && cup.booking?.id === b.id && C.syncCup(structuredClone(cup), b, t)) await changeEvent(cup.id, (ev) => void C.syncCup(ev, b, t));
    }
    return { u, tableId, doc: r.doc, b, out: r.result.out };
  }

  app.get('/api/t/:qr/game', async (c) => {
    const u = await needActive(c);
    const { doc, tableId } = await tableByQr(c.req.param('qr'), u);
    const b = heldOn(doc, tableId, now());
    if (!b?.game) fail('err_no_game', 404);
    return c.json(await gameRes(b!, u));
  });

  // The booker turns the game on or off, or changes its format (while asked for or running).
  app.patch('/api/t/:qr/game', async (c) => {
    const b0 = await body<{ format?: unknown }>(c);
    const format = b0.format === null ? null : (b0.format as GameFormat);
    if (format !== null && !GAME_FORMATS.includes(format)) fail('err_bad_request');
    const r = await gameAction(c, true, (_d, b, _u, t) => G.setGame(b!, format, t));
    return c.json(tableRes(r.doc, r.tableId, r.u.id));
  });

  // A registered player who is at the table: "I'm in" (they opened its QR code).
  app.post('/api/t/:qr/game/join', async (c) => {
    const r = await gameAction(c, false, (d, b, u, t) => G.joinGame(d, b, u, t));
    await log({ kind: 'game_join', locationId: r.doc.id, tableId: r.tableId, userId: r.u.id, by: r.u.id, bookingId: r.b?.id });
    return c.json(await gameRes(r.b!, r.u));
  });

  /**
   * The booker starts tournaments at the booking (PLAN.md 19.): makes the event that holds them
   * (once), or takes over the unfinished ones of their earlier booking.
   */
  app.post('/api/t/:qr/game/cup', async (c) => {
    const resume = (await body<{ resume?: unknown }>(c)).resume === true;
    const r = await gameAction(c, true, (d, b, _u, t) => {
      if (!b?.game || !L.isRunning(b, t)) fail('err_no_game');
      return d.id;
    });
    const b = r.b!;
    let id = b.cupId;
    if (!id) {
      const t = now();
      if (resume) {
        const old = (await resumable(b)) ?? fail('err_cup_resume');
        id = old.id;
        await changeEvent(id, (ev) => C.resumeCup(ev, b, r.doc, t));
      } else {
        const ev = C.createCup(r.doc, b, t, randomUUID());
        id = ev.id;
        await storage.createPlayEvent(ev);
      }
      const eventId = id;
      // Pressed twice: the first one stays.
      const linked = await update(r.doc.id, (d) => {
        const x = d.bookings.find((y) => y.id === b.id);
        return x ? (x.cupId ??= eventId) : eventId;
      });
      id = linked.result;
    }
    return c.json({ eventId: id });
  });

  app.delete('/api/t/:qr/game/join', async (c) => {
    const r = await gameAction(c, false, (_d, b, u, t) => G.leaveGame(b, u.id, t));
    return c.json(await gameRes(r.b!, r.u));
  });

  app.post('/api/t/:qr/game/locals', async (c) => {
    const name = (await body<{ name?: unknown }>(c)).name;
    const r = await gameAction(c, true, (_d, b, _u, t) => G.addLocal(b, name, t, randomUUID()));
    return c.json(await gameRes(r.b!, r.u));
  });

  app.delete('/api/t/:qr/game/players/:key', async (c) => {
    const r = await gameAction(c, true, (_d, b, _u, t) => G.removePlayer(b, c.req.param('key'), t));
    return c.json(await gameRes(r.b!, r.u));
  });

  // A result: by the booker or a registered player of the game; the other side's registered player confirms.
  app.post('/api/t/:qr/game/results', async (c) => {
    const input = G.parseResult(await body<{ sides?: unknown; score?: unknown }>(c));
    const r = await gameAction(c, false, (d, b, u, t) => G.recordResult(d, b, u.id, input, t, randomUUID()));
    await storage.createGame(r.out);
    await log({
      kind: 'game_result',
      locationId: r.doc.id,
      tableId: r.tableId,
      by: r.u.id,
      bookingId: r.b?.id,
      data: { gameId: r.out.id, score: r.out.score, status: r.out.status },
    });
    return c.json(await gameRes(r.b!, r.u));
  });

  // The other side agrees, or not (then it does not count).
  app.post('/api/games/:id/confirm', async (c) => {
    const u = await needActive(c);
    const ok = (await body<{ ok?: unknown }>(c)).ok;
    if (typeof ok !== 'boolean') fail('err_bad_request');
    const r = (await storage.updateGame(c.req.param('id'), (g) => G.confirmGame(g, u.id, ok as boolean, now()))) ?? fail('err_not_found', 404);
    await log({ kind: 'game_confirm', locationId: r.game.locationId, tableId: r.game.tableId, by: u.id, bookingId: r.game.bookingId, data: { gameId: r.game.id, ok } });
    for (const id of r.game.userIds) statsCache.forEach((_, k) => k.startsWith(`${id}:`) && statsCache.delete(k));
    return c.json(gameRow(r.game, u.id));
  });

  // Whoever entered a result takes it back while it waits.
  app.delete('/api/games/:id', async (c) => {
    const u = await needActive(c);
    const g = (await storage.getGame(c.req.param('id'))) ?? fail('err_not_found', 404);
    if (g.reportedBy !== u.id || g.status !== 'pending') fail('err_game_state');
    await storage.updateGame(g.id, (x) => {
      if (x.status !== 'pending') fail('err_game_state');
      x.status = 'disputed';
      x.decidedBy = u.id;
      x.decidedAt = now();
    });
    return c.json({ ok: true });
  });

  /** The viewer's games: the ones waiting for their confirmation, and the latest. */
  app.get('/api/me/games', async (c) => {
    const u = await needUser(c);
    const [list, docs] = await Promise.all([storage.listGames({ userId: u.id, limit: 100 }), storage.listLocations()]);
    const names = (g: Game) => {
      const d = docs.find((x) => x.id === g.locationId);
      return { location: d?.name, table: d?.tables.find((x) => x.id === g.tableId)?.name };
    };
    const res: MyGamesRes = {
      toConfirm: list.filter((g) => g.status === 'pending' && G.confirmers(g).includes(u.id)).map((g) => gameRow(g, u.id, names(g))),
      recent: list.slice(0, 20).map((g) => gameRow(g, u.id, names(g))),
      serverNow: now(),
    };
    return c.json(res);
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
    const u = await needActive(c);
    limit(actionLimit(u.id));
    const b = await body<{ note?: string }>(c);
    if (!isStr(b.note, 1, 1000)) fail('err_bad_request');
    const { doc, tableId } = await tableByQr(c.req.param('qr'), u);
    const running = L.runningBooking(doc, tableId, now());
    await log({ kind: 'report', locationId: doc.id, tableId, userId: u.id, by: u.id, bookingId: running?.id, data: { note: b.note!.trim() } });
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------- bar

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
    fn: (doc: LocationDoc, staff: Staff, t: number) => Array<Omit<LogEvent, 'at' | 'locationId' | 'by'>>,
  ) {
    const doc0 = await loadDoc(c.req.param('id') ?? '');
    const staff = await needStaff(c, doc0);
    const t = now();
    const { doc, result } = await update(doc0.id, (d) => fn(d, staff, t));
    for (const e of result) await log({ ...e, at: t, locationId: doc.id, by: staff.by });
    return c.json(await barRes(doc));
  }

  app.post('/api/bar/:id/open', async (c) => {
    const b = await body<{ open?: boolean }>(c);
    if (typeof b.open !== 'boolean') fail('err_bad_request');
    return staffAction(c, (d, _by, t) => {
      if (d.barOpen === b.open) return [];
      return barLog(b.open!, L.setBarOpen(d, b.open!, t));
    });
  });

  app.post('/api/bar/:id/bookings/:bid/ball', async (c) => {
    const b = await body<{ ball?: string }>(c);
    if (b.ball !== 'back' && b.ball !== 'lost') return fail('err_bad_request');
    const ball = b.ball;
    return staffAction(c, (d, _by, t) => {
      const x = L.setBall(d, c.req.param('bid'), ball, t);
      const kind: EventKind = ball === 'back' ? 'ball_back' : 'ball_lost';
      return [{ kind, tableId: x.tableId, userId: x.userId, bookingId: x.id }];
    });
  });

  app.post('/api/bar/:id/bookings/:bid/end', async (c) =>
    staffAction(c, (d, staff, t) => {
      const x = L.staffEnd(d, c.req.param('bid'), staff.role, t);
      return [{ kind: 'end', tableId: x.tableId, userId: x.userId, bookingId: x.id, data: { reason: 'staff' } }];
    }),
  );

  app.post('/api/bar/:id/tables/:tid/lock', async (c) => {
    const b = await body<{ reason?: string; note?: string; minutes?: number }>(c);
    if (!LOCK_REASONS.includes(b.reason as LockReason)) fail('err_bad_request');
    if (b.minutes !== undefined && !LOCK_MINUTES.includes(b.minutes as (typeof LOCK_MINUTES)[number])) fail('err_bad_request');
    const note = isStr(b.note, 1, 300) ? b.note.trim() : undefined;
    return staffAction(c, (d, staff, t) => {
      const tid = c.req.param('tid');
      const ended = L.lockTable(d, tid, b.reason as LockReason, note, staff.by, t, b.minutes);
      const endKind: EventKind = ended && ended.status === 'cancelled' ? 'request_cancel' : 'end';
      return [
        { kind: 'lock', tableId: tid, data: { reason: b.reason, note, minutes: b.minutes } },
        ...(ended ? [{ kind: endKind, tableId: tid, userId: ended.userId, bookingId: ended.id, data: { reason: 'lock' } }] : []),
      ];
    });
  });

  app.post('/api/bar/:id/tables/:tid/unlock', async (c) =>
    staffAction(c, (d, _by, t) => {
      L.unlockTable(d, c.req.param('tid'), t);
      return [{ kind: 'unlock', tableId: c.req.param('tid') }];
    }),
  );

  // ---------------------------------------------------------------- the bar decides on requests

  /** The request behind a scanned QR code, in this location (or a clear error if it is elsewhere). */
  async function requestOfToken(doc: LocationDoc, token: string): Promise<Booking> {
    const b = token ? doc.bookings.find((x) => x.confirmToken === token) : undefined;
    if (b) return b;
    if (token && (await liveLocations()).some((d) => d.bookings.some((x) => x.confirmToken === token)))
      return fail('err_wrong_location', 403);
    return fail('err_bad_confirm');
  }

  type Decision = { approve: true; code?: string } | { approve: false; reason: RejectReason; note?: string };

  /** Approves (the clock starts, the ball is out) or rejects a request, and logs it. */
  async function decide(c: Context, find: (doc: LocationDoc) => Promise<Booking>, decision: Decision) {
    const doc0 = await loadDoc(c.req.param('id') ?? '');
    const staff = await needStaff(c, doc0);
    limit(actionLimit(`bar:${doc0.id}`));
    const b0 = await find(doc0);
    const user = (await storage.getUser(b0.userId)) ?? fail('err_not_found', 404);
    const others = (await liveLocations()).filter((d) => d.id !== doc0.id);
    const t = now();
    const { doc, result } = await update(doc0.id, (d) =>
      decision.approve
        ? L.approve(d, b0.id, user, L.activityOf([d, ...others], user.id, t), t, decision.code)
        : L.reject(d, b0.id, decision.reason, decision.note, staff.role, t),
    );
    await log({
      kind: decision.approve ? 'approve' : 'reject',
      at: t,
      locationId: doc.id,
      tableId: result.tableId,
      userId: result.userId,
      bookingId: result.id,
      by: staff.by,
      data: decision.approve
        ? { minutes: result.minutes, via: decision.code === undefined ? 'qr' : 'code' }
        : { reason: decision.reason, note: decision.note },
    });
    return c.json(await barRes(doc));
  }

  async function decisionOf(c: Context): Promise<Decision> {
    const b = await body<{ approve?: boolean; reason?: string; note?: string; code?: string }>(c);
    if (b.approve === true) return { approve: true, code: typeof b.code === 'string' ? b.code.trim() : undefined };
    if (b.approve !== false || !REJECT_REASONS.includes(b.reason as RejectReason)) return fail('err_bad_request');
    return { approve: false, reason: b.reason as RejectReason, note: isStr(b.note, 1, 300) ? b.note.trim() : undefined };
  }

  // What the bar sees after scanning: who asks for which table, and whether anything is wrong.
  app.get('/api/bar/:id/confirm/:token', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    await needStaff(c, doc);
    limit(actionLimit(`bar:${doc.id}`));
    const t = now();
    const b = await requestOfToken(doc, c.req.param('token'));
    if (!L.isPending(b, t)) fail('err_request_expired');
    const user = await storage.getUser(b.userId);
    const view: ConfirmView = {
      bookingId: b.id,
      tableId: b.tableId,
      tableName: L.tableOf(doc, b.tableId).name,
      player: b.userName,
      minutes: b.minutes ?? 30,
      requestedAt: b.requestedAt ?? b.startsAt,
      expiresAt: b.endsAt,
      conditionOk: b.conditionOk,
      conditionNote: b.conditionNote,
      overdueBalls: L.activityOf(await liveLocations(), b.userId, t).overdueBalls,
      banned: user?.status === 'banned',
      ...(user?.avatarId ? { avatarId: user.avatarId } : {}),
    };
    return c.json(view);
  });

  app.post('/api/bar/:id/confirm/:token', async (c) => {
    const decision = await decisionOf(c);
    if (decision.approve) delete decision.code; // the QR code itself proves the player is here
    return decide(c, (d) => requestOfToken(d, c.req.param('token')), decision);
  });

  // Without a camera: from the bar's list, approving needs the four digits on the player's screen.
  app.post('/api/bar/:id/bookings/:bid/approve', async (c) => {
    const b = await body<{ code?: string }>(c);
    if (!isStr(b.code, 4, 4)) fail('err_bad_confirm');
    return decide(c, async (d) => L.bookingOf(d, c.req.param('bid')), { approve: true, code: b.code!.trim() });
  });

  app.post('/api/bar/:id/bookings/:bid/reject', async (c) => {
    const b = await body<{ reason?: string; note?: string }>(c);
    if (!REJECT_REASONS.includes(b.reason as RejectReason)) fail('err_bad_request');
    const note = isStr(b.note, 1, 300) ? b.note.trim() : undefined;
    return decide(c, async (d) => L.bookingOf(d, c.req.param('bid')), { approve: false, reason: b.reason as RejectReason, note });
  });

  // A player's QR code opened with a phone's own camera: for this location's bar staff it leads
  // to the bar's approval screen, for anyone else it only says that the bar scans it.
  app.get('/api/confirm/:token', async (c) => {
    const token = c.req.param('token');
    for (const doc of await liveLocations()) {
      if (!doc.bookings.some((b) => b.confirmToken === token)) continue;
      await needStaff(c, doc);
      return c.json({ locationId: doc.id });
    }
    return fail('err_bad_confirm');
  });

  // ---------------------------------------------------------------- admin

  async function adminRes(doc: LocationDoc, viewer: User): Promise<AdminLocationRes> {
    const users = await storage.listUsers(undefined, 10_000);
    const brief = (u: User) => ({ id: u.id, name: u.name, email: u.email });
    const owner = doc.createdBy ? users.find((u) => u.id === doc.createdBy) : undefined;
    const o = doc.official;
    return {
      location: L.locationView(doc, now(), null, true),
      barUsers: users.filter((u) => roleOf(u) === 'bar' && u.barOf?.includes(doc.id)).map(brief),
      managers: users.filter((u) => !isAdmin(u) && u.managerOf?.includes(doc.id)).map(brief),
      official: {
        state: O.officialState(doc),
        ...(o?.note ? { note: o.note } : {}),
        ...(o?.requestedAt ? { requestedAt: o.requestedAt } : {}),
        ...(o?.decidedAt ? { decidedAt: o.decidedAt } : {}),
        ...(o?.reason ? { reason: o.reason } : {}),
        ...(o?.changedAt ? { changedAt: o.changedAt } : {}),
        ...(o?.state === 'rejected' ? { requestAgainAt: (o.decidedAt ?? 0) + O.REQUEST_AGAIN_AFTER } : {}),
      },
      ...(owner ? { owner: brief(owner) } : {}),
      canDelete: isAdmin(viewer) || (doc.createdBy === viewer.id && !O.isOfficial(doc)),
      ...(O.isOfficial(doc) ? {} : { maxTables: OWN_MAX_TABLES }),
      ...(doc.deletedAt ? { deletedAt: doc.deletedAt } : {}),
      serverNow: now(),
    };
  }

  /** A logged-in user opened something at a location: noted, at most every few hours per person. */
  const visitNoted = new Map<string, number>();
  async function noteVisit(locationId: Id, userId: Id) {
    const key = `${locationId}:${userId}`;
    const t = now();
    if (t - (visitNoted.get(key) ?? 0) < VISIT_EVERY) return;
    visitNoted.set(key, t);
    if (visitNoted.size > 50_000) visitNoted.clear();
    await update(locationId, (d) => {
      if (t - (d.visitors?.[userId] ?? 0) < VISIT_EVERY) return;
      d.visitors = { ...d.visitors, [userId]: t };
    }).catch(() => undefined);
  }

  /**
   * Who has been at a location, and when last: opened a table's QR code or an event there (noted
   * since this was added), and before that the log (bookings, plans, the bar's decisions) and the
   * events held there.
   */
  async function visitorsOf(doc: LocationDoc): Promise<Map<Id, number>> {
    const seen = new Map<Id, number>(Object.entries(doc.visitors ?? {}));
    const note = (id: Id | undefined, at: number) => id && at > (seen.get(id) ?? 0) && seen.set(id, at);
    for (const e of await storage.events({ locationId: doc.id, kinds: [...VISIT_KINDS], limit: 100_000 })) note(e.userId, e.at);
    for (const ev of await storage.listPlayEvents({ locationId: doc.id }))
      for (const p of ev.participants) if (!C.isLocalId(p.userId)) note(p.userId, Math.min(ev.startsAt, now()));
    for (const b of doc.bans ?? []) note(b.userId, b.at);
    return seen;
  }

  app.get('/api/admin/locations/:id/users', async (c) => {
    const doc = await loadDoc(c.req.param('id'), true);
    const by = await needLocalAdmin(c, doc);
    const seen = await visitorsOf(doc);
    const users = await storage.listUsers(undefined, 10_000);
    const names = new Map(users.map((u) => [u.id, u.name]));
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
          ...(ban ? { bannedHere: { note: ban.note, at: ban.at, byName: names.get(ban.by) } } : {}),
          bannedEverywhere: u.status === 'banned',
          locked: isAdmin(u) || !!u.managerOf?.includes(doc.id) || u.id === by.id,
        };
      })
      .sort((a, b) => Number(!!b.bannedHere) - Number(!!a.bannedHere) || b.lastSeen - a.lastSeen);
    return c.json(list);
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
    await update(doc0.id, (d) => {
      d.bans = (d.bans ?? []).filter((x) => x.userId !== target.id);
      if (b.banned) {
        d.bans.push({ userId: target.id, note, by: by.id, at: t });
        // Off the queue and the plans here; a running booking ends as usual (the bar sees it).
        d.queue = d.queue.filter((x) => x.userId !== target.id);
        d.intents = d.intents.filter((x) => x.userId !== target.id);
      }
      if (!d.bans.length) delete d.bans;
    });
    await log({ kind: b.banned ? 'loc_ban' : 'loc_unban', locationId: doc0.id, userId: target.id, by: by.id, data: b.banned ? { note } : undefined });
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
    const { doc, result: ended } = await update(doc0.id, (d) => {
      const ended = L.setBarOpen(d, false, t);
      d.queue = [];
      d.intents = [];
      d.deletedAt = t;
      d.deletedBy = admin.id;
      return ended;
    });
    for (const x of ended)
      await log({
        kind: x.status === 'cancelled' ? 'request_cancel' : 'end',
        locationId: doc.id,
        tableId: x.tableId,
        userId: x.userId,
        bookingId: x.id,
        by: admin.id,
        data: { reason: 'close' },
      });
    await log({ kind: 'location_delete', locationId: doc.id, by: admin.id, data: { name: doc.name } });
    return c.json(await adminRes(doc, admin));
  });

  app.post('/api/admin/locations/:id/restore', async (c) => {
    const admin = await needAdmin(c);
    const doc0 = await loadDoc(c.req.param('id'), true);
    if (!doc0.deletedAt) return c.json(await adminRes(doc0, admin));
    const { doc } = await update(doc0.id, (d) => {
      delete d.deletedAt;
      delete d.deletedBy;
    });
    await log({ kind: 'location_restore', locationId: doc.id, by: admin.id, data: { name: doc.name } });
    return c.json(await adminRes(doc, admin));
  });

  // A new location. Its bar may be given right away to a registered user, who gets the bar
  // role for it; an admin needs no role (admins can open every bar), and it may be left empty.
  // Its first tables can be made at once: "#1", "#2"… (renamed later on the location page).
  /**
   * The sport of each of a new location's tables: so many of each sport (`sports`), or a number of
   * one sport (`tables`, `sport`).
   */
  function tableSports(b: { tables?: unknown; sport?: unknown; sports?: unknown }, missing: number, max: number): Array<Sport | undefined> | 'too_many' {
    const rows = b.sports === undefined ? [{ sport: b.sport, count: b.tables ?? missing }] : b.sports;
    if (!Array.isArray(rows) || rows.length > SPORTS.length) return fail('err_bad_request');
    const out: Array<Sport | undefined> = [];
    for (const x of rows as Array<{ sport?: unknown; count?: unknown } | null>) {
      const n = x?.count;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) return fail('err_bad_request');
      const { sport } = parseTableInfo({ sport: x!.sport });
      if (out.length + n > max) return 'too_many';
      for (let i = 0; i < n; i++) out.push(sport);
    }
    return out;
  }
  /** A new location's tables: #1, #2… (each can be changed later). */
  const newTables = (sports: Array<Sport | undefined>) =>
    sports.map((sport, i) => ({ id: randomUUID(), name: `#${i + 1}`, qrToken: newKey(9), active: true, ...(sport ? { sport } : {}) }));

  app.post('/api/admin/locations', async (c) => {
    const admin = await needAdmin(c);
    const b = await body<{ name?: string; address?: string; barEmail?: string; public?: boolean; tables?: number; sport?: unknown; sports?: unknown }>(c);
    if (!isStr(b.name, 2, 100)) fail('err_bad_name');
    const sports = tableSports(b, 0, MAX_NEW_TABLES);
    if (sports === 'too_many') return fail('err_bad_request');
    const barEmail = typeof b.barEmail === 'string' ? b.barEmail.trim() : '';
    const barUser = barEmail ? await storage.getUserByEmail(barEmail) : null;
    if (barEmail && (!barUser || barUser.status === 'banned')) fail('err_bar_user');
    const t = now();
    const doc: LocationDoc = {
      id: randomUUID(),
      name: b.name!.trim(),
      slug: freeSlug(b.name!, await storage.listLocations()),
      address: isStr(b.address, 1, 200) ? b.address.trim() : '',
      createdAt: t,
      settings: { ...DEFAULT_SETTINGS },
      // Hidden until the admin has set it up, unless asked otherwise.
      public: b.public === true,
      barOpen: false,
      barChangedAt: t,
      tables: newTables(sports),
      bookings: [],
      queue: [],
      intents: [],
    };
    await storage.createLocation(doc);
    if (barUser && !isAdmin(barUser)) {
      const u = await storage.updateUser(barUser.id, (x) => ({ ...x, role: 'bar', barOf: [...new Set([...(x.barOf ?? []), doc.id])] }));
      await log({ kind: 'role', userId: barUser.id, by: admin.id, locationId: doc.id, data: { role: 'bar', barOf: u?.barOf } });
    }
    return c.json(await adminRes(doc, admin));
  });

  // PLAN.md 13.: a user makes their own location and is its local admin at once. Not official
  // (hidden, its events by invitation, at most OWN_MAX_TABLES tables) until an admin approves it.
  app.post('/api/locations', async (c) => {
    const u = await needActive(c);
    if (!u.verified) fail('err_not_verified', 403);
    if (isAdmin(u)) fail('err_forbidden', 403);
    const b = await body<{ name?: string; address?: string; tables?: number; sport?: unknown; sports?: unknown }>(c);
    if (!isStr(b.name, 2, 100)) fail('err_bad_name');
    const sports = tableSports(b, 1, OWN_MAX_TABLES);
    if (sports === 'too_many') return fail('err_too_many_tables');
    if (!O.canCreateOwn(await storage.listLocations(), u.id)) fail('err_own_location_limit');
    const t = now();
    const doc: LocationDoc = {
      id: randomUUID(),
      name: b.name!.trim(),
      slug: freeSlug(b.name!, await storage.listLocations()),
      address: isStr(b.address, 1, 200) ? b.address.trim() : '',
      createdAt: t,
      settings: { ...DEFAULT_SETTINGS },
      public: false,
      createdBy: u.id,
      official: { state: 'none' },
      barOpen: false,
      barChangedAt: t,
      tables: newTables(sports),
      bookings: [],
      queue: [],
      intents: [],
    };
    await storage.createLocation(doc);
    const me2 = (await storage.updateUser(u.id, (x) => ({ ...x, managerOf: [...new Set([...(x.managerOf ?? []), doc.id])] }))) ?? u;
    await log({ kind: 'location_create', locationId: doc.id, userId: u.id, by: u.id, data: { name: doc.name } });
    return c.json(await adminRes(doc, me2));
  });

  // A local admin asks for the official approval; the admins get an email.
  app.post('/api/admin/locations/:id/official-request', async (c) => {
    const doc0 = await loadDoc(c.req.param('id'));
    const by = await needLocalAdmin(c, doc0);
    const note = O.officialText((await body<{ note?: unknown }>(c)).note);
    const { doc } = await update(doc0.id, (d) => O.requestOfficial(d, by.id, note, now()));
    await log({ kind: 'location_request', locationId: doc.id, by: by.id, data: note ? { note } : undefined });
    const m = officialRequestMailText({ name: doc.name, address: doc.address, tables: doc.tables.length, note }, by, `${cfg.publicUrl}/#/admin`);
    for (const to of admins) {
      try {
        await mailer({ to, replyTo: by.email, ...m });
      } catch (e) {
        console.error('play: mail failed', e);
      }
    }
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
    const { doc } = await update(doc0.id, (d) => O.decideOfficial(d, decision, admin.id, reason, now(), b.public === true));
    if (decision === 'ack') return c.json(await adminRes(doc, admin));
    const kind = ({ approve: 'location_approve', reject: 'location_reject', revoke: 'location_revoke' } as const)[decision];
    await log({ kind, locationId: doc.id, by: admin.id, data: { name: doc.name, ...(reason ? { reason } : {}), ...(doc.public ? { public: true } : {}) } });
    const owner = doc.createdBy ? await storage.getUser(doc.createdBy) : null;
    if (owner && owner.status !== 'banned') {
      const m = locationMailText(owner.lang, decision, { name: owner.name, location: doc.name, reason, link: `${cfg.publicUrl}/#/admin/l/${doc.slug ?? doc.id}` });
      try {
        await mailer({ to: owner.email, ...m });
      } catch (e) {
        console.error('play: mail failed', e);
      }
    }
    return c.json(await adminRes(doc, admin));
  });

  app.get('/api/admin/locations/:id', async (c) => {
    const doc = await loadDoc(c.req.param('id'), true);
    return c.json(await adminRes(doc, await needLocalAdmin(c, doc)));
  });

  /** A change to a location's setup, by an admin or its local admin. */
  async function adminChange(c: Context, fn: (doc: LocationDoc, by: User) => void) {
    const doc0 = await loadDoc(c.req.param('id') ?? '');
    const by = await needLocalAdmin(c, doc0);
    const { doc } = await update(doc0.id, (d) => fn(d, by));
    return c.json(await adminRes(doc, by));
  }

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
    const u = await storage.updateUser(target.id, (x) => ({
      ...x,
      role: 'bar',
      barOf: [...new Set([...(roleOf(x) === 'bar' ? (x.barOf ?? []) : []), doc.id])],
    }));
    await log({ kind: 'role', userId: target.id, by: by.id, locationId: doc.id, data: { role: 'bar', barOf: u?.barOf } });
    return c.json(await adminRes(doc, by));
  });

  // Taking the bar of the last location makes a plain user again.
  app.delete('/api/admin/locations/:id/bar-users/:uid', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    const by = await needLocalAdmin(c, doc);
    const target = (await storage.getUser(c.req.param('uid'))) ?? fail('err_not_found', 404);
    if (roleOf(target) !== 'bar' || !target.barOf?.includes(doc.id)) return c.json(await adminRes(doc, by));
    barTarget(doc, by, target);
    const barOf = target.barOf.filter((x) => x !== doc.id);
    const role = barOf.length ? 'bar' : 'user';
    await storage.updateUser(target.id, (x) => ({ ...x, role, barOf: barOf.length ? barOf : undefined }));
    await log({ kind: 'role', userId: target.id, by: by.id, locationId: doc.id, data: { role, barOf: barOf.length ? barOf : undefined } });
    return c.json(await adminRes(doc, by));
  });

  // Local admins: only an admin gives and takes them.
  app.post('/api/admin/locations/:id/managers', async (c) => {
    const admin = await needAdmin(c);
    const doc = await loadDoc(c.req.param('id'), true);
    const target = await grantee((await body<{ email?: string }>(c)).email, 'err_manager_user');
    if (!target.managerOf?.includes(doc.id)) {
      await storage.updateUser(target.id, (x) => ({ ...x, managerOf: [...new Set([...(x.managerOf ?? []), doc.id])] }));
      await log({ kind: 'manager', userId: target.id, by: admin.id, locationId: doc.id, data: { action: 'add' } });
    }
    return c.json(await adminRes(doc, admin));
  });

  app.delete('/api/admin/locations/:id/managers/:uid', async (c) => {
    const admin = await needAdmin(c);
    const doc = await loadDoc(c.req.param('id'), true);
    const target = (await storage.getUser(c.req.param('uid'))) ?? fail('err_not_found', 404);
    if (target.managerOf?.includes(doc.id)) {
      const managerOf = target.managerOf.filter((x) => x !== doc.id);
      await storage.updateUser(target.id, (x) => ({ ...x, managerOf: managerOf.length ? managerOf : undefined }));
      await log({ kind: 'manager', userId: target.id, by: admin.id, locationId: doc.id, data: { action: 'remove' } });
    }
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
    const b = await body<{ name?: string; address?: string; public?: boolean; settings?: Partial<Settings>; hours?: unknown }>(c);
    if (b.name !== undefined && !isStr(b.name, 2, 100)) fail('err_bad_name');
    if (b.public !== undefined && typeof b.public !== 'boolean') fail('err_bad_request');
    const settings: Partial<Settings> = {};
    for (const [k, v] of Object.entries(b.settings ?? {})) {
      const range = SETTING_RANGES[k as keyof Settings];
      if (!range || !Number.isInteger(v) || v < range[0] || v > range[1]) fail('err_bad_request');
      settings[k as keyof Settings] = v;
    }
    const hours = b.hours ? parseHours(b.hours) : null;
    if (b.hours && !hours) fail('err_bad_request');
    const all = b.name !== undefined ? await storage.listLocations() : [];
    return adminChange(c, (d, by) => {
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
      else if (b.hours === null) delete d.hours;
      if (b.hours !== undefined) hoursCheckAt = 0;
      if (!isAdmin(by) && before !== `${d.name}\n${d.address}`) O.noteOfficialChange(d, now());
    });
  });

  /** A table's make is one from its sport's catalog (or the one it has, kept as it was). */
  function checkModel(info: TableInfoInput, own: TableType[], sport: Sport, current?: string) {
    if (info.model && info.model !== current && !TT.catalogLabels(own, sport).includes(info.model)) fail('err_unknown_table_type');
  }

  // ---------------------------------------------------------------- table types (PLAN.md 15.)

  async function typeViews(list: TableType[], withRequester: boolean): Promise<TableTypeView[]> {
    const out: TableTypeView[] = [];
    for (const x of list) {
      const u = withRequester && x.requestedBy ? await storage.getUser(x.requestedBy) : null;
      const loc = x.locationId ? await storage.getLocation(x.locationId) : null;
      out.push({
        id: x.id,
        sport: TT.typeSport(x),
        label: TT.typeLabel(x),
        brand: x.brand,
        model: x.model,
        status: x.status,
        createdAt: x.createdAt,
        ...(x.note ? { note: x.note } : {}),
        ...(x.reason ? { reason: x.reason } : {}),
        ...(loc ? { locationName: loc.name } : {}),
        ...(u ? { requester: { name: u.name, email: u.email } } : {}),
      });
    }
    return out.reverse();
  }
  async function tableTypesRes(u: User): Promise<TableTypesRes> {
    const own = await storage.listTableTypes();
    const admin = isAdmin(u);
    return { catalog: TT.catalogs(own), requests: await typeViews(admin ? own : own.filter((x) => x.requestedBy === u.id), admin) };
  }

  // The catalog, for those who set up tables: admins and local admins.
  app.get('/api/table-types', async (c) => {
    const u = await needActive(c);
    if (!isAdmin(u) && !managedLocations(u, await liveLocations()).length) fail('err_forbidden', 403);
    return c.json(await tableTypesRes(u));
  });

  // A local admin asks for a type for one of their locations (the admins get an email); an admin adds it at once.
  app.post('/api/table-types', async (c) => {
    const b = await body<{ brand?: unknown; model?: unknown; note?: unknown; locationId?: unknown }>(c);
    const u = await needActive(c);
    const admin = isAdmin(u);
    const doc = admin && !b.locationId ? null : await loadDoc(typeof b.locationId === 'string' ? b.locationId : '');
    if (doc) await needLocalAdmin(c, doc);
    const input = TT.parseTypeInput(b);
    const own = await storage.listTableTypes();
    TT.checkNewType(input.sport, TT.typeLabel(input), own);
    if (!admin && own.filter((x) => x.requestedBy === u.id && x.status === 'pending').length >= TT.MAX_PENDING_TYPE_REQUESTS)
      fail('err_too_many_requests', 429);
    const t = now();
    const entry: TableType = {
      id: randomUUID(),
      ...input,
      status: admin ? 'approved' : 'pending',
      createdAt: t,
      requestedBy: u.id,
      ...(doc ? { locationId: doc.id } : {}),
      ...(admin ? { decidedAt: t, decidedBy: u.id } : {}),
    };
    if (!entry.note) delete entry.note;
    await storage.putTableType(entry);
    await log({ kind: 'table_type', locationId: doc?.id, by: u.id, data: { action: admin ? 'add' : 'request', label: TT.typeLabel(entry) } });
    if (!admin) {
      const m = tableTypeRequestMailText({ label: TT.typeLabel(entry), location: doc!.name, note: entry.note }, u, `${cfg.publicUrl}/#/admin`);
      for (const to of admins) {
        try {
          await mailer({ to, replyTo: u.email, ...m });
        } catch (e) {
          console.error('play: mail failed', e);
        }
      }
    }
    return c.json(await tableTypesRes(u));
  });

  // An admin approves or rejects (with a reason) a request.
  app.post('/api/admin/table-types/:id', async (c) => {
    const admin = await needAdmin(c);
    const b = await body<{ decision?: unknown; reason?: unknown }>(c);
    if (b.decision !== 'approve' && b.decision !== 'reject') fail('err_bad_request');
    const reason = O.officialText(b.reason);
    const x = (await storage.listTableTypes()).find((y) => y.id === c.req.param('id')) ?? fail('err_not_found', 404);
    if (x.status !== 'pending') fail('err_official_state');
    if (b.decision === 'reject' && !reason) fail('err_reason_required');
    const next: TableType = { ...x, status: b.decision === 'approve' ? 'approved' : 'rejected', decidedAt: now(), decidedBy: admin.id, ...(reason ? { reason } : {}) };
    await storage.putTableType(next);
    await log({ kind: 'table_type', locationId: x.locationId, by: admin.id, data: { action: b.decision, label: TT.typeLabel(x), ...(reason ? { reason } : {}) } });
    return c.json(await tableTypesRes(admin));
  });

  // Out of the catalog (the tables that have it keep their label). The built-in ones stay.
  app.delete('/api/admin/table-types/:id', async (c) => {
    const admin = await needAdmin(c);
    const id = c.req.param('id');
    if (TT.isBuiltin(id)) fail('err_bad_request');
    await storage.deleteTableType(id);
    await log({ kind: 'table_type', by: admin.id, data: { action: 'remove', id } });
    return c.json(await tableTypesRes(admin));
  });

  app.post('/api/admin/locations/:id/tables', async (c) => {
    const b = await body<Record<string, unknown> & { name?: string }>(c);
    if (!isStr(b.name, 1, 60)) fail('err_bad_name');
    const info = parseTableInfo(b);
    const own = await storage.listTableTypes();
    return adminChange(c, (d) => {
      O.checkTableRoom(d);
      checkModel(info, own, info.sport ?? 'foosball');
      const t = { id: randomUUID(), name: b.name!.trim(), qrToken: newKey(9), active: true };
      applyTableInfo(t, info);
      d.tables.push(t);
    });
  });

  app.patch('/api/admin/locations/:id/tables/:tid', async (c) => {
    const b = await body<Record<string, unknown> & { name?: string; active?: boolean }>(c);
    if (b.name !== undefined && !isStr(b.name, 1, 60)) fail('err_bad_name');
    const info = parseTableInfo(b);
    const own = await storage.listTableTypes();
    return adminChange(c, (d) => {
      const t = L.tableOf(d, c.req.param('tid'));
      checkModel(info, own, info.sport ?? sportOf(t), t.model);
      if (b.name !== undefined) t.name = b.name.trim();
      if (typeof b.active === 'boolean') t.active = b.active;
      applyTableInfo(t, info);
    });
  });

  // A new QR token: the old sticker stops working (e.g. it was copied and misused).
  app.post('/api/admin/locations/:id/tables/:tid/qr', async (c) =>
    adminChange(c, (d) => {
      Object.assign(L.tableOf(d, c.req.param('tid')), { qrToken: newKey(9), qrAt: now() });
    }),
  );

  app.get('/api/admin/locations/:id/events', async (c) => {
    const doc = await loadDoc(c.req.param('id'), true);
    await needLocalAdmin(c, doc);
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
    const [all, docs, allDocs, events] = await Promise.all([storage.listUsers(c.req.query('q'), 10_000), liveLocations(), storage.listLocations(), storage.listPlayEvents()]);
    const bansOf = (id: Id) =>
      docs.flatMap((d) => (d.bans ?? []).filter((b) => b.userId === id).map((b) => ({ locationId: d.id, locationName: d.name, note: b.note })));
    const names: SourceNames = { docs: allDocs, events: new Map(events.map((e) => [e.id, e.name])) };
    const views = all.map((u) => userView(u, bansOf(u.id), names));
    // A plain user: no role, no location of their own. Banned: in the whole app, or at a location.
    const keep: Record<UserFilter, (v: AdminUserView) => boolean> = {
      all: () => true,
      user: (v) => v.role === 'user' && !v.managerOf.length,
      bar: (v) => v.role === 'bar',
      manager: (v) => v.managerOf.length > 0,
      admin: (v) => v.role === 'admin',
      banned: (v) => v.banned || v.locationBans.length > 0,
    };
    const order: Record<UserSort, (a: AdminUserView, b: AdminUserView) => number> = {
      new: (a, b) => b.createdAt - a.createdAt || a.name.localeCompare(b.name, 'hu'),
      old: (a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name, 'hu'),
      name: (a, b) => a.name.localeCompare(b.name, 'hu'),
    };
    return c.json(views.filter(keep[filter]).sort(order[sort]).slice(0, 300));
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
      locations: r.locations.map((x) => ({ ...x, name: docs.find((d) => d.id === x.locationId)?.name ?? '?' })),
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
    const u = await storage.updateUser(target.id, (x) => ({ ...x, role, barOf: role === 'bar' ? barOf : undefined }));
    if (!u) return fail('err_not_found', 404);
    await log({ kind: 'role', userId: u.id, by: admin.id, data: { role, barOf: role === 'bar' ? barOf : undefined } });
    return c.json(userView(u));
  });

  app.post('/api/admin/users/:uid/ban', async (c) => {
    const admin = await needAdmin(c);
    const b = await body<{ banned?: boolean; note?: string }>(c);
    if (typeof b.banned !== 'boolean') fail('err_bad_request');
    const note = isStr(b.note, 1, 500) ? b.note.trim() : undefined;
    const target = await otherUser(c, admin);
    const u = await storage.updateUser(target.id, (x) => ({
      ...x,
      status: b.banned ? 'banned' : 'active',
      banNote: b.banned ? note : undefined,
      sessionVersion: b.banned ? x.sessionVersion + 1 : x.sessionVersion,
    }));
    if (!u) return fail('err_not_found', 404);
    await log({ kind: b.banned ? 'ban' : 'unban', userId: u.id, by: admin.id, data: note ? { note } : undefined });
    return c.json({ ok: true });
  });

  // An unfitting profile picture: an admin takes it down (anyone's, their own and fixed admins' too).
  app.delete('/api/admin/users/:uid/avatar', async (c) => {
    const admin = await needAdmin(c);
    const target = (await storage.getUser(c.req.param('uid'))) ?? fail('err_not_found', 404);
    if (!target.avatarId) return c.json(userView(target));
    const u = await storage.updateUser(target.id, (x) => {
      const y = { ...x };
      delete y.avatarId;
      return y;
    });
    await storage.deleteImage(target.avatarId);
    await log({ kind: 'photo', userId: target.id, by: admin.id, data: { action: 'avatar_remove', imageId: target.avatarId } });
    return c.json(userView(u ?? target));
  });

  // ---------------------------------------------------------------- events (gatherings)

  /** Admins, the location's local admins and its bar users organize its events. */
  const canManage = (u: User | null, doc: LocationDoc) =>
    !!u && u.status !== 'banned' && (isAdmin(u) || barLocations(u, [doc]).length > 0);

  /** Who runs this event: the staff, and at a booking's tournaments the booker too. */
  const runsEvent = (u: User | null, ev: PlayEvent, doc: LocationDoc) =>
    canManage(u, doc) || (!!u && !!ev.booking && ev.organizerId === u.id && u.status !== 'banned' && !L.bannedHere(doc, u.id));

  /** What there is to do at a booking's tournaments; the rest of an event's actions is not for them. */
  const CUP_PATHS = /^\/api\/events\/[^/]+(\/break|\/queue|\/participants\/[^/]+\/break|\/tournaments(\/.*)?)?$/;

  /** The viewer came with the event's invitation link. */
  const linkOk = (ev: PlayEvent, token: string | undefined | null) => !!ev.inviteToken && !!token && token === ev.inviteToken;

  /**
   * Organizers see every event of their location. Others: not drafts; an open event at a
   * public location is for everyone, any other for those on its list, the invited and those
   * with its invitation link.
   */
  function canSeeEvent(u: User | null, ev: PlayEvent, doc: LocationDoc, token?: string | null): boolean {
    if (runsEvent(u, ev, doc)) return true;
    // A draft shown ahead (PLAN.md 18): like a published open event.
    if (ev.status === 'draft') return !!ev.announced && ev.access === 'open' && doc.public;
    if (ev.access === 'open' && doc.public) return true;
    if (linkOk(ev, token)) return true;
    const p = u && u.status !== 'banned' ? ev.participants.find((x) => x.userId === u.id) : undefined;
    return !!p && (E.isActive(p) || E.isInvited(p));
  }

  async function loadEvent(c: Context, token?: string | null): Promise<{ ev: PlayEvent; doc: LocationDoc; u: User | null }> {
    let ev = (await storage.getPlayEvent(c.req.param('id') ?? '')) ?? fail('err_not_found', 404);
    const doc = await loadDoc(ev.locationId);
    const u = await currentUser(c);
    if (!canSeeEvent(u, ev, doc, token ?? c.req.query('i'))) fail('err_not_found', 404);
    if (ev.booking && (!CUP_PATHS.test(c.req.path) || c.req.method === 'PATCH')) fail('err_forbidden', 403);
    // Past events (and their results) are for logged-in users.
    if (!u && ev.endsAt <= now()) fail('err_login_required', 401);
    // A break ran out since: whoever looks first moves the matches on.
    if (Q.scheduleDue(ev, now())) ev = (await changeEvent(ev.id, () => undefined)).ev;
    return { ev, doc, u };
  }
  async function needManager(c: Context) {
    const r = await loadEvent(c);
    if (!r.u || !runsEvent(r.u, r.ev, r.doc)) return fail('err_forbidden', 403);
    return { ...r, u: r.u };
  }

  /** Every change moves the version on (updatedAt): pages that poll see it. */
  async function changeEvent<R>(id: Id, fn: (ev: PlayEvent) => R): Promise<{ ev: PlayEvent; result: R }> {
    const r = await storage.updatePlayEvent(id, (ev) => {
      const before = ev.updatedAt;
      const tables = Q.tablesNow(ev);
      const result = fn(ev);
      Q.schedule(ev, now(), tables);
      ev.updatedAt = Math.max(now(), before + 1, ev.updatedAt);
      return result;
    });
    return r ?? fail('err_not_found', 404);
  }

  /** Puts the event's hold on its tables (or takes it off) in the location's document. */
  const syncHold = (ev: PlayEvent) => update(ev.locationId, (doc) => E.applyHold(doc, ev));

  async function eventRes(id: Id, u: User | null, withLink = false): Promise<PlayEventRes> {
    const ev = (await storage.getPlayEvent(id)) ?? fail('err_not_found', 404);
    const doc = await loadDoc(ev.locationId);
    const view = E.eventView(ev, doc, u?.id ?? null, runsEvent(u, ev, doc), now(), withLink);
    return { event: { ...view, cup: C.cupView(ev, doc, now()), canSetResultConfirm: canSetResultConfirm(u, doc) }, serverNow: now() };
  }

  /** Admins and the location's local admins decide how players' results count. */
  const canSetResultConfirm = (u: User | null, doc: LocationDoc) =>
    !!u && u.status !== 'banned' && (isAdmin(u) || managedLocations(u, [doc]).length > 0);

  const logEvent = (kind: EventKind, ev: PlayEvent, by: Id, data?: Record<string, unknown>, userId?: Id) =>
    log({ kind, locationId: ev.locationId, userId, by, data: { eventId: ev.id, name: ev.name, ...data } });

  /** Event emails, each in its reader's language. A failed mail does not fail the action. */
  async function mailEvent(kind: EventMailKind, ev: PlayEvent, userIds: Id[], by?: string, withInvite = false) {
    if (!userIds.length) return;
    const doc = await storage.getLocation(ev.locationId);
    const where = doc ? [doc.name, doc.address].filter(Boolean).join(', ') : '';
    const link = `${cfg.publicUrl}/?e=${encodeURIComponent(ev.id)}${withInvite && ev.inviteToken ? `&i=${ev.inviteToken}` : ''}`;
    for (const id of new Set(userIds)) {
      const u = await storage.getUser(id);
      if (!u || u.status === 'banned') continue;
      const m = eventMailText(u.lang, kind, { name: u.name, event: ev.name, startsAt: ev.startsAt, where, link, by }, timeZone);
      try {
        await mailer({ to: u.email, ...m });
      } catch (e) {
        console.error('play: mail failed', e);
      }
    }
  }
  const ids = (ps: Participant[]) => ps.map((p) => p.userId);

  // Upcoming and running events (and those of the last day), optionally of one location.
  // Upcoming (and up to a day past) events; with ?past=1 the archive, newest first, a page at a
  // time (?before=<startsAt of the last one shown>).
  app.get('/api/events', async (c) => {
    const t = now();
    const u = await currentUser(c);
    const locationId = c.req.query('locationId') || undefined;
    const docs = new Map((await liveLocations()).map((d) => [d.id, d]));
    const list: PlayEventSummary[] = [];
    const visible = (ev: PlayEvent) => {
      const doc = docs.get(ev.locationId);
      if (ev.booking) return null; // a booking's tournaments: in no list
      return doc && canSeeEvent(u, ev, doc) ? doc : null;
    };
    if (c.req.query('past')) {
      if (!u) fail('err_login_required', 401);
      const before = Number(c.req.query('before'));
      let cursor = Number.isFinite(before) && before > 0 ? before : t;
      // Hidden events (drafts, invitation-only) are skipped, so read on until a page is full.
      for (let reads = 0; list.length < ARCHIVE_PAGE && reads < 10; reads++) {
        const batch = await storage.listPlayEvents({ locationId, startsBefore: cursor, newestFirst: true, limit: ARCHIVE_PAGE * 2 });
        for (const ev of batch) {
          const doc = ev.endsAt <= t ? visible(ev) : null;
          if (doc && list.length < ARCHIVE_PAGE) list.push(E.eventSummary(ev, doc, u?.id ?? null));
        }
        if (batch.length < ARCHIVE_PAGE * 2) break;
        cursor = batch[batch.length - 1].startsAt;
      }
      return c.json(list);
    }
    // One that started earlier than the longest event and a day ago is over by more than a day.
    // Logged-in users still see them for a day after the end; visitors only what is ahead.
    for (const ev of await storage.listPlayEvents({ locationId, startsFrom: t - EVENT_MAX_MS - DAY })) {
      const doc = (u ? ev.endsAt >= t - DAY : ev.endsAt > t) ? visible(ev) : null;
      if (doc) list.push(E.eventSummary(ev, doc, u?.id ?? null));
    }
    return c.json(list);
  });

  app.get('/api/events/:id', async (c) => {
    const { ev, u } = await loadEvent(c);
    if (u) await noteVisit(ev.locationId, u.id);
    return c.json(await eventRes(ev.id, u, linkOk(ev, c.req.query('i'))));
  });

  app.post('/api/events', async (c) => {
    const u = await needUser(c);
    const b = await body<{ locationId?: string }>(c);
    const doc = await loadDoc(isStr(b.locationId, 1, 64) ? b.locationId : '');
    if (!canManage(u, doc)) fail('err_forbidden', 403);
    const ev = E.createEvent(E.parseEventInput(b, doc), doc, u.id, now(), randomUUID());
    await storage.createPlayEvent(ev);
    await logEvent('event_change', ev, u.id, { change: 'create' });
    return c.json(await eventRes(ev.id, u));
  });

  /** The organizer's changes: the fields (the whole form) and/or the status. */
  app.patch('/api/events/:id', async (c) => {
    const { ev: old, doc, u } = await needManager(c);
    const b = await body<Record<string, unknown> & { status?: string; announced?: unknown }>(c);
    const input = b.name !== undefined ? E.parseEventInput(b, doc) : undefined;
    const status = b.status as PlayEvent['status'] | undefined;
    if (status !== undefined && !['draft', 'published', 'finished', 'cancelled'].includes(status)) fail('err_bad_request');
    if (b.announced !== undefined && typeof b.announced !== 'boolean') fail('err_bad_request');
    // An unofficial location's events stay drafts (PLAN.md 13.7c); one already published runs on.
    if (status === 'published' && old.status !== 'published' && !O.isOfficial(doc)) fail('err_event_not_official', 403);
    // More than a day only at a public location: one drafted before it was hidden cannot be published.
    if (status === 'published' && old.status !== 'published' && !input && !doc.public && isMultiDay(old.startsAt, old.endsAt)) fail('err_event_long');
    const announce = b.announced as boolean | undefined;
    const t = now();
    // Published from an announced draft: the interested are signed up (PLAN.md 18).
    const interested = new Map<Id, User>();
    if (status === 'published' && old.status === 'draft')
      for (const x of old.interested ?? []) {
        const v = await storage.getUser(x.userId);
        if (v) interested.set(v.id, v);
      }
    const { ev, result } = await changeEvent(old.id, (ev) => {
      const up = input ? E.updateEvent(ev, input, t) : [];
      if (announce !== undefined && announce !== !!ev.announced) E.setAnnounced(ev, announce, t);
      const wasDraft = ev.status === 'draft';
      if (status && status !== ev.status) E.setStatus(ev, status, t);
      const auto = wasDraft && ev.status === 'published' ? E.signUpInterested(ev, interested, t, (id) => L.bannedHere(doc, id)) : null;
      const h = E.holdOf(ev);
      if (h) E.checkHoldFree(doc, h);
      return { up, auto };
    });
    const { up, auto } = result;
    await syncHold(ev);
    if (announce !== undefined && announce !== !!old.announced) await logEvent('event_announce', ev, u.id, { on: announce });
    if (input || status) await logEvent('event_change', ev, u.id, { change: status ?? 'edit', promoted: ids(up) });
    if (auto) {
      for (const p of auto.joined) await logEvent('event_join', ev, p.userId, { status: p.status, auto: true }, p.userId);
      await mailEvent('opened_in', ev, ids(auto.joined.filter((p) => p.status === 'registered')));
      await mailEvent('opened_waitlist', ev, ids(auto.joined.filter((p) => p.status === 'waitlist')));
      await mailEvent('opened', ev, auto.skipped);
    }
    // Tell the players what concerns them.
    const active = ids(ev.participants.filter(E.isActive));
    if (ev.status === 'cancelled' && old.status === 'published')
      await mailEvent('cancelled', ev, [...active, ...ids(ev.participants.filter((p) => p.status === 'invited'))]);
    else if (ev.status === 'cancelled' && old.status === 'draft' && old.announced) await mailEvent('cancelled', ev, (old.interested ?? []).map((x) => x.userId));
    else if (ev.status === 'published' && old.status === 'published' && ev.startsAt !== old.startsAt)
      await mailEvent('changed', ev, active.filter((id) => !up.some((p) => p.userId === id)));
    await mailEvent('promoted', ev, ids(up));
    return c.json(await eventRes(ev.id, u));
  });

  /**
   * Whether players' results need both sides or one entry. Any time, even while playing: the
   * event, its link and its QR code stay as they are.
   */
  app.post('/api/events/:id/result-confirm', async (c) => {
    const { ev: old, doc } = await loadEvent(c);
    const u = await needLocalAdmin(c, doc);
    const b = await body<{ mode?: unknown }>(c);
    const mode = RESULT_CONFIRMS.includes(b.mode as ResultConfirm) ? (b.mode as ResultConfirm) : fail('err_bad_request');
    const { ev, result: applied } = await changeEvent(old.id, (ev) => E.setResultConfirm(ev, mode, now()));
    if (E.resultConfirmOf(old) !== mode) await logEvent('event_change', ev, u.id, { change: 'result_confirm', mode, applied });
    return c.json(await eventRes(ev.id, u));
  });

  app.post('/api/events/:id/register', async (c) => {
    // The body is optional: only the invitation link's secret, if any.
    const b = ((await c.req.json().catch(() => null)) ?? {}) as { invite?: string };
    const { ev: old } = await loadEvent(c, typeof b.invite === 'string' ? b.invite : undefined);
    const u = await needUser(c);
    limit(actionLimit(u.id));
    const withLink = linkOk(old, b.invite);
    if (L.bannedHere(await loadDoc(old.locationId, true), u.id)) fail('err_banned_here', 403);
    const { ev, result: p } = await changeEvent(old.id, (ev) => E.register(ev, u, now(), withLink && linkOk(ev, b.invite)));
    await logEvent('event_join', ev, u.id, { status: p.status, link: withLink || undefined }, u.id);
    await mailEvent(p.status === 'waitlist' ? 'waitlist' : 'joined', ev, [u.id]);
    return c.json(await eventRes(ev.id, u, withLink));
  });

  /** "I'm interested" in an announced draft (PLAN.md 18): signed up when it is published. */
  app.post('/api/events/:id/interest', async (c) => {
    const { ev: old, doc } = await loadEvent(c);
    const u = await needUser(c);
    limit(actionLimit(u.id));
    if (L.bannedHere(doc, u.id)) fail('err_banned_here', 403);
    const { ev, result: added } = await changeEvent(old.id, (ev) => E.addInterest(ev, u, now()));
    if (added) await logEvent('event_interest', ev, u.id, undefined, u.id);
    return c.json(await eventRes(ev.id, u));
  });

  app.delete('/api/events/:id/interest', async (c) => {
    const { ev: old } = await loadEvent(c);
    const u = await needUser(c);
    const { ev, result: removed } = await changeEvent(old.id, (ev) => E.removeInterest(ev, u.id));
    if (removed) await logEvent('event_uninterest', ev, u.id, undefined, u.id);
    return c.json(await eventRes(ev.id, u));
  });

  app.delete('/api/events/:id/register', async (c) => {
    const { ev: old } = await loadEvent(c);
    const u = await needUser(c);
    const { ev, result: up } = await changeEvent(old.id, (ev) => E.leave(ev, u.id, now()));
    await logEvent('event_leave', ev, u.id, { promoted: ids(up) }, u.id);
    await mailEvent('promoted', ev, ids(up));
    return c.json(await eventRes(ev.id, u));
  });

  app.post('/api/events/:id/partner', async (c) => {
    const { ev: old } = await loadEvent(c);
    const u = await needUser(c);
    const b = await body<{ partnerId?: string | null }>(c);
    const partnerId = b.partnerId === null ? null : isStr(b.partnerId, 1, 64) ? b.partnerId : fail('err_bad_request');
    await changeEvent(old.id, (ev) => E.setPartner(ev, u.id, partnerId));
    return c.json(await eventRes(old.id, u));
  });

  app.delete('/api/events/:id/participants/:uid', async (c) => {
    const { ev: old, u } = await needManager(c);
    const uid = c.req.param('uid');
    const { ev, result: up } = await changeEvent(old.id, (ev) => E.removeParticipant(ev, uid, now()));
    await logEvent('event_leave', ev, u.id, { removed: true, promoted: ids(up) }, uid);
    await mailEvent('promoted', ev, ids(up));
    return c.json(await eventRes(ev.id, u));
  });

  /** Registered users to invite: by name or email (organizers only; no emails shown). */
  app.get('/api/events/:id/candidates', async (c) => {
    const { ev } = await needManager(c);
    const q = (c.req.query('q') ?? '').trim();
    if (q.length < 2) return c.json([]);
    const taken = new Set(ev.participants.filter((p) => E.isActive(p) || p.status === 'invited').map((p) => p.userId));
    const users = await storage.listUsers(q, 20);
    return c.json(users.filter((x) => x.status !== 'banned' && x.verified && !taken.has(x.id)).map((x) => ({ id: x.id, name: x.name })));
  });

  /** The organizer invites registered users (by id, or by email); each gets an email. */
  app.post('/api/events/:id/invite', async (c) => {
    const { ev: old, u } = await needManager(c);
    limit(actionLimit(u.id));
    const b = await body<{ userIds?: unknown; emails?: unknown }>(c);
    const userIds = Array.isArray(b.userIds) ? b.userIds.filter((x): x is string => isStr(x, 1, 64)) : [];
    const emails = Array.isArray(b.emails) ? b.emails.filter((x): x is string => typeof x === 'string' && EMAIL_RE.test(x.trim())) : [];
    if (!userIds.length && !emails.length) fail('err_bad_request');
    if (userIds.length + emails.length > 50) fail('err_bad_request');
    const users: User[] = [];
    const notFound: string[] = [];
    for (const id of userIds) {
      const x = await storage.getUser(id);
      if (x) users.push(x);
    }
    for (const e of emails) {
      const x = await storage.getUserByEmail(e.trim());
      if (x && x.verified) users.push(x);
      else notFound.push(e.trim());
    }
    const t = now();
    const here = await loadDoc(old.locationId, true);
    const { ev, result: added } = await changeEvent(old.id, (ev) =>
      users.filter((x) => x.status !== 'banned' && !L.bannedHere(here, x.id)).filter((x) => E.invite(ev, x, u.id, t)),
    );
    for (const x of added) await logEvent('event_invite', ev, u.id, undefined, x.id);
    await mailEvent('invite', ev, added.map((x) => x.id), u.name);
    return c.json({ ...(await eventRes(ev.id, u)), invited: added.length, notFound });
  });

  /** A new invitation link (and QR code); the old one stops working. */
  app.post('/api/events/:id/invite-link', async (c) => {
    const { ev: old, u } = await needManager(c);
    await changeEvent(old.id, (ev) => void (ev.inviteToken = newKey(16)));
    return c.json(await eventRes(old.id, u));
  });

  // ---------------------------------------------------------------- the day: check-in, tournaments

  /** "I am here": the player, from the event's QR code, in the check-in window. */
  app.post('/api/events/:id/checkin', async (c) => {
    const { ev: old } = await loadEvent(c);
    const u = await needUser(c);
    await changeEvent(old.id, (ev) => E.checkIn(ev, u.id, now(), false));
    return c.json(await eventRes(old.id, u));
  });

  /** The organizer ticks someone as here (or not). */
  app.post('/api/events/:id/participants/:uid/checkin', async (c) => {
    const { ev: old, u } = await needManager(c);
    const b = await body<{ checkedIn?: boolean }>(c);
    if (typeof b.checkedIn !== 'boolean') fail('err_bad_request');
    await changeEvent(old.id, (ev) => E.checkIn(ev, c.req.param('uid'), now(), true, b.checkedIn));
    return c.json(await eventRes(old.id, u));
  });

  /** The organizer puts in a registered user who turned up. */
  app.post('/api/events/:id/participants', async (c) => {
    const { ev: old, u } = await needManager(c);
    const b = await body<{ userId?: string }>(c);
    const who = (isStr(b.userId, 1, 64) && (await storage.getUser(b.userId))) || fail('err_not_found', 404);
    if (L.bannedHere(await loadDoc(old.locationId, true), who.id)) fail('err_banned_here', 403);
    const { ev } = await changeEvent(old.id, (ev) => E.addWalkIn(ev, who, now()));
    await logEvent('event_join', ev, u.id, { walkIn: true }, who.id);
    return c.json(await eventRes(old.id, u));
  });

  /** "I need a break": their matches step back meanwhile (PLAN.md 19). Not logged. */
  app.post('/api/events/:id/break', async (c) => {
    const { ev: old } = await loadEvent(c);
    const u = await needUser(c);
    if (u.status === 'banned') fail('err_banned', 403);
    limit(actionLimit(u.id));
    const b = await body<{ minutes?: unknown }>(c);
    await changeEvent(old.id, (ev) => Q.takeBreak(ev, u.id, b.minutes, now()));
    return c.json(await eventRes(old.id, u));
  });
  app.delete('/api/events/:id/break', async (c) => {
    const { ev: old } = await loadEvent(c);
    const u = await needUser(c);
    await changeEvent(old.id, (ev) => Q.endBreak(ev, u.id, now()));
    return c.json(await eventRes(old.id, u));
  });
  /** The organizer does it for someone without a phone at hand. */
  app.post('/api/events/:id/participants/:uid/break', async (c) => {
    const { ev: old, u } = await needManager(c);
    const b = await body<{ minutes?: unknown }>(c);
    await changeEvent(old.id, (ev) => Q.takeBreak(ev, c.req.param('uid'), b.minutes, now(), true));
    return c.json(await eventRes(old.id, u));
  });
  app.delete('/api/events/:id/participants/:uid/break', async (c) => {
    const { ev: old, u } = await needManager(c);
    await changeEvent(old.id, (ev) => Q.endBreak(ev, c.req.param('uid'), now()));
    return c.json(await eventRes(old.id, u));
  });

  /** The organizer moves a match in the common queue: to the front, or one place back. */
  app.post('/api/events/:id/queue', async (c) => {
    const { ev: old, u } = await needManager(c);
    const b = await body<{ matchId?: unknown; move?: unknown }>(c);
    const matchId = isStr(b.matchId, 1, 64) ? b.matchId : fail('err_bad_request');
    if (b.move !== 'next' && b.move !== 'later') fail('err_bad_request');
    await changeEvent(old.id, (ev) => (b.move === 'next' ? Q.callMatch : Q.postponeMatch)(ev, matchId, now()));
    return c.json(await eventRes(old.id, u));
  });

  async function tournamentRes(eventId: Id, tid: Id, u: User | null): Promise<TournamentRes> {
    const ev = (await storage.getPlayEvent(eventId)) ?? fail('err_not_found', 404);
    const doc = await loadDoc(ev.locationId);
    return {
      tournament: E.tournamentOf(ev, tid),
      event: { id: ev.id, name: ev.name, locationId: ev.locationId, status: ev.status, cup: C.cupView(ev, doc, now()) },
      // A booking's tournament has the booked table only.
      tables: doc.tables.map((t) => ({ id: t.id, name: t.name, active: t.active && (!ev.booking || t.id === ev.booking.tableId) })),
      canManage: runsEvent(u, ev, doc),
      reports: E.reportsOf(ev, tid).map((r) => ({ matchId: r.matchId, side: r.side, name: r.name, sets: r.sets, at: r.at, staff: r.side === null })),
      disputes: E.disputedMatches(ev, tid),
      resultConfirm: E.resultConfirmOf(ev),
      queue: u ? Q.queueView(ev, doc, u.id, runsEvent(u, ev, doc), now()) : undefined,
      version: ev.updatedAt,
      serverNow: now(),
    };
  }

  const cleanSets = (raw: unknown) =>
    (Array.isArray(raw) && raw.length >= 1 && raw.length <= 9 ? raw : fail('err_bad_request')).map((s: unknown) => {
      const o = (s ?? {}) as { a?: unknown; b?: unknown };
      const ok = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 99;
      return ok(o.a) && ok(o.b) ? { a: o.a as number, b: o.b as number } : fail('err_bad_request');
    });

  /** A player enters the result of their own match (staff use the result action). */
  app.post('/api/events/:id/tournaments/:tid/report', async (c) => {
    const { ev: old } = await loadEvent(c);
    const u = await needUser(c);
    if (u.status === 'banned') fail('err_banned', 403);
    limit(actionLimit(u.id));
    const tid = c.req.param('tid');
    const b = await body<{ matchId?: unknown; sets?: unknown }>(c);
    const matchId = isStr(b.matchId, 1, 64) ? b.matchId : fail('err_bad_request');
    const sets = cleanSets(b.sets);
    const { ev, result } = await changeEvent(old.id, (ev) => E.reportResult(ev, tid, matchId, u, sets, false, now()));
    await logEvent('match_result', ev, u.id, { tournamentId: tid, matchId, sets, outcome: result }, u.id);
    return c.json({ ...(await tournamentRes(ev.id, tid, u)), outcome: result });
  });

  /** The wizard: a new tournament from the players here. */
  app.post('/api/events/:id/tournaments', async (c) => {
    const { ev: old, doc, u } = await needManager(c);
    const b = await body<Record<string, unknown>>(c);
    limit(actionLimit(u.id));
    const { ev, result: t } = await changeEvent(old.id, (ev) => {
      if (ev.booking && !C.cupView(ev, doc, now())!.active) fail('err_no_game');
      return E.addTournament(ev, E.parseTournamentInput(ev.booking ? { ...b, tableIds: [ev.booking.tableId] } : b, ev, doc), now());
    });
    await logEvent('event_change', ev, u.id, { change: 'tournament', tournament: t.name });
    return c.json(await tournamentRes(ev.id, t.id, u));
  });

  // Who sees the event sees its tournaments (live view for players comes next).
  // Polling sends back the version it has: nothing changed, nothing sent.
  app.get('/api/events/:id/tournaments/:tid', async (c) => {
    const { ev, u } = await loadEvent(c);
    if (c.req.query('v') && c.req.query('v') === String(ev.updatedAt)) return c.json({ unchanged: true, serverNow: now() });
    return c.json(await tournamentRes(ev.id, c.req.param('tid'), u));
  });

  /** The organizer's steps; each runs the engine on the stored tournament. */
  app.post('/api/events/:id/tournaments/:tid/:action', async (c) => {
    const { ev: old, doc, u } = await needManager(c);
    const tid = c.req.param('tid');
    const action = c.req.param('action');
    const b = ((await c.req.json().catch(() => null)) ?? {}) as { matchId?: unknown; sets?: unknown; tableIds?: unknown };
    const t = now();
    const matchId = () => (isStr(b.matchId, 1, 64) ? b.matchId : fail('err_bad_request'));
    // Results go through the entries (they settle disputes); the rest is the engine's.
    if (action === 'result' || action === 'clear') {
      const id = matchId();
      const sets = action === 'result' ? cleanSets(b.sets) : [];
      const { ev } = await changeEvent(old.id, (ev) =>
        action === 'result' ? E.reportResult(ev, tid, id, u, sets, true, t) : E.clearMatch(ev, tid, id, t),
      );
      await logEvent('match_result', ev, u.id, { tournamentId: tid, matchId: id, sets: action === 'result' ? sets : null, staff: true });
      return c.json(await tournamentRes(old.id, tid, u));
    }
    const step = (x: Tournament): Tournament => {
      switch (action) {
        case 'next':
          return T.startNextRound(x);
        case 'finish':
          return T.finishTournament(x, t);
        case 'reopen':
          return T.reopenTournament(x);
        case 'tables': {
          if (old.booking) fail('err_forbidden', 403);
          const active = new Set(doc.tables.filter((d) => d.active).map((d) => d.id));
          const ids = Array.isArray(b.tableIds) && b.tableIds.every((y) => typeof y === 'string' && active.has(y)) ? (b.tableIds as string[]) : [];
          if (!ids.length) fail('err_no_table');
          return T.setTables(x, ids);
        }
        default:
          return fail('err_not_found', 404);
      }
    };
    await changeEvent(old.id, (ev) => {
      if (action === 'next') E.checkNoDisputes(ev, tid);
      return E.changeTournament(ev, tid, step, t);
    });
    return c.json(await tournamentRes(old.id, tid, u));
  });

  app.delete('/api/events/:id/tournaments/:tid', async (c) => {
    const { ev: old, u } = await needManager(c);
    const { ev } = await changeEvent(old.id, (ev) => E.removeTournament(ev, c.req.param('tid')));
    await logEvent('event_change', ev, u.id, { change: 'tournament_delete' });
    return c.json(await eventRes(ev.id, u));
  });

  // Called by a scheduled task (Plesk: "Fetch a URL") with the CRON_SECRET: reminders a day
  // before. Safe to call as often as wanted: every event is reminded once.
  app.get('/api/cron', async (c) => {
    if (!cfg.cronSecret || c.req.query('key') !== cfg.cronSecret) return fail('err_not_found', 404);
    const t = now();
    let reminded = 0;
    for (const old of await storage.listPlayEvents({ startsFrom: t, startsBefore: t + 2 * DAY })) {
      if (!E.reminderDue(old, t)) continue;
      const r = await storage.updatePlayEvent(old.id, (ev) => {
        if (!E.reminderDue(ev, t)) return false;
        ev.remindedAt = t;
        return true;
      });
      if (!r?.result) continue;
      await mailEvent('reminder', r.ev, ids(r.ev.participants.filter((p) => p.status === 'registered')));
      await log({ kind: 'event_remind', locationId: r.ev.locationId, by: 'system', data: { eventId: r.ev.id, name: r.ev.name } });
      reminded++;
    }
    // The log is kept for the retention period (the privacy notice says so), then it goes.
    const purged = await storage.purgeLog(t - LOG_RETENTION_DAYS * DAY);
    // The local players' nicknames go after LOCAL_NAME_DAYS (the privacy notice).
    let locals = await storage.clearLocalNames(t - G.LOCAL_NAME_DAYS * DAY);
    for (const old of await storage.listPlayEvents({ startsFrom: t - (G.LOCAL_NAME_DAYS + 60) * DAY, startsBefore: t - G.LOCAL_NAME_DAYS * DAY }))
      if (C.clearCupLocals(structuredClone(old), DELETED_NAME)) {
        await storage.updatePlayEvent(old.id, (ev) => void C.clearCupLocals(ev, DELETED_NAME));
        locals++;
      }
    // Feedback goes after the same time.
    for (const f of await storage.listFeedback({ limit: 100_000 })) if (f.createdAt < t - LOG_RETENTION_DAYS * DAY) await dropFeedback(f);
    return c.json({ ok: true, reminded, purged, locals });
  });

  return app;
}
