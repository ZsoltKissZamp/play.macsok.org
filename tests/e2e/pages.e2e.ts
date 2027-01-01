// Every page opens for the people it is for: no "not found", no crash, nothing wider than the phone.
import type { Page } from '@playwright/test';
import type { TournamentRes } from '../../shared/api';
import { call, expect, LOCATION, pick, SLUG, inHours, test, tournamentEvent, type Who } from './fixtures';

const PAGES: Record<Who, string[]> = {
  guest: ['/', `/l/${SLUG}`, `/l/${SLUG}?tab=events`, `/l/${SLUG}?tab=intents`, '/login', '/register', '/events', '/forgot', '/terms', '/privacy', '/rules', '/?tab=locations'],
  user: ['/', '/events?ev=past', '/events?ev=mine', '/?tab=locations', '/ranking', `/l/${SLUG}`, `/l/${SLUG}?tab=events`, `/l/${SLUG}?tab=intents`, '/new-location', '/manage', '/profile', '/feedback', '/my-events', '/me/stats', '/rules'],
  jatekos: ['/', `/l/${SLUG}`, '/me/stats'],
  pult: [
    '/bar',
    `/l/${SLUG}?tab=tables`,
    `/l/${SLUG}?tab=events`,
    `/l/${SLUG}?tab=events&ev=new`,
    `/l/${SLUG}?tab=reports`,
    `/l/${SLUG}?tab=photos`,
    `/l/${SLUG}/events/new`,
  ],
  admin: [
    '/',
    '/events',
    '/events?ev=past',
    '/events?ev=new',
    '/admin',
    '/admin?tab=locations',
    '/admin?tab=users',
    '/admin?tab=feedback',
    '/admin?tab=types',
    '/admin?tab=signups',
    `/l/${SLUG}`,
    `/l/${SLUG}?tab=manage`,
    `/l/${SLUG}?tab=setup`,
    `/l/${SLUG}?tab=usage`,
    `/l/${SLUG}?tab=reports`,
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
      test.slow(); // over thirty of them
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
  for (const [path, name, part] of [
    [`/admin/l/${SLUG}`, 'Kezelés', 'Adatok'],
    [`/admin/l/${SLUG}?tab=tables`, 'Asztalok'],
    [`/admin/l/${SLUG}?tab=log`, 'Kezelés', 'Napló'],
    [`/admin/l/${SLUG}/qr`, 'Asztalok'],
    [`/l/${SLUG}/photos`, 'Kezelés', 'Képek'],
    [`/bar/${SLUG}`, 'Asztalok'],
    [`/bar/${SLUG}?tab=reports`, 'Kezelés', 'Hibajelzések'],
    [`/bar/${SLUG}/qr`, 'Asztalok'],
  ]) {
    await page.goto(`/#${path}`);
    await expect(tab).toContainText(name);
    // A part of the management, by the address it had as a tab.
    if (part) await expect(page.locator('.manage-part:visible')).toHaveAccessibleName(new RegExp(`^${part}`));
  }
  // What were the home page's tabs.
  for (const [path, part] of [
    ['/?tab=types', 'Sportágak'],
    ['/?tab=signups', 'Regisztrációk'],
    ['/admin/users', 'Felhasználók'],
    ['/admin/feedback', 'Visszajelzések'],
  ]) {
    await page.goto(`/#${path}`);
    await expect(page).toHaveURL(/#\/admin\?tab=\w+$/);
    await expect(page.locator('.manage-part:visible')).toHaveAccessibleName(part);
  }
  await page.goto('/#/manage');
  await expect(page.locator('main h1')).toHaveText('Helyszínek');
  await page.goto(`/#/bar/${SLUG}/qr`);
  // Each table's code from its menu; printed, one sticker or all of them, and nothing else.
  await page.getByRole('tab', { name: /^Asztalok/ }).click();
  await page.evaluate(() => (window.print = () => undefined));
  await expect(page.locator('.sticker')).toHaveCount(0);
  await pick(page, 'Asztal 1', 'QR-kód és adatok');
  const code = page.getByRole('dialog', { name: 'Asztal 1' });
  await expect(code.locator('.qr')).toBeVisible();
  await code.getByRole('button', { name: /^Nyomtatás/ }).click();
  await expect(page.locator('.print-sheet .sticker')).toHaveCount(1);
  await expect(page.locator('.print-sheet')).toBeHidden(); // on the screen
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-sheet .sticker')).toBeVisible();
  await expect(page.locator('main')).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => dispatchEvent(new Event('afterprint')));
  await expect(page.locator('.print-sheet')).toHaveCount(0);
  await code.getByRole('button', { name: 'Bezár' }).click();
  await pick(page, 'Asztalok', 'Nyomtatás: QR-matricák');
  expect(await page.locator('.print-sheet .sticker').count()).toBeGreaterThan(1);
});

