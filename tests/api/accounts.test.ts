// Accounts: sign-up, Google, roles, the legal side, the admins' list of users.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AdminUsersRes, BarRes, MeRes, PlayEventRes, SignupStatsRes, TableRes } from '../../shared/api';
import { TERMS_VERSION } from '../../shared/account/legal';
import { INTENT_MINUTES } from '../../shared/types';
import { Signer } from '../../server/auth';
import { setup, TERMS } from './setup';

describe('API: how long a login lasts', () => {
  const DAY = 86400_000;
  // The jar of the tests' browser never throws a cookie away: like one copied from somebody's browser.
  it('180 days, on the server too, and using it does not make it longer', async () => {
    const s = setup();
    const anna = await s.player('anna');
    s.tick(100 * DAY);
    expect((await anna('GET', '/api/me/games')).status).toBe(200);
    s.tick(79 * DAY);
    expect((await anna('GET', '/api/me/games')).status).toBe(200);
    s.tick(DAY);
    expect((await anna('GET', '/api/me/games')).status).toBe(401);
    expect((await anna('POST', '/api/auth/login', { email: 'anna@x.hu', password: 'jelszo123' })).status).toBe(200);
    expect((await anna('GET', '/api/me/games')).status).toBe(200);
  });

  it('nobody is logged out by the release: a cookie from before it, without an end, is good until browsers drop it', async () => {
    const s = setup();
    await s.player('anna');
    const { id } = (await s.storage.getUserByEmail('anna@x.hu'))!;
    const cookie = `play_s=${new Signer('test-secret-test-secret').sign('u', id, 1)}`;
    const ask = async () => (await s.app.request('/api/me/games', { headers: { cookie } })).status;
    expect(await ask()).toBe(200);
    s.tick(Date.UTC(2027, 7, 1) - s.tick(0) - 1000);
    expect(await ask()).toBe(200);
    s.tick(2000);
    expect(await ask()).toBe(401);
  });
});

