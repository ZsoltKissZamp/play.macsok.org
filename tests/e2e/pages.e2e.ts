// Every page opens for the people it is for: no "not found", no crash, nothing wider than the phone.
import type { Page } from '@playwright/test';
import type { AdminLocationRes, TournamentRes } from '../../shared/api';
import { call, expect, LOCATION, SLUG, inHours, test, tournamentEvent, type Who } from './fixtures';

const PAGES: Record<Who, string[]> = {
  guest: ['/', `/l/${SLUG}`, `/l/${SLUG}?tab=events`, `/l/${SLUG}?tab=intents`, '/login', '/register', '/forgot', '/terms', '/privacy', '/rules', '/?tab=locations'],
  user: ['/', '/?ev=past', '/?tab=locations', '/?tab=ranking', `/l/${SLUG}`, `/l/${SLUG}?tab=events`, `/l/${SLUG}?tab=intents`, '/new-location', '/manage', '/profile', '/feedback', '/my-events', '/me/stats', '/rules'],
  jatekos: ['/', `/l/${SLUG}`, '/me/stats'],
  pult: [
    '/bar',
    '/?tab=tables',
    `/l/${SLUG}?tab=tables`,
    `/l/${SLUG}?tab=events`,
    `/l/${SLUG}?tab=events&ev=new`,
    `/l/${SLUG}?tab=reports`,
    `/l/${SLUG}?tab=photos`,
    `/l/${SLUG}/events/new`,
  ],
  admin: [
    '/',
    '/?tab=events',
    '/?tab=events&ev=past',
    '/?tab=events&ev=new',
    '/?tab=users',
    '/?tab=feedback',
    '/?tab=types',
    '/?tab=signups',
    `/l/${SLUG}`,
    '/?tab=tables',
    `/l/${SLUG}?tab=details`,
    `/l/${SLUG}?tab=staff`,
    `/l/${SLUG}?tab=hours`,
    `/l/${SLUG}?tab=rules`,
    `/l/${SLUG}?tab=features`,
    `/l/${SLUG}?tab=guests`,
    `/l/${SLUG}?tab=log`,
    `/l/${SLUG}?tab=photos`,
    `/l/${SLUG}/events/new`,
  ],
};

for (const who of Object.keys(PAGES) as Who[])
  test(`pages of ${who}`, async ({ as }) => {
    const page = await as(who);
    const paths = [...PAGES[who]];
    if (who === 'admin') {
      const id = await tournamentEvent(page, 'Oldalak kupa', inHours(40));
      paths.push(`/e/${id}`, `/e/${id}?tab=edit`, `/e/${id}/poster`, `/e/${id}/tournament/new`);
      for (const mode of ['elimination', 'double_elimination', 'round_robin']) {
        const made = await call<TournamentRes>(page, 'POST', `/events/${id}/tournaments`, {
          name: mode, mode, formation: 'single', playerIds: ['dev-admin', 'dev-bar', 'dev-player', 'dev-user'], tableIds: ['dev-t1'],
        });
        paths.push(`/e/${id}/t/${made.tournament.id}`);
      }
    }
    for (const path of paths)
      await test.step(path, async () => {
        await page.goto('about:blank');
        await page.goto(`/#${path}`);
        const main = page.locator('main');
        await expect(main.locator('h1, h2').first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        await expect(main).not.toContainText('Nem található');
        await expect(main).not.toContainText('Hiba történt az oldal megjelenítésekor');
        await expect(main.locator('.alert-danger')).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} is wider than the phone`).toBeLessThanOrEqual(0);
      });
  });

test('the pages that became tabs: their old addresses, and only the stickers are printed', async ({ as }) => {
  const page = await as('admin');
  const tab = page.locator('[role=tab][aria-selected=true]');
  for (const [path, name] of [
    ['/admin', 'Helyszínek'],
    ['/admin?tab=types', 'Sportágak'],
    ['/admin/users', 'Felhasználók'],
    ['/admin/feedback', 'Visszajelzések'],
    ['/manage', 'Helyszínek'],
    [`/admin/l/${SLUG}`, 'Adatok'],
    [`/admin/l/${SLUG}?tab=tables`, 'Asztalok'],
    [`/admin/l/${SLUG}?tab=log`, 'Napló'],
    [`/admin/l/${SLUG}/qr`, 'Ki jön?'],
    [`/l/${SLUG}/photos`, 'Képek'],
    [`/bar/${SLUG}`, 'Asztalok'],
    [`/bar/${SLUG}?tab=reports`, 'Hibajelzések'],
    [`/bar/${SLUG}/qr`, 'Ki jön?'],
  ]) {
    await page.goto(`/#${path}`);
    await expect(tab).toContainText(name);
  }
  // Each table's code on its card; printed, one sticker or all of them, and nothing else.
  await page.getByRole('tab', { name: /^Asztalok/ }).click();
  await expect(page.locator('.bar-table .table-qr .qr').first()).toBeVisible();
  await page.evaluate(() => (window.print = () => undefined));
  await expect(page.locator('.sticker')).toHaveCount(0);
  await page.locator('.bar-table').first().locator('.table-qr').getByRole('button', { name: /^Nyomtatás/ }).click();
  await expect(page.locator('.print-sheet .sticker')).toHaveCount(1);
  await expect(page.locator('.print-sheet')).toBeHidden(); // on the screen
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-sheet .sticker')).toBeVisible();
  await expect(page.locator('main')).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => dispatchEvent(new Event('afterprint')));
  await expect(page.locator('.print-sheet')).toHaveCount(0);
  await page.getByRole('button', { name: 'Nyomtatás: QR-matricák' }).click();
  expect(await page.locator('.print-sheet .sticker').count()).toBeGreaterThan(1);
});