test('the navigation: locations, events, one’s own page, and the ranking for who is logged in', async ({ as }) => {
  const admin = await as('admin');
  const name = 'Kezdőlapi kupa';
  await tournamentEvent(admin, name, inHours(70));
  const guest = await as('guest');
  await guest.goto('/');
  const main = guest.locator('main');
  const h1 = main.locator('h1');
  const nav = guest.getByRole('navigation', { name: 'Fő navigáció' });
  const here = nav.locator('[aria-current]');
  await expect(h1).toHaveText('Helyszínek');
  await expect(main.getByRole('tab')).toHaveCount(0);
  await expect(nav.locator(':scope > *')).toHaveText(['Kezdőlap', 'Beolvasás', 'Események', 'Belépés']);
  await expect(here).toHaveText('Kezdőlap');
  // On a phone at the bottom of the screen, wherever the page is.
  const box = (await nav.boundingBox())!;
  expect(box.y + box.height).toBe(guest.viewportSize()!.height);
  await nav.getByRole('link', { name: 'Események' }).click();
  await expect(h1).toHaveText('Események');
  await expect(h1).toBeFocused();
  await expect(here).toHaveText('Események');
  await expect(main).toContainText(name);
  await expect(main.getByRole('button', { name: 'Elmúlt' })).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'Eseményeim' })).toHaveCount(0);
  await main.locator('a.tile', { hasText: name }).click();
  await expect(h1).toContainText(name);
  await expect(here).toHaveText('Események'); // an event is still among them
  await guest.locator('header .brand').click();
  await expect(h1).toHaveText('Helyszínek');
  await main.locator('a.tile:visible').first().click();
  await expect(here).toHaveText('Kezdőlap');
  await guest.locator('.back-link').click();
  await expect(h1).toHaveText('Helyszínek');
  // On a wide screen the same in the header; nowhere on the page for the TV.
  await guest.setViewportSize({ width: 1100, height: 700 });
  expect((await nav.boundingBox())!.y).toBeLessThan(40);

  const user = await as('user');
  await user.goto('/');
  await expect(user.locator('.nav-bar').getByText('Profil', { exact: true })).toBeVisible();
  await user.goto('/#/?tab=events'); // a tab of the home page before
  await expect(user).toHaveURL(/#\/events$/);
  await user.getByRole('button', { name: 'Elmúlt' }).click();
  await expect(user.locator('main')).not.toContainText(name);
  await user.goto(`/#/events/past?l=${SLUG}`); // its own page before
  await expect(user.locator('main h1')).toContainText('Teszt Klub');
  await expect(user.getByRole('button', { name: 'Elmúlt' })).toHaveAttribute('aria-pressed', 'true');
  await user.goto('/#/?tab=ranking'); // the same
  await expect(user).toHaveURL(/#\/ranking$/);
  await user.goto('/');
  await user.locator('main').getByRole('link', { name: /^Ranglista/ }).click();
  await expect(user.getByRole('heading', { name: 'Ranglista' })).toBeVisible();
  await user.getByRole('link', { name: 'Statisztikám' }).click();
  await expect(user.locator('main h1')).toBeVisible();
});

