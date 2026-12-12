// The seeded people (server/seed.ts), each with their own browser, logged in. A page that throws,
// or an answer of the server's that says it failed (5xx), fails the test.
import { test as base, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { TERMS_VERSION } from '../../shared/account/legal';

export type Who = 'admin' | 'pult' | 'jatekos' | 'user' | 'guest';

export const LOCATION = 'dev-klub';
/** Its address, made from its name. */
export const SLUG = 'teszt-klub';

/** Logging in is limited per address: once for each person, then its cookies are used again. */
const sessions = new Map<Who, Awaited<ReturnType<BrowserContext['storageState']>>>();

async function open(browser: Browser, who: Who, problems: string[]): Promise<Page> {
  const context = await browser.newContext({ storageState: sessions.get(who) });
  await context.addInitScript(() => void (location.protocol === 'http:' && localStorage.setItem('play_notice', '99')));
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${who}: ${e.message}`));
  page.on('console', (m) => m.text().startsWith('play: page failed') && problems.push(`${who}: ${m.text()}`));
  page.on('response', (r) => r.status() >= 500 && problems.push(`${who}: ${r.status()} ${r.url()}`));
  if (who !== 'guest' && !sessions.has(who)) {
    await call(page, 'POST', '/auth/login', { email: `${who}@example.com`, password: 'jelszo123' });
    await call(page, 'POST', '/terms/accept', { version: TERMS_VERSION, ageOk: true });
    sessions.set(who, await context.storageState());
  }
  return page;
}

/** A call to the API as the page's user: to prepare what a test does not look at. */
export async function call<T = unknown>(page: Page, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, data?: unknown): Promise<T> {
  const r = await page.request.fetch(`/api${path}`, { method, data: method === 'GET' ? undefined : (data ?? {}) });
  expect(r.ok(), `${method} ${path}: ${r.status()} ${await r.text()}`).toBe(true);
  return (await r.json()) as T;
}

/** A start an hour or more ahead, on a whole hour; events of different tests do not meet. */
export const inHours = (n: number) => (Math.floor(Date.now() / 3_600_000) + n) * 3_600_000;

/** A published tournament event with the four seeded people signed up. */
export async function tournamentEvent(admin: Page, name: string, startsAt: number): Promise<string> {
  const { event } = await call<{ event: { id: string } }>(admin, 'POST', '/events', {
    locationId: LOCATION,
    type: 'tournament',
    name,
    startsAt,
    endsAt: startsAt + 3 * 3_600_000,
    tableIds: [],
    setupMin: 0,
    capacity: null,
    teamForm: 'single',
    access: 'open',
  });
  await call(admin, 'PATCH', `/events/${event.id}`, { status: 'published' });
  for (const userId of ['dev-admin', 'dev-bar', 'dev-player', 'dev-user']) await call(admin, 'POST', `/events/${event.id}/participants`, { userId });
  return event.id;
}

export const test = base.extend<{ as: (who: Who) => Promise<Page> }>({
  as: async ({ browser }, use) => {
    const problems: string[] = [];
    const pages: Page[] = [];
    await use(async (who) => {
      const p = await open(browser, who, problems);
      pages.push(p);
      return p;
    });
    for (const p of pages) await p.context().close();
    expect(problems).toEqual([]);
  },
});
export { expect };
