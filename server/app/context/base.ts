// What every part of the API uses: the limits, who is asking and what they may do, reading and
// changing a location, the log.
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { fail } from '../../../shared/errors';
import { zoneOf } from '../../../shared/location/hours';
import * as L from '../../../shared/logic';
import type { Id, LocationDoc, LogEvent, Role, User } from '../../../shared/types';
import { rateLimiter, Signer } from '../../auth';
import { createOutbox, type Mail } from '../../mail';
import { type AppConfig, COOKIE_DAYS, DAY, MIN, SESSION_COOKIE, type Staff } from '../config';
import { problems } from './problems';

/** A line of the log; its time is now, if not given. */
type NewLog = Omit<LogEvent, 'at'> & { at?: number };
/** Writes a line of the log along with a change to a location: both, or neither. */
export type LogWith = (e: NewLog) => void;

export function base(cfg: AppConfig) {
  const { storage, mailer } = cfg;
  const signer = new Signer(cfg.secret);
  const now = cfg.now ?? Date.now;
  /** For what the answer does not wait for: instead of `void`, which a stopping server would cut off. */
  const inBackground = cfg.inBackground ?? ((work: Promise<unknown>) => void work);
  const { keepProblem, failed } = problems(cfg, now, inBackground);
  const timeZone = cfg.timeZone ?? 'Europe/Bucharest';
  /** The zone a location's times are written in, in the mails and the notifications. */
  const zoneAt = (doc?: LocationDoc | null) => (doc && zoneOf(doc)) ?? timeZone;
  const admins = new Set(cfg.adminEmails.map((e) => e.trim().toLowerCase()).filter(Boolean));
  /** One person's tries: at one account from one address, and at the rarer steps. */
  const authLimit = rateLimiter(20, 10 * MIN);
  /** Everybody behind one address: a tournament's players sign up and log in on the bar's wifi. */
  const networkLimit = rateLimiter(100, 10 * MIN);
  /** New accounts from one address: each sends a mail to whatever address was typed in. */
  const signupLimit = rateLimiter(300, 24 * 60 * MIN);
  /** Logins to one account from anywhere. Above `authLimit`, so that one stranger's tries do not lock the owner out. */
  const accountLimit = rateLimiter(100, 10 * MIN);
  const mailLimit = rateLimiter(5, 60 * MIN);
  const actionLimit = rateLimiter(120, MIN);
  const uploadLimit = rateLimiter(40, 60 * MIN);
  /** The search asks at every key press, and a full tournament is checked in one after the other. */
  const searchLimit = rateLimiter(300, 10 * MIN);

  /** Sends an email; one that fails is only logged: it does not fail the action. Whether it went. */
  async function mailQuietly(m: Mail): Promise<boolean> {
    try {
      await mailer(m);
      return true;
    } catch (e) {
      failed('mail failed', e);
      return false;
    }
  }

  /** Sends them after the answer: a slow mail server does not hold up who did something. */
  const mailLater = createOutbox(mailQuietly, inBackground);

  /** To each admin (ADMIN_EMAILS), later; a reply goes to `replyTo`, who asked. */
  const mailAdmins = (m: Omit<Mail, 'to'>) => mailLater([...admins].map((to) => ({ to, ...m })));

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
  /** A line of the log, to store with a change: `update` takes it without this, the storage's own functions with it. */
  const logLine = (e: NewLog): LogEvent => ({ at: now(), ...e });
  /** For what is not a change of a stored user, location, event or game: there the line goes with the change. */
  const log = (e: NewLog) => storage.log(logLine(e));

  async function currentUser(c: Context): Promise<User | null> {
    const s = signer.readSession(getCookie(c, SESSION_COOKIE), now());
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

  const login = (c: Context, u: User) => setCookie(c, SESSION_COOKIE, signer.session(u.id, u.sessionVersion, now() + COOKIE_DAYS * DAY), cookieOpts);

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

  /** A location; a soft-deleted one only when asked for (admin pages). */
  async function loadDoc(id: Id, withDeleted = false): Promise<LocationDoc> {
    const doc = await storage.getLocation(id);
    return doc && (withDeleted || !doc.deletedAt) ? doc : fail('err_not_found', 404);
  }

  async function update<R>(id: Id, fn: (doc: LocationDoc, logWith: LogWith) => R): Promise<{ doc: LocationDoc; result: R }> {
    const t = now();
    const r = await storage.updateLocation(id, (doc, logWith) => {
      L.prune(doc, t);
      return fn(doc, (e) => logWith({ at: t, locationId: id, ...e }));
    });
    return r ?? fail('err_not_found', 404);
  }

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

  return {
    cfg, storage, inBackground, keepProblem, failed, mailQuietly, mailLater, mailAdmins, signer, now, timeZone, zoneAt, admins, authLimit, networkLimit, signupLimit, accountLimit, mailLimit, actionLimit, uploadLimit, searchLimit, ip, limit,
    cookieOpts, isFixedAdmin, roleOf, isAdmin, log, logLine, currentUser, needUser, needActive, login, canSee, barLocations,
    managedLocations, liveLocations, loadDoc, update, needStaff, needAdmin, needLocalAdmin,
  };
}