test('the admins’ page: opened from the profile or the header, with what waits there; the home page is the same for them', async ({ as }) => {
  const player = await as('jatekos');
  await call(player, 'POST', '/feedback', { kind: 'idea', text: 'Legyen darts is' });
  const admin = await as('admin');
  await admin.goto('/');
  const main = admin.locator('main');
  const nav = admin.locator('.nav-bar');
  await expect(main.locator('a.tile').first()).toBeVisible();
  await expect(main.getByRole('tab')).toHaveCount(0);
  await expect(main.getByRole('button', { name: /Új helyszín/ })).toHaveCount(0);
  // On a phone it is behind the profile, which says how much waits.
  await expect(nav.getByRole('link', { name: 'Admin', exact: true })).toBeHidden();
  await nav.getByRole('link', { name: /^Profil – .*, Admin: \d+$/ }).click();
  await main.getByRole('link', { name: /^Admin/ }).click();
  await expect(main.locator('h1')).toHaveText('Admin');
  await expect(main.locator('.manage-name')).toHaveText([/^Helyszínek/, /^Visszajelzések\d+$/, 'Felhasználók', 'Regisztrációk', /^Sportágak/]);
  await main.getByRole('link', { name: /^Visszajelzések/ }).click();
  const card = main.locator('.fb-card', { hasText: 'Legyen darts is' });
  await expect(card).toBeVisible();
  await main.getByRole('link', { name: 'Admin' }).click();
  await expect(main.getByRole('link', { name: /^Visszajelzések/ })).toBeFocused();
  // On a wide screen in the header too; the number follows what is done.
  await admin.setViewportSize({ width: 1100, height: 700 });
  const link = nav.getByRole('link', { name: /^Admin/ });
  await expect(link).toHaveAttribute('aria-current', 'page');
  const before = Number((await link.innerText()).match(/\d+/)![0]);
  await main.getByRole('link', { name: /^Visszajelzések/ }).click();
  await card.getByRole('button', { name: /Kész/ }).click();
  await expect(link).toHaveText(before > 1 ? `Admin${before - 1}` : 'Admin');
  // Not for the others.
  await expect(player.locator('.nav-bar').getByText('Admin')).toHaveCount(0);
  await player.goto('/#/admin');
  await expect(player.locator('main h1')).toHaveText('Helyszínek');
  const guest = await as('guest');
  await guest.goto('/#/admin?tab=feedback');
  await expect(guest).toHaveURL(new RegExp(`login\\?next=${encodeURIComponent('/admin?tab=feedback')}$`));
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
    await expect(page.locator('.loc-head').getByRole('switch', { name: 'Pult nyitva' })).toHaveCount(works);
    const controls = main.locator('.bar-table').getByRole('button', { name: /^További műveletek/ });
    if (works) await expect(controls.first()).toBeVisible();
    else await expect(controls).toHaveCount(0);
    return main.getByRole('tab');
  };
  // The tables first, who is coming, then the events, the reports, then the rest.
  await expect(await tabsOf('jatekos')).toHaveText(['Asztalok', /^Ki jön\?/, 'Események']);
  const bar = [/^Asztalok/, /^Ki jön\?/, 'Események', /^Hibajelzések/];
  await expect(await tabsOf('pult')).toHaveText([...bar, 'Képek']);
  // The setup's addresses open nothing for the bar: it lands on the tables.
  const pult = await as('pult');
  await pult.goto(`/#/l/${SLUG}?tab=hours`);
  await expect(pult.getByRole('tab', { name: /^Asztalok/ })).toHaveAttribute('aria-selected', 'true');
  await expect(pult.locator('.manage')).toHaveCount(0);
  // Who manages it: all the rest in one tab, a list with a word on each.
  const admin = await tabsOf('admin');
  await expect(admin).toHaveText([/^Asztalok/, /^Ki jön\?/, 'Események', /^Kezelés/]);
  await admin.last().click();
  await expect(admin.page().locator('.manage-nav a .manage-name')).toHaveText([
    /^Hibajelzések/, 'Napló', 'Látogatók', 'Kihasználtság',
    'Adatok', 'Nyitvatartás', 'Szabályok', 'Asztalok beállítása', 'Képek', 'Munkatársak', 'Funkciók',
  ]);
});

