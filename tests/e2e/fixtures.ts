// The seeded people (server/seed.ts), each with their own browser, logged in. A page that throws,
// or an answer of the server's that says it failed (5xx), fails the test.
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import qrcode from 'qrcode-generator';
import { TERMS_VERSION } from '../../shared/account/legal';
import { RULES_VERSION } from '../../shared/types';
import type { BarRes } from '../../shared/api';

export type Who = 'admin' | 'pult' | 'jatekos' | 'user' | 'guest';

export const LOCATION = 'dev-klub';
/** Its address, made from its name. */
export const SLUG = 'teszt-klub';

/** npm run coverage:e2e: the folder of its report. */
const COVERAGE = process.env.E2E_COVERAGE;

/** Logging in is limited per address: once for each person, then its cookies are used again. */
const sessions = new Map<Who, Awaited<ReturnType<BrowserContext['storageState']>>>();

async function open(browser: Browser, who: Who, problems: string[], timezoneId?: string): Promise<Page> {
  // After a failed test Playwright goes on in a new process, where everybody logs in again: each
  // process has its own address, so the failures do not add up to the limit (429).
  const extraHTTPHeaders = { 'x-forwarded-for': `10.0.0.${test.info().workerIndex + 1}` };
  const context = await browser.newContext({ storageState: sessions.get(who), extraHTTPHeaders, ...(timezoneId ? { timezoneId } : {}) });
  await context.addInitScript(() => void (location.protocol === 'http:' && localStorage.setItem('play_notice', '99')));
  const page = await context.newPage();
  if (COVERAGE) await page.coverage.startJSCoverage({ resetOnNavigation: false });
  // The browser's own windows are not used: the app asks itself (agree).
  page.on('dialog', (d) => (problems.push(`${who}: ${d.type()}: ${d.message()}`), void d.dismiss()));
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

/** A published tournament event with the four seeded people signed up; it holds `tableIds`. */
export async function tournamentEvent(admin: Page, name: string, startsAt: number, tableIds: string[] = []): Promise<string> {
  const { event } = await call<{ event: { id: string } }>(admin, 'POST', '/events', {
    locationId: LOCATION,
    type: 'tournament',
    name,
    startsAt,
    endsAt: startsAt + 3 * 3_600_000,
    tableIds,
    setupMin: 0,
    capacity: null,
    teamForm: 'single',
    access: 'open',
  });
  await call(admin, 'PATCH', `/events/${event.id}`, { status: 'published' });
  for (const userId of ['dev-admin', 'dev-bar', 'dev-player', 'dev-user']) await call(admin, 'POST', `/events/${event.id}/participants`, { userId });
  return event.id;
}

/**
 * What a failed test left behind would fail its retry and the tests after it (one server for all):
 * ends the bookings, takes the equipment back, and switches off the tables that are not the seed's.
 */
async function tidy(admin: Page) {
  const bar = () => call<BarRes>(admin, 'GET', `/bar/${LOCATION}`);
  const { location, ballsOut } = await bar();
  for (const b of ballsOut) await call(admin, 'POST', `/bar/${LOCATION}/bookings/${b.bookingId}/ball`, { ball: 'back' });
  for (const x of location.tables) {
    if (x.bookingId && x.state === 'pending') await call(admin, 'POST', `/bar/${LOCATION}/bookings/${x.bookingId}/reject`, { reason: 'other', note: 'e2e' });
    if (x.bookingId && x.state === 'busy') await call(admin, 'POST', `/bar/${LOCATION}/bookings/${x.bookingId}/end`);
    if (!x.id.startsWith('dev-')) await call(admin, 'PATCH', `/admin/locations/${LOCATION}/tables/${x.id}`, { active: false });
  }
}

export const test = base.extend<{ as: (who: Who, timezoneId?: string) => Promise<Page> }>({
  as: async ({ browser }, use, info) => {
    const problems: string[] = [];
    const pages: Page[] = [];
    await use(async (who, timezoneId) => {
      const p = await open(browser, who, problems, timezoneId);
      pages.push(p);
      return p;
    });
    if (COVERAGE) {
      const { CoverageReport } = await import('monocart-coverage-reports');
      for (const p of pages) {
        const seen = await p.coverage.stopJSCoverage();
        // Nothing, if it only called the API.
        if (seen.length) await new CoverageReport({ outputDir: COVERAGE }).add(seen);
      }
    }
    for (const p of pages) await p.context().close();
    if (info.status !== info.expectedStatus) {
      const admin = await open(browser, 'admin', []);
      await tidy(admin);
      await admin.context().close();
    }
    expect(problems).toEqual([]);
  },
});
export { expect };

export interface SeedTable {
  id: string;
  name: string;
  qrToken: string;
}
export async function seedTable(admin: Page, id: string): Promise<SeedTable> {
  const { location } = await call<{ location: { tables: SeedTable[] } }>(admin, 'GET', `/admin/locations/${LOCATION}`);
  return location.tables.find((x) => x.id === id)!;
}

/** The player has the table and the bar gave the ball out: to prepare what comes after. */
export async function playing(player: Page, staff: Page, table: SeedTable, game?: string) {
  const r = await call<{ table: { mine: { pending: { code: string } } } }>(player, 'POST', `/t/${table.qrToken}/book`, { minutes: 30, conditionOk: true, game });
  await call(staff, 'POST', `/bar/${LOCATION}/bookings/${await bookingAt(staff, table)}/approve`, { code: r.table.mine.pending.code });
}
export async function bookingAt(staff: Page, table: SeedTable): Promise<string> {
  const { location } = await call<BarRes>(staff, 'GET', `/bar/${LOCATION}`);
  return location.tables.find((x) => x.id === table.id)!.bookingId!;
}
/** Picks an action from a "⋯" menu; `of`: whose menu it is. */
export async function pick(page: Page, of: string, action: string | RegExp) {
  await page.getByRole('button', { name: `További műveletek: ${of}`, exact: true }).click();
  await page.getByRole('menuitem', { name: action }).click();
}
/** Given back, with the ball. */
export async function giveBack(player: Page, staff: Page, table: SeedTable) {
  const id = await bookingAt(staff, table);
  await call(player, 'POST', `/t/${table.qrToken}/end`);
  await call(staff, 'POST', `/bar/${LOCATION}/bookings/${id}/ball`, { ball: 'back' });
}

/**
 * The app's question before something is done: what it says, and yes by the button that names the
 * action. `answer`: what is written into its field.
 */
export async function agree(page: Page, question: string, yes: string, answer?: string) {
  const ask = page.getByRole('alertdialog');
  await expect(ask).toContainText(question);
  if (answer !== undefined) await ask.locator('textarea').fill(answer);
  await ask.getByRole('button', { name: yes, exact: true }).click();
  await expect(ask).toHaveCount(0);
}

let people = 0;
/** Somebody new, signed up through the API on a guest's page: for what would change the seeded ones. Signing up is limited per address, so each has their own. */
export async function newPerson(guest: Page, name: string) {
  const n = ++people;
  await guest.context().setExtraHTTPHeaders({ 'x-forwarded-for': `10.2.${test.info().workerIndex % 250}.${n}` });
  const email = `${name.toLowerCase().replace(/[^a-z]/g, '')}.${test.info().workerIndex}.${n}@example.com`;
  await call(guest, 'POST', '/auth/register', { name, email, password: 'jelszo123', lang: 'hu', ageOk: true, acceptTerms: true });
  await call(guest, 'POST', '/rules/accept', { version: RULES_VERSION });
  return email;
}

/** The link in the newest email to this address; `param`: which kind (?verify=, ?reset=). */
export async function mailedLink(to: string, param: string): Promise<string> {
  const file = join(tmpdir(), `play-e2e-${process.env.E2E_PORT ?? 3977}.log`);
  let link = '';
  await expect(() => {
    const mail = readFileSync(file, 'utf8').split(`play: mail to ${to}: `).at(-1)!.split('play: mail to ')[0];
    link = mail.match(new RegExp(`https?://\\S+[?&]${param}=\\S+`))?.[0] ?? '';
    expect(link).not.toBe('');
  }).toPass();
  return link;
}

/** A camera for the page (before it is opened) that sees what showQr() holds up to it. */
export async function fakeCamera(page: Page) {
  await page.addInitScript(() => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 480;
    const g = c.getContext('2d')!;
    const w = window as unknown as { seen: boolean[][] };
    w.seen = [];
    // Painted again and again: a canvas that does not change gives no new frames.
    setInterval(() => {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, 640, 480);
      g.fillStyle = '#000';
      const px = Math.floor(400 / (w.seen.length || 1));
      w.seen.forEach((row, y) => row.forEach((dark, x) => dark && g.fillRect(120 + x * px, 40 + y * px, px, px)));
    }, 50);
    navigator.mediaDevices.getUserMedia = async () => c.captureStream(20);
  });
}
/** Holds this text's QR code up to the fake camera; an empty text: nothing. */
export async function showQr(page: Page, text: string) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  if (text) qr.make();
  const n = text ? qr.getModuleCount() : 0;
  const rows = Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => qr.isDark(y, x)));
  await page.evaluate((r) => void ((window as unknown as { seen: boolean[][] }).seen = r), rows);
}