describe('API: accounts', () => {
  it('an account has one limit, however its address is written and wherever the tries come from', async () => {
    const s = setup();
    await s.player('anna');
    let tries = 0;
    /** The same address, written otherwise each time, always from another network. */
    const ask = async (path: string, body: object = {}) => {
      const i = tries++;
      const email = `${' '.repeat(i % 7)}${i % 2 ? 'Anna@X.hu' : 'anna@x.hu'}${'\t'.repeat(i % 5)}`;
      const headers = { 'content-type': 'application/json', 'x-forwarded-for': `192.0.2.${i}` };
      return (await s.app.request(path, { method: 'POST', headers, body: JSON.stringify({ email, ...body }) })).status;
    };
    const times = async (n: number, one: () => Promise<number>) => {
      const codes: number[] = [];
      for (let i = 0; i < n; i++) codes.push(await one());
      return codes;
    };

    const logins = await Promise.all(Array.from({ length: 102 }, () => ask('/api/auth/login', { password: 'nem ez az' })));
    expect(logins.filter((x) => x === 401)).toHaveLength(100);
    expect(logins.filter((x) => x === 429)).toHaveLength(2);

    const before = s.mails.length;
    const forgotten = await times(7, () => ask('/api/auth/forgot'));
    expect(forgotten).toEqual([...Array(5).fill(200), 429, 429]);
    expect(s.mails.length - before).toBe(5);
  });

  it('admins promote others; the server’s admins and oneself cannot be changed', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const kati = await s.player('kati');
    await s.player('zoli');
    expect((await kati('GET', '/api/admin/users')).status).toBe(403);
    expect((await s.setRole(boss, 'kati', 'admin')).json.role).toBe('admin');
    // Kati is an admin now: she can promote, and create locations.
    expect((await s.setRole(kati, 'zoli', 'admin')).json.role).toBe('admin');
    expect((await kati('POST', '/api/admin/locations', { name: 'Új hely', barEmail: 'zoli@x.hu' })).status).toBe(200); // an admin: no role change
    await s.player('pista');
    expect((await kati('POST', '/api/admin/locations', { name: 'Új hely', barEmail: 'pista@x.hu' })).status).toBe(200);
    // ...but not demote or ban the ADMIN_EMAILS admin, nor change herself.
    expect((await s.setRole(kati, 'boss', 'user')).json.error).toBe('err_role_locked');
    const bossId = (await boss<MeRes>('GET', '/api/me')).json.user!.id;
    expect((await kati<{ error: string }>('POST', `/api/admin/users/${bossId}/ban`, { banned: true })).json.error).toBe('err_role_locked');
    expect((await s.setRole(kati, 'kati', 'user')).json.error).toBe('err_role_locked');
    // Demoted: Kati is a plain user again.
    await s.setRole(boss, 'kati', 'user');
    expect((await kati<MeRes>('GET', '/api/me')).json.user?.role).toBe('user');
    expect((await kati('GET', '/api/admin/users')).status).toBe(403);
  });

  it('needs verification and the rules before booking; refuses non-JSON posts', async () => {
    const s = setup();
    const c = s.client();
    await c('POST', '/api/auth/register', { name: 'Kati', email: 'kati@x.hu', password: 'jelszo123', ...TERMS });
    expect((await c<MeRes>('GET', '/api/me')).json.user?.verified).toBe(false);
    expect((await c('POST', '/api/auth/register', { name: 'Kati2', email: 'KATI@x.hu', password: 'jelszo123', ...TERMS })).status).toBe(409);
    const form = await s.app.request('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    expect(form.status).toBe(415);
  });

  it('password reset works once and logs other sessions out', async () => {
    const s = setup();
    const a = await s.player('anna');
    const other = s.client();
    await other('POST', '/api/auth/login', { email: 'anna@x.hu', password: 'jelszo123' });
    expect((await other<MeRes>('GET', '/api/me')).json.user?.name).toBe('anna');
    await s.client()('POST', '/api/auth/forgot', { email: 'anna@x.hu' });
    const token = decodeURIComponent(s.mails.at(-1)!.text.match(/reset=([^\s]+)/)![1]);
    expect((await a('POST', '/api/auth/reset', { token, password: 'ujjelszo456' })).status).toBe(200);
    expect((await a('POST', '/api/auth/reset', { token, password: 'masik7890' })).status).toBe(400);
    expect((await other<MeRes>('GET', '/api/me')).json.user).toBeNull();
    expect((await s.client()('POST', '/api/auth/login', { email: 'anna@x.hu', password: 'ujjelszo456' })).status).toBe(200);
  });

  it('continue with Google: new account, linking, takeover of an unverified address, refusals', async () => {
    let claims: Record<string, unknown> = {};
    let sent = new URLSearchParams();
    const google = { clientId: 'cid.apps.googleusercontent.com', clientSecret: 'shh' };
    const jwt = (c: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(c)).toString('base64url')}.sig`;
    const fetchMock = (async (url: string, init: RequestInit) => {
      expect(url).toBe('https://oauth2.googleapis.com/token');
      sent = new URLSearchParams(init.body as URLSearchParams);
      return new Response(JSON.stringify({ id_token: jwt(claims) }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    const s = setup({ google, fetch: fetchMock });
    type C = ReturnType<typeof s.client>;
    /** The whole round: the app → Google (simulated) → back. */
    async function viaGoogle(c: C, who: Record<string, unknown>, next = '/', tamper = (q: string) => q, extra = '') {
      const start = await c('GET', `/api/auth/google/start?next=${encodeURIComponent(next)}&lang=ro${extra}`);
      expect(start.status).toBe(302);
      const to = new URL(start.headers.get('location')!);
      expect(to.origin + to.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
      expect(to.searchParams.get('client_id')).toBe(google.clientId);
      expect(to.searchParams.get('redirect_uri')).toBe('https://play.test/api/auth/google/callback');
      expect(to.searchParams.get('response_mode')).toBe('form_post');
      claims = {
        iss: 'https://accounts.google.com',
        aud: google.clientId,
        exp: 4102444800,
        nonce: to.searchParams.get('nonce'),
        email_verified: true,
        ...who,
      };
      sent = new URLSearchParams();
      // Google posts its answer (from its own site: no cookies of ours); it goes on as a GET
      // with only code and state (the "scope" of https://… addresses trips firewalls).
      const posted = await s.app.request('/api/auth/google/callback', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          state: to.searchParams.get('state')!,
          iss: 'https://accounts.google.com',
          code: 'c0de',
          scope: 'email profile https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email openid',
          authuser: '0',
          prompt: 'consent',
        }).toString(),
      });
      expect(posted.status).toBe(303);
      const relay = posted.headers.get('location')!;
      expect(relay).toBe(`/api/auth/google/callback?state=${to.searchParams.get('state')}&code=c0de`);
      const back = await c('GET', tamper(relay));
      if (sent.get('code_verifier'))
        expect(createHash('sha256').update(sent.get('code_verifier')!).digest('base64url')).toBe(to.searchParams.get('code_challenge'));
      return back.headers.get('location');
    }
    const meOf = async (c: C) => (await c<MeRes>('GET', '/api/me')).json;

    // A new player: verified at once, the rules still to accept, back where they came from.
    const zoli = s.client();
    expect((await meOf(zoli)).google).toBe(true);
    expect(await viaGoogle(zoli, { sub: 'g-zoli', email: 'zoli@gmail.com', name: 'Zoli Kiss' }, '/t/abc')).toBe('/#/t/abc');
    expect((await meOf(zoli)).user).toMatchObject({ name: 'Zoli Kiss', verified: true, rulesVersion: 0, lang: 'ro' });
    expect(s.mails.filter((m) => m.to === 'zoli@gmail.com')).toEqual([]);
    // No password to log in with.
    expect((await s.client()('POST', '/api/auth/login', { email: 'zoli@gmail.com', password: '' })).status).toBe(401);
    // Again, from another phone: the same account.
    const zoli2 = s.client();
    await viaGoogle(zoli2, { sub: 'g-zoli', email: 'zoli@gmail.com', name: 'Zoli' });
    expect((await meOf(zoli2)).user!.id).toBe((await meOf(zoli)).user!.id);

    // A registered (verified) player links their Google account; the password keeps working.
    const bela = await s.player('bela');
    const belaId = (await meOf(bela)).user!.id;
    const belaG = s.client();
    await viaGoogle(belaG, { sub: 'g-bela', email: 'bela@x.hu', name: 'Béla G' });
    expect((await meOf(belaG)).user).toMatchObject({ id: belaId, name: 'bela' });
    expect((await s.client()('POST', '/api/auth/login', { email: 'bela@x.hu', password: 'jelszo123' })).status).toBe(200);
    // Another Google account with the same address cannot take it.
    expect(await viaGoogle(s.client(), { sub: 'g-other', email: 'bela@x.hu' })).toBe('/#/login?error=err_google');

    // Someone registered an address that is not theirs: the owner takes it over with Google.
    const squatter = s.client();
    await squatter('POST', '/api/auth/register', { name: 'Ál', email: 'cili@x.hu', password: 'jelszo123', ...TERMS });
    const cili = s.client();
    await viaGoogle(cili, { sub: 'g-cili', email: 'cili@x.hu', name: 'Cili' });
    expect((await meOf(cili)).user).toMatchObject({ verified: true });
    expect((await meOf(squatter)).user).toBeNull();
    expect((await s.client()('POST', '/api/auth/login', { email: 'cili@x.hu', password: 'jelszo123' })).status).toBe(401);

    // Into an account that is being deleted nobody gets, by Google either.
    await s.storage.updateUser((await meOf(zoli)).user!.id, (u) => ({ ...u, deletingAt: 1 }));
    expect(await viaGoogle(s.client(), { sub: 'g-zoli', email: 'zoli@gmail.com', name: 'Zoli' })).toBe('/#/login?error=err_google');

    // Refused: a forged state, an address Google did not check, a token for another app, a foreign next.
    const fail = '/#/login?error=err_google';
    expect(await viaGoogle(s.client(), { sub: 'g-x', email: 'x@x.hu' }, '/', (q) => q.replace(/state=[^&]+/, 'state=forged'))).toBe(fail);
    expect(await viaGoogle(s.client(), { sub: 'g-x', email: 'x@x.hu', email_verified: false }, '/t/abc')).toBe(`${fail}&next=%2Ft%2Fabc`); // the login still knows the table
    expect(await viaGoogle(s.client(), { sub: 'g-x', email: 'x@x.hu', aud: 'someone-else' })).toBe(fail);
    expect(await viaGoogle(s.client(), { sub: 'g-x', email: 'x@x.hu', nonce: 'replayed' })).toBe(fail);
    expect(await viaGoogle(s.client(), { sub: 'g-y', email: 'y@x.hu' }, '//evil.example')).toBe('/#/');
    // Cancelled there.
    expect(await viaGoogle(s.client(), { sub: 'g-x', email: 'x@x.hu' }, '/t/abc', (q) => q.replace(/state=.*/, 'error=access_denied'))).toBe('/#/login?next=%2Ft%2Fabc');
    // Without the cookie of the start (another browser): refused.
    expect((await s.client()('GET', '/api/auth/google/callback?code=c&state=s')).headers.get('location')).toBe(fail);
    // Cancelled at Google: back to the login, no error.
    expect((await s.client()('GET', '/api/auth/google/callback?error=access_denied')).headers.get('location')).toBe('/#/login');

    // Where a new account came from goes along through Google (PLAN.md 17); a bad token is dropped.
    const boss = await s.player('boss');
    await viaGoogle(s.client(), { sub: 'g-evi', email: 'evi@x.hu', name: 'Evi' }, '/', undefined, '&src=c');
    await viaGoogle(s.client(), { sub: 'g-bad', email: 'bad@x.hu', name: 'Bad' }, '/', undefined, '&src=x:y:z');
    const users = (await boss<AdminUsersRes>('GET', '/api/admin/users')).json.users;
    expect(users.find((u) => u.email === 'evi@x.hu')?.source).toEqual({ kind: 'code' });
    expect(users.find((u) => u.email === 'bad@x.hu')?.source).toBeUndefined();

    // Without the setup it is off.
    const plain = setup();
    expect((await plain.client()<MeRes>('GET', '/api/me')).json.google).toBe(false);
    expect((await plain.client()('GET', '/api/auth/google/start')).status).toBe(404);
  });

  it('security: an admin address is admin only once proven; limits by the real address; banned users stay quiet', async () => {
    const s = setup({ adminEmails: ['boss@x.hu', 'ghost@x.hu'] });
    // Someone registers an admin's address that has no account yet: no admin without the mail.
    const ghost = s.client();
    const me = await ghost<MeRes>('POST', '/api/auth/register', { name: 'Ghost', email: 'Ghost@x.hu', password: 'jelszo123', ...TERMS });
    expect(me.json.user).toMatchObject({ verified: false, role: 'user' });
    expect((await ghost('GET', '/api/admin/users')).status).toBe(403);
    expect((await ghost('POST', '/api/admin/locations', { name: 'Feltört' })).status).toBe(403);
    // The owner of the address verifies it: admin.
    const token = decodeURIComponent(s.mails.at(-1)!.text.match(/verify=([^\s]+)/)![1]);
    await ghost('POST', '/api/auth/verify', { token });
    expect((await ghost<MeRes>('GET', '/api/me')).json.user?.role).toBe('admin');

    // The rate limit goes by the address the proxy saw (the last X-Forwarded-For entry).
    const forgot = (xff: string) =>
      s.app.request('/api/auth/forgot', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': xff },
        body: JSON.stringify({ email: `nobody${Math.random()}@x.hu` }),
      });
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push((await forgot(`10.0.0.${i}, 192.0.2.7`)).status);
    expect(codes.slice(0, 20).every((x) => x === 200)).toBe(true);
    expect(codes.slice(20)).toEqual([429, 429]);
    expect((await forgot('192.0.2.8')).status).toBe(200);

    // Too big a body: 413, not a server error.
    const big = await s.app.request('/api/auth/forgot', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'x'.repeat(100_000) }),
    });
    expect(big.status).toBe(413);

    // A banned user cannot post table reports to the bar, nor change their name or picture.
    const boss = await s.player('boss');
    const spam = await s.player('spam');
    type Res = { location: { id: string; tables: Array<{ qrToken: string }> } };
    const loc = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location;
    const spamId = (await spam<MeRes>('GET', '/api/me')).json.user!.id;
    await boss('POST', `/api/admin/users/${spamId}/ban`, { banned: true });
    const again = s.client();
    await again('POST', '/api/auth/login', { email: 'spam@x.hu', password: 'jelszo123' });
    expect((await again('POST', `/api/t/${loc.tables[0].qrToken}/report`, { note: 'reklám' })).status).toBe(403);
    expect((await again('PATCH', '/api/me', { name: 'Új név' })).status).toBe(403);
    expect((await again('PATCH', '/api/me', { lang: 'en' })).status).toBe(200);
    expect((await again('POST', '/api/me/avatar', { data: 'AAAA' })).status).toBe(403);
    // Security headers on every answer; HEAD works like GET (monitoring).
    const h = await s.app.request('/api/health', { method: 'HEAD' });
    expect(h.status).toBe(200);
    expect(h.headers.get('x-frame-options')).toBe('DENY');
    expect(h.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(h.headers.get('strict-transport-security')).toContain('max-age=');
    expect(h.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('the legal side: terms at sign-up and later, the data export, deleting the account, the log kept 2 years', async () => {
    const s = setup();
    const anon = s.client();
    type Err = { error: string };
    // Signing up needs both boxes.
    const reg = { name: 'Xavér', email: 'x@x.hu', password: 'jelszo123' };
    expect((await anon<Err>('POST', '/api/auth/register', reg)).json.error).toBe('err_terms');
    expect((await anon<Err>('POST', '/api/auth/register', { ...reg, acceptTerms: true })).json.error).toBe('err_terms');
    expect((await anon<Err>('POST', '/api/auth/register', { ...reg, acceptTerms: true, ageOk: 'yes' })).json.error).toBe('err_terms');
    const anna = await s.player('anna');
    expect((await anna<MeRes>('GET', '/api/me')).json.user).toMatchObject({ termsVersion: TERMS_VERSION, hasPassword: true });
    // Accepting later (Google sign-ups, a new version): this version, with the age.
    expect((await anon('POST', '/api/terms/accept', { version: TERMS_VERSION, ageOk: true })).status).toBe(401);
    expect((await anna<Err>('POST', '/api/terms/accept', { version: TERMS_VERSION })).json.error).toBe('err_terms');
    expect((await anna<Err>('POST', '/api/terms/accept', { version: TERMS_VERSION + 1, ageOk: true })).json.error).toBe('err_terms');
    expect((await anna<MeRes>('POST', '/api/terms/accept', { version: TERMS_VERSION, ageOk: true })).json.user?.termsVersion).toBe(TERMS_VERSION);

    // A location, a table, an event Anna signs up for.
    const boss = await s.player('boss');
    const bar = await s.player('pult');
    type Res = { location: { id: string; tables: Array<{ id: string; qrToken: string }> } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'pult@x.hu', public: true })).json.location.id;
    const tables = (await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'A1' })).json.location.tables;
    await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'A2' });
    await bar('POST', `/api/bar/${id}/open`, { open: true });
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const ev = (
      await bar<PlayEventRes>('POST', '/api/events', {
        locationId: id, type: 'tournament', name: 'Kupa', startsAt: t0 + 30 * 86400_000, endsAt: t0 + 30 * 86400_000 + 3 * 3600_000,
        tableIds: [tables[0].id], setupMin: 30, capacity: 8, teamForm: 'single', access: 'open',
      })
    ).json.event;
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    await anna('POST', `/api/events/${ev.id}/register`);

    // The export: everything about her, as a file.
    const exp = await anna<{ account: { email: string; termsVersion: number }; events: Array<{ name: string }>; log: Array<{ kind: string }> }>('GET', '/api/me/export');
    expect(exp.status).toBe(200);
    expect(exp.headers.get('content-disposition')).toMatch(/^attachment; filename="macsok-play-\d{4}-\d\d-\d\d\.json"$/);
    expect(exp.json.account).toMatchObject({ email: 'anna@x.hu', termsVersion: TERMS_VERSION });
    expect(exp.json.events.map((e) => e.name)).toEqual(['Kupa']);
    expect(exp.json.log.map((e) => e.kind)).toContain('terms_accept');
    expect((await anon('GET', '/api/me/export')).status).toBe(401);

    // Deleting: the password first; not while a booking or a ball of hers is open.
    expect((await anna<Err>('DELETE', '/api/me', { password: 'rossz-jelszo' })).json.error).toBe('err_delete_confirm');
    expect((await anna('DELETE', '/api/me', { email: 'anna@x.hu' })).status).toBe(403);
    const booked = await anna<TableRes>('POST', `/api/t/${tables[0].qrToken}/book`, { minutes: 30, conditionOk: true });
    const code = booked.json.table.mine!.pending!.code;
    expect((await anna<Err>('DELETE', '/api/me', { password: 'jelszo123' })).json.error).toBe('err_delete_active');
    const bid = (await bar<BarRes>('GET', `/api/bar/${id}`)).json.location.tables[0].bookingId!;
    await bar('POST', `/api/bar/${id}/bookings/${bid}/approve`, { code });
    expect((await anna<Err>('DELETE', '/api/me', { password: 'jelszo123' })).json.error).toBe('err_delete_active');
    s.tick(31 * 60_000); // over, but the ball is still out
    expect((await anna<Err>('DELETE', '/api/me', { password: 'jelszo123' })).json.error).toBe('err_delete_active');
    await bar('POST', `/api/bar/${id}/bookings/${bid}/ball`, { ball: 'back' });
    expect((await anna('POST', `/api/locations/${id}/intents`, { at: s.tick(0) + 86400_000, minutes: INTENT_MINUTES[0] })).status).toBe(200);
    const gone = await anna<MeRes>('DELETE', '/api/me', { password: 'jelszo123' });
    expect(gone.status).toBe(200);
    expect(gone.json.user).toBeNull();

    // Logged out, cannot log in, the address is free again.
    expect((await anna<MeRes>('GET', '/api/me')).json.user).toBeNull();
    expect((await s.client()('POST', '/api/auth/login', { email: 'anna@x.hu', password: 'jelszo123' })).status).not.toBe(200);
    // Her name is gone from the location and the event; the log keeps the bare id.
    const doc = (await s.storage.listLocations()).find((d) => d.id === id)!;
    expect(doc.bookings.find((b) => b.id === bid)?.userName).toBe('—');
    expect(doc.intents).toEqual([]);
    const seen = (await boss<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event;
    expect(seen.participants?.map((p) => p.name)).toEqual(['—']);
    const log = await s.storage.events({ limit: 1000 });
    expect(log.map((e) => e.kind)).toContain('account_delete');
    expect(JSON.stringify(log)).not.toContain('anna@x.hu');
    expect((await anon<MeRes>('POST', '/api/auth/register', { name: 'Anna', email: 'anna@x.hu', password: 'jelszo123', ...TERMS })).status).toBe(200);

    // After two years the cron deletes the old log.
    const before = log.length;
    expect(before).toBeGreaterThan(0);
    s.tick(731 * 86400_000);
    const cron = await s.cron();
    expect(cron.json.purged).toBeGreaterThanOrEqual(before);
    expect((await s.storage.events({ limit: 1000 })).every((e) => e.at > s.tick(0) - 730 * 86400_000)).toBe(true);
  });

  it('the admin user list: filtered by role or ban, sorted', async () => {
    const s = setup();
    const boss = await s.player('boss');
    s.tick(60_000);
    await s.player('pult');
    s.tick(60_000);
    await s.player('cili');
    s.tick(60_000);
    await s.player('anna');
    s.tick(60_000);
    await s.player('helga');
    type Res = { location: { id: string } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'pult@x.hu' })).json.location.id;
    await boss('POST', `/api/admin/locations/${id}/managers`, { email: 'helga@x.hu' });
    const ids = Object.fromEntries((await boss<AdminUsersRes>('GET', '/api/admin/users')).json.users.map((u) => [u.name, u.id]));
    await boss('POST', `/api/admin/users/${ids.cili}/ban`, { banned: true, note: 'csúnyán beszélt' });
    const names = async (qs: string) => (await boss<AdminUsersRes>('GET', `/api/admin/users?${qs}`)).json.users.map((u) => u.name);
    expect(await names('')).toEqual(['helga', 'anna', 'cili', 'pult', 'boss']);
    expect(await names('sort=old')).toEqual(['boss', 'pult', 'cili', 'anna', 'helga']);
    expect(await names('sort=name')).toEqual(['anna', 'boss', 'cili', 'helga', 'pult']);
    expect(await names('filter=user&sort=name')).toEqual(['anna', 'cili']);
    expect(await names('filter=bar')).toEqual(['pult']);
    expect(await names('filter=manager')).toEqual(['helga']);
    expect(await names('filter=admin')).toEqual(['boss']);
    expect(await names('filter=banned')).toEqual(['cili']);
    expect(await names('filter=user&q=ann')).toEqual(['anna']);
    // The first ones of all that were found, in the order asked for.
    const part = (await boss<AdminUsersRes>('GET', '/api/admin/users?sort=name&limit=2')).json;
    expect(await names('sort=name&limit=1&offset=1')).toEqual([part.users[1].name]);
    expect(await names('sort=name&limit=5&offset=100')).toEqual([]);
    expect([part.users.map((u) => u.name), part.total]).toEqual([['anna', 'boss'], 5]);
    expect((await boss<AdminUsersRes>('GET', '/api/admin/users?filter=user&limit=1')).json).toMatchObject({ users: [{ name: 'anna' }], total: 2 });
    expect(await names('filter=nonsense&sort=nonsense')).toEqual(['helga', 'anna', 'cili', 'pult', 'boss']);
  });

  it('the look: kept in the account, only known ones', async () => {
    const s = setup();
    const anna = await s.player('anna');
    expect((await anna<MeRes>('GET', '/api/me')).json.user?.theme).toBeUndefined();
    expect((await anna<MeRes>('PATCH', '/api/me', { theme: 'tornado' })).json.user?.theme).toBe('tornado');
    expect((await anna('PATCH', '/api/me', { theme: 'pink' })).status).toBe(400);
    // Other changes keep it.
    expect((await anna<MeRes>('PATCH', '/api/me', { lang: 'en' })).json.user).toMatchObject({ theme: 'tornado', lang: 'en' });
    // Another device of hers gets it at login.
    const phone = s.client();
    expect((await phone<MeRes>('POST', '/api/auth/login', { email: 'anna@x.hu', password: 'jelszo123' })).json.user?.theme).toBe('tornado');
  });

  it('where new users came from (PLAN.md 17.): kept at sign-up, shown to the admins, counted', async () => {
    const s = setup();
    const boss = await s.player('boss');
    type Made = { location: { id: string; name: string; tables: Array<{ name: string; qrToken: string }> } };
    const made = (await boss<Made>('POST', '/api/admin/locations', { name: 'Klub', tables: 2 })).json.location;
    const qr = made.tables[1].qrToken;
    const reg = (name: string, source?: unknown) =>
      s.client()('POST', '/api/auth/register', { name, email: `${name}@x.hu`, password: 'jelszo123', ...TERMS, source });
    await reg('tabla', `t:${qr}`);
    await reg('kozvetlen', 'd');
    await reg('regi');
    await reg('rossz', '<script>');
    await reg('eltunt', 't:nincsilyen');
    await reg('esemeny', 'e:nincsilyen:i');
    const users = (await boss<AdminUsersRes>('GET', '/api/admin/users')).json.users;
    const src = (n: string) => users.find((u) => u.name === n)?.source;
    expect(src('tabla')).toEqual({ kind: 'table', locationId: made.id, locationName: 'Klub', tableName: made.tables[1].name });
    expect(src('kozvetlen')).toEqual({ kind: 'direct' });
    expect(src('regi')).toBeUndefined();
    expect(src('rossz')).toBeUndefined();
    expect(src('eltunt')).toEqual({ kind: 'table' });
    expect(src('esemeny')).toEqual({ kind: 'event', invite: true });

    const stats = (await boss<SignupStatsRes>('GET', '/api/admin/signups?days=30')).json;
    expect(stats.total).toBe(7);
    expect(Object.fromEntries(stats.kinds.map((k) => [k.kind, k.n]))).toEqual({ table: 2, event: 1, code: 0, direct: 1, unknown: 3 });
    expect(stats.locations).toEqual([{ locationId: made.id, name: 'Klub', n: 1 }]);
    // One whose location is gone from the database: counted, but not under a nameless place.
    await s.storage.updateUser(users.find((u) => u.name === 'eltunt')!.id, (u) => ({ ...u, source: { ...u.source!, locationId: 'gone' } }));
    expect((await boss<SignupStatsRes>('GET', '/api/admin/signups?days=30')).json).toMatchObject({ total: 7, locations: stats.locations });
    s.tick(31 * 24 * 3600_000);
    expect((await boss<SignupStatsRes>('GET', '/api/admin/signups?days=30')).json.total).toBe(0);
    expect((await boss<SignupStatsRes>('GET', '/api/admin/signups')).json.total).toBe(7);
    // Only for the admins; and in the user's own export.
    const tabla = s.client();
    await tabla('POST', '/api/auth/login', { email: 'tabla@x.hu', password: 'jelszo123' });
    expect((await tabla('GET', '/api/admin/signups')).status).toBe(403);
    const exp = (await tabla<{ account: { signupSource: { kind: string } } }>('GET', '/api/me/export')).json;
    expect(exp.account.signupSource).toMatchObject({ kind: 'table', locationId: made.id });
  });

  it("an admin reads one user's log: only theirs, without IPs, newest first", async () => {
    const s = setup();
    const boss = await s.player('boss');
    const anna = await s.player('anna');
    s.tick(60_000);
    await s.player('bea');
    const users = (await boss<AdminUsersRes>('GET', '/api/admin/users')).json.users;
    const annaId = users.find((u) => u.name === 'anna')!.id;
    const url = `/api/admin/users/${annaId}/events`;
    type Row = { kind: string; at: number; userId: string; byName?: string; locationName?: string; data?: Record<string, unknown> };
    const made = (await boss<{ location: { id: string } }>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'anna@x.hu' })).json;
    expect(made.location.id).toBeTruthy();
    const log = (await boss<Row[]>('GET', url)).json;
    expect(log[0]).toMatchObject({ kind: 'role', locationName: 'Klub', byName: 'boss' });
    expect(log.map((e) => e.kind)).toEqual(expect.arrayContaining(['register', 'terms_accept', 'rules_accept']));
    expect(log.every((e) => e.userId === annaId)).toBe(true);
    expect(JSON.stringify(log)).not.toContain('"ip"');
    expect((await boss<Row[]>('GET', `${url}?limit=2`)).json).toHaveLength(2);
    expect((await anna('GET', url)).status).toBe(403);
    expect((await s.client()('GET', url)).status).toBe(401);
    expect((await boss('GET', '/api/admin/users/nincs/events')).status).toBe(404);
  });
});
