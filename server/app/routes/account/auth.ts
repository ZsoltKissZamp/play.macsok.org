// Signing up and in, by password or Google; email confirmation and a new password.
import type { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { randomUUID } from 'node:crypto';
import { fail } from '../../../../shared/errors';
import { TERMS_VERSION } from '../../../../shared/account/legal';
import { parseSourceToken, toSignupSource } from '../../../../shared/account/source';
import type { User } from '../../../../shared/types';
import { checkPassword, hashPassword } from '../../../auth';
import { authUrl, type GoogleFlow, identify, newFlow } from '../../../google';
import { isMailLang } from '../../../mail';
import { body, EMAIL_RE, GOOGLE_COOKIE, isStr, MIN, SESSION_COOKIE } from '../../config';
import { norm } from '../../../storage/util';
import type { Ctx } from '../../context';

export function authRoutes(app: Hono, ctx: Ctx) {
  const { cfg, storage, inBackground, signer, now, authLimit, networkLimit, signupLimit, accountLimit, mailLimit, ip, limit, cookieOpts, logLine, currentUser, needUser, login, me, sendMail, databaseUp } = ctx;

  /** Can the site be used? 503 without the database; the release that runs is told either way. */
  app.get('/api/health', async (c) => {
    const ok = await databaseUp();
    return c.json({ ok, ...(cfg.version ? { version: cfg.version } : {}) }, ok ? 200 : 503);
  });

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
    limit(networkLimit(`register:${ip(c)}`, now()));
    limit(signupLimit(ip(c), now()));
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
      lang: isMailLang(b.lang) ? b.lang : undefined,
      source: await signupSource(b.source),
    };
    const lines = [
      logLine({ kind: 'register', userId: user.id, by: user.id, data: sourceLog(user) }),
      logLine({ kind: 'terms_accept', userId: user.id, by: user.id, data: { version: TERMS_VERSION, ageOk: true, ip: ip(c) } }),
    ];
    if (!(await storage.createUser(user, lines))) fail('err_email_taken', 409);
    await sendMail(user, 'verify');
    login(c, user);
    return c.json(await me(c, user));
  });

  app.post('/api/auth/login', async (c) => {
    const b = await body<{ email?: string; password?: string }>(c);
    limit(networkLimit(`login:${ip(c)}`, now()));
    if (!isStr(b.email) || typeof b.password !== 'string') return fail('err_bad_login', 401);
    // By the address as it is looked up: spaces around it must not start a new count.
    const email = norm(b.email);
    limit(authLimit(`login:${ip(c)} ${email}`));
    limit(accountLimit(email));
    const u = await storage.getUserByEmail(b.email);
    // Checked before anything is refused: every refusal takes as long.
    const right = await checkPassword(b.password, u?.passwordHash);
    if (!u || u.deletingAt || !right) return fail('err_bad_login', 401);
    login(c, u);
    return c.json(await me(c, u));
  });

  const googleRedirect = `${cfg.publicUrl}/api/auth/google/callback`;
  const googleCookie = { ...cookieOpts, path: '/api/auth/google', maxAge: 10 * 60 };

  /** Where the app may send the user back: a path of its own (#/…), nothing else. */
  const safeNext = (x: string | undefined) => (x && /^\/(?![/\\])[^\s]{0,300}$/.test(x) ? x : '/');

  app.get('/api/auth/google/start', (c) => {
    const g = cfg.google ?? fail('err_not_found', 404);
    limit(networkLimit(`google:${ip(c)}`, now()));
    const flow = newFlow();
    const next = Buffer.from(safeNext(c.req.query('next'))).toString('base64url');
    const asked = c.req.query('lang');
    const lang = isMailLang(asked) ? asked : '-';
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
    // Back to the login, which still knows where they were going (the table of the QR code).
    const goal = p?.[0] === 'g' && p.length === 8 ? safeNext(Buffer.from(p[4], 'base64url').toString('utf8')) : '/';
    const again = (error?: string) => {
      const q = [error && `error=${error}`, goal !== '/' && `next=${encodeURIComponent(goal)}`].filter(Boolean).join('&');
      return c.redirect(`/#/login${q && `?${q}`}`, 302);
    };
    const failed = () => again('err_google');
    // Cancelled at Google: simply back to the login.
    if (c.req.query('error')) return again();
    if (!p || p.length !== 8 || p[0] !== 'g' || Number(p[7]) < now()) return failed();
    const [, state, nonce, verifier, , lang, src] = p;
    const code = c.req.query('code');
    if (c.req.query('state') !== state || !isStr(code, 1, 2000)) return failed();
    const flow: GoogleFlow = { state, nonce, verifier };
    const id = await identify(g, googleRedirect, code, flow, now(), cfg.fetch);
    if (!id) return failed();
    const user = await googleUser(id, lang === '-' ? undefined : lang, src === '-' ? undefined : Buffer.from(src, 'base64url').toString('utf8'));
    if (!user) return failed();
    login(c, user);
    return c.redirect(`/#${goal}`, 302);
  });

  /** The user of a Google account: found by it, or by its (verified) address, or new. */
  async function googleUser(id: { sub: string; email: string; name: string }, lang?: string, src?: string): Promise<User | null> {
    const known = (await storage.getUserByGoogle(id.sub)) ?? (await storage.getUserByEmail(id.email));
    if (known) {
      if (known.deletingAt) return null;
      // The address belongs to another Google account already.
      if (known.googleSub && known.googleSub !== id.sub) return null;
      if (known.googleSub) return known;
      // Linking. Someone may have registered this address without owning it (it was never
      // verified): their password and sessions go, the owner of the address takes it over.
      const takeover = !known.verified;
      return storage.updateUser(known.id, (x, logWith) => {
        logWith(logLine({ kind: 'google_link', userId: x.id, by: x.id, data: takeover ? { unverifiedBefore: true } : undefined }));
        return {
          ...x,
          googleSub: id.sub,
          verified: true,
          ...(takeover ? { passwordHash: '', sessionVersion: x.sessionVersion + 1 } : {}),
        };
      });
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
    const line = logLine({ kind: 'register', userId: user.id, by: user.id, data: { google: true, ...sourceLog(user) } });
    if (!(await storage.createUser(user, [line]))) return storage.getUserByEmail(id.email); // created meanwhile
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
    limit(authLimit(`forgot:${ip(c)}`));
    if (!isStr(b.email)) return fail('err_bad_email');
    limit(mailLimit(norm(b.email)));
    const u = await storage.getUserByEmail(b.email);
    // The same answer either way, and as soon: no way to probe for accounts.
    if (u && !u.deletingAt) inBackground(sendMail(u, 'reset'));
    return c.json({ ok: true });
  });

  app.post('/api/auth/reset', async (c) => {
    const b = await body<{ token?: string; password?: string }>(c);
    limit(authLimit(`reset:${ip(c)}`));
    const tok = isStr(b.token, 1, 500) ? signer.readEmailToken('reset', b.token, now()) : null;
    if (!tok) return fail('err_bad_token');
    if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 200) return fail('err_weak_password');
    const old = await storage.getUser(tok.userId);
    if (!old || old.deletingAt || !signer.boundMatches(tok.bound, old.passwordHash)) return fail('err_bad_token');
    const hash = await hashPassword(b.password);
    const u = await storage.updateUser(old.id, (x) => ({ ...x, passwordHash: hash, verified: true, sessionVersion: x.sessionVersion + 1 }));
    login(c, u!);
    return c.json(await me(c, u));
  });
}