test('the home page: events, locations, and the ranking for who is logged in', async ({ as }) => {
  const admin = await as('admin');
  const name = 'Kezdőlapi kupa';
  await tournamentEvent(admin, name, inHours(70));
  const guest = await as('guest');
  await guest.goto('/');
  const main = guest.locator('main');
  await expect(main.getByRole('tab')).toHaveText(['Helyszínek', 'Események']);
  await main.getByRole('tab', { name: 'Események' }).click();
  await expect(main).toContainText(name);
  await expect(main.getByRole('button', { name: 'Elmúlt' })).toHaveCount(0);
  // No "Locations" in the menu: the icon leads there.
  await expect(guest.locator('header').getByRole('link', { name: 'Helyszínek' })).toHaveCount(0);
  await guest.locator('header .brand').click();
  await expect(main.getByRole('tab', { name: 'Helyszínek' })).toHaveAttribute('aria-selected', 'true');
  await main.locator('a.tile:visible').first().click();
  await guest.locator('.back-link').click();
  await expect(main.getByRole('tab', { name: 'Helyszínek' })).toHaveAttribute('aria-selected', 'true');

  const user = await as('user');
  await user.goto('/#/?tab=events');
  await user.getByRole('button', { name: 'Elmúlt' }).click();
  await expect(user.locator('main')).not.toContainText(name);
  await user.goto(`/#/events/past?l=${SLUG}`); // its own page before
  await expect(user.locator('main h1')).toContainText('Teszt Klub');
  await expect(user.getByRole('button', { name: 'Elmúlt' })).toHaveAttribute('aria-pressed', 'true');
  await user.goto('/#/?tab=ranking');
  await expect(user.getByRole('heading', { name: 'Ranglista' })).toBeVisible();
  await user.getByRole('link', { name: 'Statisztikám' }).click();
  await expect(user.locator('main h1')).toBeVisible();
});

test('an old address with the location’s id still opens it, under its name', async ({ as }) => {
  const page = await as('guest');
  await page.goto(`/#/l/${LOCATION}`);
  await expect(page.locator('main h1')).toContainText('Teszt Klub');
  await expect(page).toHaveURL(new RegExp(`#/l/${SLUG}$`));
});

