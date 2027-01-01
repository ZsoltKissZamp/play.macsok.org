// The bar's screen: a request turned down, a scanned code, a lost ball, a locked table, closing.
import type { Page } from '@playwright/test';
import type { TableRes } from '../../shared/api';
import { agree, call, expect, giveBack, inHours, LOCATION, pick, playing, seedTable, SLUG, test, tournamentEvent, type SeedTable } from './fixtures';

const ask = async (player: Page, table: SeedTable, extra = {}) =>
  (await call<TableRes>(player, 'POST', `/t/${table.qrToken}/book`, { minutes: 30, conditionOk: true, ...extra })).table.mine!.pending!;
/** The table's card on the bar's screen. */
const tile = (bar: Page, name: string) => bar.locator('.bar-table', { has: bar.getByRole('heading', { name, exact: true }) });
const dialog = (bar: Page) => bar.getByRole('dialog');

test('a request turned down, with a reason and a word to the player', async ({ as }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t1');
  const player = await as('jatekos');
  await ask(player, table, { conditionOk: false, note: 'Laza a kapus rúdja' });
  await player.goto(`/#/t/${table.qrToken}`);
  const bar = await as('pult');
  await bar.goto(`/#/l/${SLUG}?tab=tables`);
  const request = bar.locator('li', { hasText: 'Játékos' });
  await expect(request).toContainText('Hibát jelzett: Laza a kapus rúdja');
  await request.getByRole('button', { name: 'Elutasítom' }).click();
  await dialog(bar).getByRole('button', { name: 'Mégse' }).click();
  await expect(dialog(bar)).toHaveCount(0);
  await request.getByRole('button', { name: 'Elutasítom' }).click();
  await expect(dialog(bar)).toContainText('Kérés elutasítása – Játékos');
  await dialog(bar).locator('select[name=reason]').selectOption({ label: 'az asztal most nem használható' });
  await dialog(bar).locator('input[name=note]').fill('Mindjárt megnézzük');
  await dialog(bar).getByRole('button', { name: 'Elutasítom' }).click();
  await expect(dialog(bar)).toHaveCount(0);
  await expect(player.locator('.alert-danger')).toHaveText('A pult elutasította a kérésed: az asztal most nem használható – Mindjárt megnézzük');
  // It is free again.
  await expect(player.getByRole('button', { name: 'Igen, rendben van' })).toBeVisible();
});

test('the player’s code, opened with a phone’s own camera: the bar approves, others are told who scans it', async ({ as }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t1');
  const player = await as('jatekos');
  const { token } = await ask(player, table);
  for (const who of ['user', 'guest'] as const) {
    const page = await as(who);
    await page.goto(`/?c=${token}`);
    await expect(page.locator('main')).toContainText('Ezt a kódot a pultos olvassa be');
    await expect(page.locator('main').getByRole('link', { name: 'Belépés' })).toHaveCount(who === 'guest' ? 1 : 0);
  }
  const bar = await as('pult');
  await bar.goto(`/?c=${token}`);
  await expect(dialog(bar)).toContainText('Foglalási kérés');
  await expect(dialog(bar)).toContainText('Játékos');
  await expect(dialog(bar)).toContainText(table.name);
  await dialog(bar).getByRole('button', { name: /Jóváhagyom/ }).click();
  await expect(dialog(bar)).toHaveCount(0);
  await expect(tile(bar, table.name)).toContainText('Játékos');
  // The code is used up.
  await bar.goto(`/?c=${token}`);
  await expect(bar.locator('main')).toContainText('Érvénytelen vagy már felhasznált kód.');
  await expect(bar.locator('main')).not.toContainText('Ezt a kódot a pultos olvassa be');
  await giveBack(player, admin, table);

  // Turned down from the same place.
  const again = await ask(player, table);
  await bar.goto(`/?c=${again.token}`);
  await dialog(bar).getByRole('button', { name: 'Elutasítom' }).click();
  await dialog(bar).getByRole('button', { name: 'Elutasítom' }).click();
  await expect(dialog(bar)).toHaveCount(0);
  await expect(tile(bar, table.name)).toContainText('Szabad');
  await expect(bar.locator('.bar-todo')).not.toContainText('Játékos');
});

