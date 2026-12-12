// Events and tournaments: made by the bar, published, edited; the wizard, and a result entered.
import { call, expect, inHours, SLUG, test, tournamentEvent } from './fixtures';

test('the bar makes an event, publishes it and changes its name', async ({ as }) => {
  const page = await as('pult');
  await page.goto(`/#/bar/${SLUG}?tab=events`);
  await page.locator('main a[href*="events/new"]').click();
  await page.locator('input[name=name]').fill('E2E kupa');
  const next = page.getByRole('button', { name: /Tovább/ });
  await next.click();
  await next.click();
  await page.getByRole('button', { name: /Létrehozás/ }).click();
  await expect(page.locator('main h1')).toContainText('E2E kupa');
  await page.getByRole('button', { name: 'Közzététel' }).click();
  await expect(page.getByRole('button', { name: 'Közzététel' })).toHaveCount(0);
  const id = page.url().match(/#\/e\/([^/?]+)/)![1];

  await page.goto(`/#/e/${id}/edit`);
  await expect(page.locator('input[name=name]')).toHaveValue('E2E kupa');
  await page.locator('input[name=name]').fill('E2E kupa 2');
  await page.getByRole('button', { name: 'Mentés' }).click();
  await expect(page.locator('main h1')).toContainText('E2E kupa 2');

  const guest = await as('guest');
  await guest.goto('/');
  await expect(guest.locator('main')).toContainText('E2E kupa 2');
});

test('a tournament from the wizard to its first result', async ({ as }) => {
  const page = await as('admin');
  const id = await tournamentEvent(page, 'Lépéses kupa', inHours(20));
  await page.goto(`/#/e/${id}/tournament/new`);
  const next = page.getByRole('button', { name: /Tovább/ });
  const on = page.locator('.step.on');
  await expect(on).toContainText('Játékosok');
  // With nobody chosen there is no going on.
  const chosen = page.locator('.people .chip.on');
  await expect(chosen).toHaveCount(4);
  while (await chosen.count()) await chosen.first().click();
  await next.click();
  await expect(on).toContainText('Játékosok');
  await expect(page.locator('main .alert-warn')).toBeVisible();
  for (const name of ['Játékos', 'Pultos', 'Felhasználó', 'Admin']) await page.locator('.people .chip', { hasText: name }).first().click();
  await next.click();
  await expect(on).toContainText('Lebonyolítás');
  await page.locator('.mode', { hasText: 'Körmérkőzés' }).first().click();
  await page.locator('input[name=doubleRound]').check();
  await next.click();
  await expect(on).toContainText('Asztalok és szabályok');
  // Twelve matches on three tables, two at a time: six turns of 8 minutes.
  const about = page.locator('main .big-text[role=status]');
  await expect(about).toHaveText('kb. 50 perc');
  await page.locator('select[name=estMatch]').selectOption('20');
  await expect(about).toHaveText('kb. 2 óra');
  // The event is three hours long: six hours would not fit.
  const late = page.locator('main .alert-warn', { hasText: 'Nem biztos, hogy belefér' });
  await expect(late).toHaveCount(0);
  await page.locator('select[name=estMatch]').selectOption('60');
  await expect(late).toBeVisible();
  await page.locator('select[name=estMatch]').selectOption('20');
  await expect(late).toHaveCount(0);
  await page.locator('input[name=name]').fill('Oda-vissza');
  // A step back and forth loses nothing.
  await page.getByRole('button', { name: /Vissza/ }).last().click();
  await expect(page.locator('input[name=doubleRound]')).toBeChecked();
  await next.click();
  await expect(page.locator('input[name=name]')).toHaveValue('Oda-vissza');
  await page.getByRole('button', { name: /Verseny indítása/ }).click();

  await expect(page.locator('main h1')).toHaveText('Oda-vissza');
  // Four players, everyone with everyone twice.
  await expect(page.locator('.match')).toHaveCount(12);
  await page.locator('.match.playing').first().click();
  await page.locator('.editor .score-btns').first().getByRole('button', { name: '3', exact: true }).click();
  await expect(page.locator('.editor .mid')).toContainText('3:7');
  await page.locator('.editor').getByRole('button', { name: 'Mentés' }).click();
  await expect(page.locator('.match .score', { hasText: '3' }).first()).toBeVisible();
  await expect(page.locator('.badge', { hasText: '11' }).first()).toBeVisible();
});

test('a half-filled form on the location’s admin page survives a look at another tab', async ({ as }) => {
  const page = await as('admin');
  await page.goto(`/#/admin/l/${SLUG}?tab=tables`);
  await page.locator('input[name=newTable]').fill('Asztal 4');
  await page.getByRole('tab').first().click();
  await expect(page.locator('input[name=newTable]')).toBeHidden();
  await page.getByRole('tab', { name: 'Asztalok' }).click();
  await expect(page.locator('input[name=newTable]')).toHaveValue('Asztal 4');
});

test('only the winner is entered, though more sets were chosen before', async ({ as }) => {
  const page = await as('admin');
  const id = await tournamentEvent(page, 'Gyors kupa', inHours(30));
  await page.goto(`/#/e/${id}/tournament/new`);
  const next = page.getByRole('button', { name: /Tovább/ });
  await next.click();
  await next.click();
  await page.locator('select[name=winningSets]').selectOption('3');
  await page.getByRole('button', { name: 'Csak győztes' }).click();
  await expect(page.locator('select[name=winningSets]')).toHaveCount(0);
  await page.getByRole('button', { name: /Verseny indítása/ }).click();
  await page.locator('.match.playing').first().click();
  await page.locator('.editor .quick-btns .btn').first().click();
  await expect(page.locator('.match .score', { hasText: '1 : 0' })).toHaveCount(1);
});

test('"My event" in the header opens it without "Back"; from a list "Back" leads to the list', async ({ as }) => {
  const admin = await as('admin');
  const player = await as('user');
  const id = await tournamentEvent(admin, 'Egyetlen kupa', inHours(90));
  // The other tests' events and running tournaments would be in the header too: only this one.
  await player.route('**/api/me', async (r) => {
    const res = await r.fetch();
    const me = (await res.json()) as { myEvents: string[] };
    await r.fulfill({ response: res, json: { ...me, myNow: [], myEvents: me.myEvents.filter((x) => x === id) } });
  });
  await player.goto('/');
  await player.getByRole('link', { name: 'Eseményem' }).click();
  await expect(player.locator('main h1')).toContainText('Egyetlen kupa');
  await expect(player.locator('.back-link')).toHaveCount(0);

  await player.goto(`/#/l/${SLUG}`);
  await player.locator('main a.card-link', { hasText: 'Egyetlen kupa' }).click();
  await expect(player.locator('.back-link')).toBeVisible();
  // Not signed up: an event like any other.
  await call(player, 'DELETE', `/events/${id}/register`);
  await player.goto(`/#/e/${id}`);
  await player.reload();
  await expect(player.locator('.back-link')).toBeVisible();
});
