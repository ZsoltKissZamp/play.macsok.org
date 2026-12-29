// The pages ask again and again: what did not change is not sent again, what did shows by itself,
// and a lost connection is got over.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import type { TournamentRes } from '../../shared/api';
import { call, expect, inHours, LOCATION, seedTable, SLUG, test, tournamentEvent } from './fixtures';

const again = () => document.dispatchEvent(new Event('visibilitychange'));
const stale = (page: Page) => page.locator('header .strip-stale');

test('a page follows the changes; the same answer is not sent twice', async ({ as }) => {
  const bar = await as('pult');
  const guest = await as('guest');
  const seen: number[] = [];
  guest.on('response', (r) => void (new URL(r.url()).pathname.startsWith('/api/locations/') && seen.push(r.status())));
  await guest.goto(`/#/l/${SLUG}`);
  const alert = guest.locator('main .alert').first();
  await expect(alert).toContainText('nyitva');
  await guest.evaluate(again);
  await expect.poll(() => seen).toEqual([200, 304]);

  await call(bar, 'POST', `/bar/${LOCATION}/open`, { open: false });
  await guest.evaluate(again);
  await expect(alert).toContainText('zárva');
  await call(bar, 'POST', `/bar/${LOCATION}/open`, { open: true });

  // No network: what is on the page stays; when it is back, the page is right at once.
  await guest.context().setOffline(true);
  const failed = guest.waitForEvent('requestfailed', (r) => r.url().includes('/api/locations/'));
  await guest.evaluate(again);
  await failed;
  // One lost question is nothing to talk about.
  await expect(stale(guest)).toHaveCount(0);
  await guest.evaluate(again);
  await expect(stale(guest)).toBeVisible();
  await expect(guest.getByText('A pult zárva van')).toBeVisible();
  await guest.context().setOffline(false);
  await expect(guest.getByText('A pult nyitva van')).toBeVisible();
  await expect(stale(guest)).toHaveCount(0);
});

test('without a connection the pages say how old they are', async ({ as }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t1');
  const event = await tournamentEvent(admin, 'Kapcsolat nélkül', inHours(70));
  const { tournament } = await call<TournamentRes>(admin, 'POST', `/events/${event}/tournaments`, {
    name: 'Kör',
    mode: 'round_robin',
    formation: 'single',
    playerIds: ['dev-admin', 'dev-bar', 'dev-player', 'dev-user'],
    tableIds: ['dev-t1'],
  });
  const player = await as('jatekos');
  await player.setViewportSize({ width: 360, height: 640 });
  // The bar's page, where the location and the bar ask separately, says it once.
  const bar = await as('pult');
  for (const [page, path, heading] of [
    [player, `/t/${table.qrToken}`, table.name],
    [player, `/e/${event}`, 'Kapcsolat nélkül'],
    [player, `/e/${event}/t/${tournament.id}`, 'Kör'],
    [bar, `/l/${SLUG}`, 'Teszt Klub'],
  ] as const) {
    await page.goto(`/#${path}`);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    // The bar's tables are there too.
    if (page === bar) await expect(bar.getByRole('switch', { name: /pult/i })).toBeVisible();
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    const down = await page.evaluate(() => scrollY);
    await page.context().setOffline(true);
    await page.evaluate(again);
    await page.evaluate(again);
    // In sight, though the page is scrolled down.
    await expect(stale(page).filter({ visible: true })).toHaveCount(1);
    await expect(stale(page).first()).toHaveText(/A szerver nem elérhető\. Utolsó frissítés: \d\d:\d\d\.$/);
    await expect(stale(page).first()).toBeInViewport();
    if (down > 100) expect(await page.evaluate(() => scrollY)).toBeGreaterThan(down - 100);
    expect((await new AxeBuilder({ page }).include('header').analyze()).violations).toEqual([]);
    await page.context().setOffline(false);
    await expect(stale(page)).toHaveCount(0);
  }
});

test('what was typed stays when the connection goes and comes back', async ({ as }) => {
  const table = await seedTable(await as('admin'), 'dev-t1');
  const player = await as('jatekos');
  await player.goto(`/#/t/${table.qrToken}`);
  await player.getByRole('button', { name: 'Hibát látok' }).click();
  await player.locator('textarea[name=note]').fill('Laza a kapus rúdja');
  await player.context().setOffline(true);
  // By itself, from the page's own questions.
  await expect(stale(player)).toBeVisible({ timeout: 15_000 });
  await player.context().setOffline(false);
  await expect(stale(player)).toHaveCount(0);
  await expect(player.locator('textarea[name=note]')).toHaveValue('Laza a kapus rúdja');
});
