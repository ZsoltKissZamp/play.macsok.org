// The API with a memory storage (npm run test:db: a real database) and a clock of its own, for the tests.
import type { AdminUserView, AdminUsersRes, PlayEventRes } from '../../shared/api';
import { RULES_VERSION } from '../../shared/types';
import type { Mail } from '../../server/mail';
import { memoryStorage } from '../../server/storage';
import { hasTestDb, lazyMysqlStorage } from '../helpers/testDb';
import { createApp } from '../../server/app';

/** What signing up sends with the boxes ticked. */
export const TERMS = { acceptTerms: true, ageOk: true };

export const CRON_KEY = 'cron-secret-cron-secret';

/** The hourly round asked from outside, with its key in the header. */
export async function askCron(app: ReturnType<typeof createApp>, authorization = `Bearer ${CRON_KEY}`) {
  const res = await app.request('/api/cron', { headers: { authorization } });
  return { status: res.status, json: (await res.json()) as { ok: boolean; reminded: number; purged: number } };
}

export function setup(extra: Partial<Parameters<typeof createApp>[0]> = {}) {
  let clock = Date.UTC(2026, 11, 7, 17, 0);
  const mails: Mail[] = [];
  const storage = hasTestDb ? lazyMysqlStorage() : memoryStorage();
  const app = createApp({
    storage,
    secret: 'test-secret-test-secret',
    mailer: async (m) => void mails.push(m),
    publicUrl: 'https://play.test',
    adminEmails: ['boss@x.hu'],
    secureCookies: false,
    cronSecret: CRON_KEY,
    now: () => clock,
    ...extra,
  });

  /** A browser: keeps its cookies. */
  function client() {
    const jar = new Map<string, string>();
    return async function req<T = unknown>(method: string, path: string, body?: unknown): Promise<{ status: number; json: T; headers: Headers }> {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
      const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      for (const sc of res.headers.getSetCookie()) {
        const [kv] = sc.split(';');
        const [k, ...v] = kv.split('=');
        if (/Max-Age=0/.test(sc)) jar.delete(k);
        else jar.set(k, v.join('='));
      }
      const json = (res.headers.get('content-type') ?? '').includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer());
      return { status: res.status, json: json as T, headers: res.headers };
    };
  }

  async function player(name: string) {
    const c = client();
    await c('POST', '/api/auth/register', { name, email: `${name}@x.hu`, password: 'jelszo123', ...TERMS });
    const token = decodeURIComponent(mails.filter((m) => m.to === `${name}@x.hu`).at(-1)!.text.match(/verify=([^\s]+)/)![1]);
    await c('POST', '/api/auth/verify', { token });
    await c('POST', '/api/rules/accept', { version: RULES_VERSION });
    return c;
  }

  type Req = ReturnType<typeof client>;
  /** An admin gives a registered user a role. */
  async function setRole(admin: Req, name: string, role: string, barOf?: string[]) {
    const u = (await admin<AdminUsersRes>('GET', `/api/admin/users?q=${name}`)).json.users.find((x) => x.name === name)!;
    return admin<AdminUserView & { error?: string }>('POST', `/api/admin/users/${u.id}/role`, { role, barOf });
  }

  return { app, mails, storage, client, player, setRole, cron: () => askCron(app), tick: (ms: number) => (clock += ms) };
}

export async function anonGet(s: { client: () => (m: string, p: string) => Promise<{ json: unknown }> }, path: string) {
  return (await s.client()('GET', path)).json as PlayEventRes;
}

/** The `i`th request about anna@x.hu: the same address written otherwise each time, always from another network. */
export function sameAddress(i: number, body: object = {}) {
  const email = `${' '.repeat(i % 7)}${i % 2 ? 'Anna@X.hu' : 'anna@x.hu'}${'\t'.repeat(i % 5)}`;
  const headers = { 'content-type': 'application/json', 'x-forwarded-for': `192.0.2.${i}` };
  return { method: 'POST', headers, body: JSON.stringify({ email, ...body }) };
}