test('a booking ended by the bar, its ball lost', async ({ as }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t1');
  const player = await as('user');
  await playing(player, admin, table);
  const bar = await as('pult');
  await bar.goto(`/#/bar/${SLUG}`);
  // The question starts on "no"; Escape is that too, and the focus is back where it was.
  await pick(bar, table.name, 'Foglalás lezárása');
  const question = bar.getByRole('alertdialog', { name: 'Lezárod Felhasználó foglalását?' });
  await expect(question.getByRole('button', { name: 'Mégse' })).toBeFocused();
  await bar.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(tile(bar, table.name)).toContainText('Felhasználó');
  await expect(tile(bar, table.name).locator('button[aria-haspopup]')).toBeFocused();
  // So is the browser's Back: it does not stay over another page.
  await pick(bar, table.name, 'Foglalás lezárása');
  await expect(question).toBeVisible();
  await bar.evaluate(() => (location.hash = '#/events'));
  await expect(bar.locator('main h1')).toHaveText('Események');
  await expect(question).toHaveCount(0);
  await bar.goto(`/#/bar/${SLUG}`);
  await pick(bar, table.name, 'Foglalás lezárása');
  await agree(bar, 'Lezárod Felhasználó foglalását?', 'Foglalás lezárása');
  await expect(tile(bar, table.name)).toContainText('Szabad');
  // The ball is still out: among what is to be done. Lost is not beside "back", but in its menu.
  const out = bar.locator('.bar-todo li', { hasText: 'Felhasználó' });
  await expect(out).toContainText('kint');
  await expect(out.getByRole('button', { name: 'Labda visszaadva' })).toBeVisible();
  await expect(out.getByText('Elveszett')).toHaveCount(0);
  await pick(bar, `Felhasználó, ${table.name}`, 'Elveszett');
  await agree(bar, 'Biztosan elveszettnek jelölöd', 'Elveszett');
  await expect(out).toHaveCount(0);
});

test('a table locked for half an hour, then unlocked; the bar closed and opened', async ({ as }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t1');
  const player = await as('jatekos');
  await player.goto(`/#/t/${table.qrToken}`);
  const bar = await as('pult');
  await bar.goto(`/#/bar/${SLUG}`);
  await pick(bar, table.name, /Asztal zárolása/);
  await dialog(bar).locator('select[name=reason]').selectOption({ label: 'Takarítás' });
  await dialog(bar).locator('select[name=minutes]').selectOption('30');
  await dialog(bar).locator('input[name=note]').fill('Kiömlött az ital');
  await dialog(bar).getByRole('button', { name: 'Zárolás', exact: true }).click();
  await expect(tile(bar, table.name)).toContainText(/Takarítás – Kiömlött az ital · Feloldás: \d\d:\d\d/);
  await expect(player.locator('main')).toContainText('Az asztal zárolva van');
  await expect(player.locator('main')).toContainText('Takarítás – Kiömlött az ital');
  await tile(bar, table.name).getByRole('button', { name: 'Feloldás' }).click();
  await expect(player.getByRole('button', { name: 'Igen, rendben van' })).toBeVisible();

  const open = bar.getByRole('switch', { name: 'Pult nyitva' });
  await expect(open).toBeChecked();
  await open.click();
  await agree(bar, 'Zárásnál minden futó foglalás véget ér és a sorok kiürülnek. Biztosan?', 'Pult zárása');
  await expect(open).not.toBeChecked();
  await expect(player.locator('main')).toContainText('Zárva');
  // An event ahead: closed, nobody is told that they may book until then.
  const event = await tournamentEvent(admin, 'Esti kupa', inHours(2), [table.id]);
  for (const page of [player, bar]) {
    await expect(page.locator('main')).toContainText('esemény: Esti kupa.');
    await expect(page.locator('main')).not.toContainText('Addig foglalhatsz');
  }
  // The visitors see no way to a table either.
  const guest = await as('guest');
  await guest.goto(`/#/l/${SLUG}`);
  await expect(guest.getByRole('tab', { name: 'Asztalok' })).toHaveAttribute('aria-selected', 'true');
  await expect(guest.getByRole('button', { name: /QR-kód beolvasása/ })).toHaveCount(0);
  await expect(bar.getByRole('button', { name: /QR beolvasása/ })).toHaveCount(0);
  await open.click();
  await expect(player.getByRole('button', { name: 'Igen, rendben van' })).toBeVisible();
  await expect(player.locator('main')).toContainText('Addig foglalhatsz');
  await guest.reload();
  await expect(guest.getByRole('button', { name: /QR-kód beolvasása/ })).toBeVisible();
  await call(admin, 'PATCH', `/events/${event}`, { status: 'cancelled' });
});

