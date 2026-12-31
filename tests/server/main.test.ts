// Starting the server: what it refuses to start with, and what its settings turn on.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serveBuilt } from '../../server/static';

const seen = vi.hoisted(() => ({ served: [] as Array<{ fetch: (r: Request) => Promise<Response>; port: number }>, db: [] as unknown[], timers: 0 }));
vi.mock('@hono/node-server', () => ({ serve: (o: (typeof seen.served)[number], ready: () => void) => (seen.served.push(o), ready()) }));
// It would listen to the signals of the process the tests run in (stop.test.ts tries it in one of its own).
vi.mock('../../server/stop', () => ({ stopInOrder: () => undefined }));
vi.mock('../../server/storage', async (original) => {
  const real = await original<typeof import('../../server/storage')>();
  return { ...real, mysqlStorage: async (cfg: unknown) => (seen.db.push(cfg), real.memoryStorage()) };
});

/** Starts server/main.ts with only these settings. */
async function start(env: Record<string, string>) {
  seen.served.length = seen.db.length = 0;
  for (const k of ['DB_NAME', 'DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DATA_FILE', 'SESSION_SECRET', 'PUBLIC_URL', 'ADMIN_EMAILS', 'SMTP_HOST', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'PUSH', 'PORT', 'CRON_SECRET', 'COOKIE_SECURE', 'TIME_ZONE'])
    vi.stubEnv(k, env[k]);
  const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
  vi.resetModules();
  await import('../../server/main');
  await vi.waitFor(() => expect(seen.served.length + exit.mock.calls.length).toBeGreaterThan(0));
  const app = seen.served[0];
  const get = (path: string, init?: RequestInit) => app.fetch(new Request(`http://x${path}`, init));
  const cron = (key: string) => get('/api/cron', { headers: { authorization: `Bearer ${key}` } });
  return { exit, app, get, cron };
}

const LIVE = { DB_NAME: 'play', DB_USER: 'u', DB_PASSWORD: 'p', SESSION_SECRET: 'sixteen-characters' };

describe('starting the server', () => {
  const said = { error: [] as unknown[][], log: [] as unknown[][] };
  beforeEach(() => {
    said.error = [];
    said.log = [];
    vi.spyOn(console, 'error').mockImplementation((...a) => void said.error.push(a));
    vi.spyOn(console, 'log').mockImplementation((...a) => void said.log.push(a));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('with a database: not without a secret, or with a short one', async () => {
    for (const SESSION_SECRET of ['', 'short']) {
      const { exit } = await start({ ...LIVE, SESSION_SECRET });
      expect(exit).toHaveBeenCalledWith(1);
      expect(seen.served).toEqual([]);
      expect(String(said.error[0][0])).toContain('SESSION_SECRET');
    }
  });

  it('with a database: its settings, secure cookies, the live address', async () => {
    const { exit, app, get, cron } = await start(LIVE);
    expect(exit).not.toHaveBeenCalled();
    expect(app.port).toBe(3002);
    expect(seen.db).toEqual([{ host: 'localhost', port: 3306, database: 'play', user: 'u', password: 'p' }]);
    // Neither Google nor the cron without their keys.
    expect((await get('/api/auth/google/start')).status).toBe(404);
    expect((await cron('')).status).toBe(404);
    const out = await get('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Anna', email: 'anna@x.hu', password: 'jelszo123', acceptTerms: true, ageOk: true }),
    });
    expect(out.headers.get('set-cookie')).toMatch(/Secure/);
    // No SMTP server: the mail is printed, with a link to the live page.
    expect(said.log.flat().join('\n')).toMatch(/mail to anna@x\.hu[^]*https:\/\/play\.macsok\.org\/\?verify=/);
    // The password of the database is in no message.
    expect(said.log.flat().join('\n')).not.toContain('"p"');
  });

  it('with everything set', async () => {
    const { app, get, cron } = await start({
      ...LIVE, DB_HOST: 'db', DB_PORT: '3307', PORT: '4000', PUBLIC_URL: 'https://other.test/', COOKIE_SECURE: '0',
      CRON_SECRET: 'sixteen-characters', GOOGLE_CLIENT_ID: ' id ', GOOGLE_CLIENT_SECRET: 'x', PUSH: 'log',
    });
    expect(app.port).toBe(4000);
    expect(seen.db).toMatchObject([{ host: 'db', port: 3307 }]);
    expect((await cron('sixteen-characters')).status).toBe(200);
    const google = await get('/api/auth/google/start');
    expect(google.headers.get('set-cookie')).not.toMatch(/Secure/);
    const to = new URL(google.headers.get('location')!);
    expect(to.searchParams.get('client_id')).toBe('id');
    expect(to.searchParams.get('redirect_uri')).toBe('https://other.test/api/auth/google/callback');
  });

  it('for development: no database and no secret needed', async () => {
    const { exit, get, cron } = await start({ CRON_SECRET: 'short' });
    expect(exit).not.toHaveBeenCalled();
    expect(seen.db).toEqual([]);
    expect(await (await get('/api/health')).json()).toMatchObject({ ok: true });
    expect((await cron('short')).status).toBe(404); // too short a key is none
  });
});

describe('the built app, served by the server itself', () => {
  it('files for long, gone ones not found, anything else the start page', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'play-static-'));
    try {
      mkdirSync(join(dir, 'assets'));
      writeFileSync(join(dir, 'index.html'), '<p>start</p>');
      writeFileSync(join(dir, 'icon.txt'), 'icon');
      writeFileSync(join(dir, 'assets', 'app-1.js'), 'let a');
      const app = new Hono();
      app.get('/api/x', (c) => c.text('api'));
      serveBuilt(app, dir);
      const get = async (path: string) => {
        const r = await app.request(path);
        return [r.status, await r.text(), r.headers.get('cache-control')];
      };
      expect(await get('/api/x')).toEqual([200, 'api', null]);
      expect(await get('/assets/app-1.js')).toEqual([200, 'let a', 'public, max-age=31536000, immutable']);
      expect(await get('/assets/app-0.js')).toEqual([404, 'Not found', null]);
      expect(await get('/icon.txt')).toEqual([200, 'icon', null]);
      expect(await get('/')).toEqual([200, '<p>start</p>', null]);
      expect(await get('/l/klub')).toEqual([200, '<p>start</p>', null]);
      expect((await get('/../../etc/passwd'))[1]).toBe('<p>start</p>');
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