test('a location’s page: the bar’s and the setup’s tabs for who may use them, no buttons to other pages', async ({ as }) => {
  const tabsOf = async (who: Who) => {
    const page = await as(who);
    await page.goto(`/#/l/${SLUG}?tab=tables`);
    const main = page.locator('main');
    await expect(main.getByRole('tab').first()).toBeVisible();
    // The bar and the setup are here: no buttons to them, nor "Locations", "Bar" and "Admin" in the menu.
    await expect(main.getByRole('link', { name: /^(Pult|Módosítás)$/ })).toHaveCount(0);
    await expect(page.locator('header nav').getByRole('link', { name: /^(Helyszínek|Pult|Admin)$/ })).toHaveCount(0);
    // Beside the name, the bar's buttons; on the tables, their controls: for who works the bar.
    const works = who === 'jatekos' ? 0 : 1;
    await expect(page.locator('.loc-head').getByRole('button', { name: /^Pult (nyitása|zárása)$/ })).toHaveCount(works);
    const controls = main.locator('.bar-table').getByRole('button', { name: /Asztal zárolása|Feloldás/ });
    if (works) await expect(controls.first()).toBeVisible();
    else await expect(controls).toHaveCount(0);
    return main.getByRole('tab');
  };
  // Who is coming first, then the events, the tables, the reports, then the rest.
  await expect(await tabsOf('jatekos')).toHaveText([/^Ki jön\?/, 'Események', 'Asztalok']);
  const bar = [/^Ki jön\?/, 'Események', /^Asztalok/, /^Hibajelzések/];
  await expect(await tabsOf('pult')).toHaveText([...bar, 'Képek']);
  // The switches last: what is on there, which tabs are shown.
  const setup = ['Képek', 'Adatok', 'Munkatársak', 'Nyitvatartás', 'Szabályok', 'Kihasználtság', 'Látogatók', 'Napló', 'Funkciók'];
  const admin = await tabsOf('admin');
  await expect(admin).toContainText([...bar, ...setup]);
  await expect(admin.last()).toHaveText('Funkciók');
});

test('the home page’s tables: by location, for who works a bar; a new one where one sets it up', async ({ as }) => {
  const club = (page: Page) => page.locator('main .my-tables', { has: page.getByRole('link', { name: 'Teszt Klub', exact: true }) });
  const player = await as('jatekos');
  await player.goto('/');
  await expect(player.locator('main').getByRole('tab', { name: 'Asztalok' })).toHaveCount(0);
  const bar = await as('pult');
  await bar.goto('/#/?tab=tables');
  await expect(club(bar).locator('li').first()).toBeVisible();
  await expect(club(bar).locator('input[name=newTable]')).toHaveCount(0); // the bar does not set it up
  const admin = await as('admin');
  await admin.goto('/#/?tab=tables');
  await club(admin).locator('input[name=newTable]').fill('Otthoni asztal');
  await club(admin).getByRole('button', { name: 'Asztal hozzáadása' }).click();
  await expect(club(admin).locator('li', { hasText: 'Otthoni asztal' })).toBeVisible();
  // Not in the way of the other tests.
  const { location } = await call<AdminLocationRes>(admin, 'GET', `/admin/locations/${LOCATION}`);
  const made = location.tables.find((x) => x.name === 'Otthoni asztal')!;
  await call(admin, 'PATCH', `/admin/locations/${LOCATION}/tables/${made.id}`, { active: false });
  await club(admin).getByRole('link', { name: 'Teszt Klub', exact: true }).click();
  await expect(admin).toHaveURL(new RegExp(`/l/${SLUG}\\?tab=tables$`));
});

test('a location that does not exist is said so', async ({ as }) => {
  const page = await as('guest');
  await page.goto('/#/l/nincs-ilyen');
  await expect(page.locator('main')).toContainText('Nem található');
});

test('logging in on the login page', async ({ as }) => {
  const page = await as('guest');
  await page.goto('/#/login');
  await page.locator('main input[type=email]').fill('user@example.com');
  await page.locator('main input[type=password]').fill('rossz-jelszo');
  await page.locator('main form button.btn-primary').click();
  await expect(page.locator('main .alert-danger')).toBeVisible();
  await page.locator('main input[type=password]').fill('jelszo123');
  await page.locator('main form button.btn-primary').click();
  await expect(page.locator('header')).toContainText('Felhasználó');
});

test('the locations can be filtered by sport, and "Back" keeps it', async ({ as }) => {
  const admin = await as('admin');
  await call(admin, 'POST', '/admin/locations', { name: 'Pingpong Pince', address: 'Alagsor', public: true, sports: [{ sport: 'table_tennis', count: 2 }] });
  const page = await as('guest');
  await page.goto('/#/?tab=locations');
  const tiles = page.locator('main a.tile[href*="#/l/"]');
  const chip = (name: string) => page.locator('.chips .chip', { hasText: name });
  await expect(tiles).toHaveCount(2);
  await chip('Ping-pong').click();
  await expect(tiles).toHaveCount(1);
  await expect(tiles).toContainText('Pingpong Pince');
  await expect(page).toHaveURL(/sport=table_tennis/);
  await tiles.click();
  await expect(page.locator('main h1')).toContainText('Pingpong Pince');
  await page.locator('.back-link').click();
  await expect(chip('Ping-pong')).toHaveAttribute('aria-pressed', 'true');
  await expect(tiles).toHaveCount(1);
  await chip('Mind').click();
  await expect(tiles).toHaveCount(2);
});