test('a location that does not exist is said so', async ({ as }) => {
  const page = await as('guest');
  await page.goto('/#/l/nincs-ilyen');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ez az oldal nem található');
  await expect(page.locator('main')).toContainText('Ilyen helyszín nincs, vagy nem nyilvános.');
  await expect(page).toHaveTitle('Ez az oldal nem található – MACSOK Play');
  await expect(page.getByRole('button', { name: 'QR-kód beolvasása' })).toBeVisible();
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

test('who says they are coming is on the list, even if the network drops right after', async ({ as }) => {
  const page = await as('user');
  await page.goto(`/#/l/${SLUG}?tab=intents`);
  await page.locator('select[name=day]').selectOption('1');
  await page.locator('input[name=time]').fill('18:00');
  // What only refreshes the header fails: nothing is wrong on the page (an error there fails the test).
  await page.route(/\/api\/me$/, (r) => r.abort());
  const dropped = page.waitForEvent('requestfailed', (r) => r.url().endsWith('/api/me'));
  await page.getByRole('button', { name: 'Jelzem' }).click();
  await dropped;
  await expect(page.locator('main')).toContainText('(te)');
  await page.getByRole('button', { name: 'Visszavonom' }).click();
  await expect(page.locator('main')).not.toContainText('(te)');
});

test('an empty list says what will be there, and leads on: by who looks at it', async ({ as }) => {
  const empty = (page: Page) => page.route(/\/api\/events(\?.*)?$/, (r) => r.fulfill({ json: [] }));
  const guest = await as('guest');
  await empty(guest);
  const box = (page: Page) => page.locator('main .empty');
  await guest.goto('/#/events');
  await expect(box(guest)).toContainText('Nincs közelgő esemény.');
  await expect(box(guest)).toContainText('Belépve a meghívásaidat');
  await box(guest).getByRole('link', { name: 'Van fiókom' }).click();
  await expect(guest).toHaveURL(/login\?next=%2Fevents/);

  // At a location: to say that one is coming, if it has that tab.
  await guest.goto(`/#/l/${SLUG}?tab=events`);
  await box(guest).getByRole('link', { name: 'Jelezd, hogy jössz' }).click();
  await expect(guest).toHaveURL(/tab=intents/);
  await guest.route(/\/api\/locations\/[^/]+$/, async (r) => {
    const res = await r.fetch({ headers: { ...r.request().headers(), 'if-none-match': '' } });
    const x = await res.json();
    x.location.features.intents = false;
    await r.fulfill({ response: res, json: x });
  });
  await guest.reload();
  await guest.goto(`/#/l/${SLUG}?tab=events`);
  await expect(box(guest)).toBeVisible();
  await expect(box(guest).getByRole('link')).toHaveCount(0);

  const player = await as('user');
  await empty(player);
  await player.goto('/#/events');
  await expect(box(player)).not.toContainText('Belépve');
  await expect(box(player).getByRole('link', { name: 'Helyszínek' })).toBeVisible();
  // One's own: to the ones ahead, but not from one empty list to another.
  await player.goto('/#/events?ev=mine');
  await expect(box(player)).toContainText('Most nincs olyan esemény, amelyre jelentkeztél.');
  await expect(box(player).getByRole('button')).toHaveCount(0);
  await player.goto('/#/events?ev=past');
  await expect(box(player)).toContainText('A lezárult események ide kerülnek');

  // Who can make one gets the form.
  const admin = await as('admin');
  await empty(admin);
  await admin.goto('/#/events');
  await box(admin).getByRole('button', { name: '+ Új esemény' }).click();
  await expect(admin).toHaveURL(/ev=new/);
});

test('one signed up for nothing is led to the events ahead', async ({ as }) => {
  const admin = await as('admin');
  const id = await tournamentEvent(admin, 'Másoké', inHours(60));
  const player = await as('user');
  await player.route(/\/api\/me$/, async (r) => {
    const res = await r.fetch({ headers: { ...r.request().headers(), 'if-none-match': '' } });
    await r.fulfill({ response: res, json: { ...(await res.json()), myEvents: [], myNow: [] } }); // nor playing at one
  });
  await player.goto('/#/events?ev=mine');
  await player.locator('main .empty').getByRole('button', { name: 'Közelgő események' }).click();
  await expect(player.locator('main')).toContainText('Másoké');
  await call(admin, 'PATCH', `/events/${id}`, { status: 'cancelled' });
});