test('without a camera the scanner says how to go on; no right to a bar', async ({ as }) => {
  const bar = await as('pult');
  await bar.goto(`/#/bar/${SLUG}`);
  await bar.getByRole('button', { name: /QR beolvasása/ }).click();
  await expect(bar.locator('body')).toContainText('A kamera nem érhető el.');
  const player = await as('jatekos');
  await player.goto(`/#/bar/${LOCATION}`);
  await expect(player.locator('main')).toContainText('Ehhez a helyszínhez nincs pult-jogod.');
  const guest = await as('guest');
  await guest.goto(`/#/bar/${SLUG}`);
  await expect(guest.locator('main')).toContainText('Pult belépés');
});

test('on a phone the work and the three tables fit on the screen; the menus from the keyboard', async ({ as }) => {
  const admin = await as('admin');
  const [one, two] = [await seedTable(admin, 'dev-t1'), await seedTable(admin, 'dev-t2')];
  const [plays, asks] = [await as('jatekos'), await as('user')];
  await playing(plays, admin, one);
  await ask(asks, two);
  const bar = await as('pult');
  await bar.setViewportSize({ width: 390, height: 844 });
  await bar.goto(`/#/l/${SLUG}`);
  await expect(bar.locator('.bar-todo li')).toHaveCount(2);
  await expect(bar.locator('.bar-table')).toHaveCount(3);
  expect(await bar.locator('.bar-table').last().evaluate((x) => x.getBoundingClientRect().bottom + scrollY)).toBeLessThanOrEqual(844);

  const button = bar.getByRole('button', { name: `További műveletek: ${one.name}`, exact: true });
  const item = (name: string) => bar.getByRole('menuitem', { name });
  await button.focus();
  await bar.keyboard.press('Enter');
  await expect(item('Asztal zárolása')).toBeFocused();
  await bar.keyboard.press('ArrowUp');
  await expect(item('Foglalás lezárása')).toBeFocused();
  await bar.keyboard.press('Escape');
  await expect(bar.getByRole('menu')).toHaveCount(0);
  await expect(button).toBeFocused();
  await bar.keyboard.press('Enter');
  await bar.keyboard.press('Enter');
  await expect(dialog(bar)).toHaveAccessibleName(`Asztal zárolása – ${one.name}`);
  await bar.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await call(asks, 'DELETE', `/t/${two.qrToken}/book`);
  await giveBack(plays, admin, one);
});

test('a hidden location: the bar and its admin are told that players cannot book there', async ({ as }) => {
  const admin = await as('admin');
  const bar = await as('pult');
  const player = await as('jatekos');
  const table = await seedTable(admin, 'dev-t1');
  const warning = (page: Page) => page.locator('.alert-warn:visible', { hasText: 'Ez a helyszín nem publikus' });
  await bar.goto(`/#/l/${SLUG}?tab=tables`);
  await expect(tile(bar, table.name)).toBeVisible();
  await expect(warning(bar)).toHaveCount(0);

  await call(admin, 'PATCH', `/admin/locations/${LOCATION}`, { public: false });
  try {
    // What it is about: the sticker leads nowhere.
    await player.goto(`/#/t/${table.qrToken}`);
    await expect(player.locator('main')).toContainText('Ilyen asztal nincs');
    await expect(warning(bar)).toContainText('A helyszín adminja teheti publikussá.');
    await expect(warning(bar).getByRole('link')).toHaveCount(0);

    // Beside the stickers too, with the way to the switch; gone with it.
    await admin.goto(`/#/l/${SLUG}?tab=setup`);
    await expect(warning(admin)).toBeVisible();
    await admin.goto(`/#/l/${SLUG}?tab=tables`);
    await warning(admin).getByRole('link', { name: 'Láthatóság' }).click();
    await admin.locator('input[name=public]:visible').click();
    await expect(admin.locator('main')).toContainText('Mindenki látja a listában');
    await admin.goto(`/#/l/${SLUG}?tab=tables`);
    await expect(tile(admin, table.name)).toBeVisible();
    await expect(warning(admin)).toHaveCount(0);
    await expect(warning(bar)).toHaveCount(0);
  } finally {
    await call(admin, 'PATCH', `/admin/locations/${LOCATION}`, { public: true });
  }
});
