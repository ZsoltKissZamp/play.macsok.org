// What a location's admin switches: the ranking, the special hours, the utilisation.
import type { Page } from '@playwright/test';
import { call, expect, LOCATION, SLUG, test } from './fixtures';

/** To a part of the management, by its list. */
const part = async (page: Page, name: string) => {
  await page.getByRole('tab', { name: /^Kezelés/ }).click();
  await page.locator('.manage-nav').getByRole('link', { name: new RegExp(`^${name}`) }).click();
};
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test('the switches of a location, and what they bring', async ({ as }) => {
  const admin = await as('admin');
  const player = await as('jatekos');
  await player.goto(`/#/l/${SLUG}?tab=tables`);
  await expect(player.locator('main h1')).toContainText('Teszt');
  await expect(player.getByRole('heading', { name: 'Ranglista' })).toHaveCount(0);

  await admin.goto(`/#/l/${SLUG}?tab=features`);
  await admin.getByLabel('Ranglista').click();
  await expect(admin.getByLabel('Ranglista')).toBeChecked();
  // The utilisation comes and goes in the management's list with its switch.
  const usage = admin.locator('.manage-nav a', { hasText: 'Kihasználtság' });
  await expect(usage).toHaveCount(1);
  await admin.getByLabel('Kihasználtság').click();
  await expect(usage).toHaveCount(0);
  await admin.getByLabel('Kihasználtság').click();
  await expect(usage).toHaveCount(1);
  await part(admin, 'Kihasználtság');
  await expect(admin.getByRole('heading', { name: 'Kihasználtság' })).toBeVisible();

  // A tab hidden: nobody sees it, the local admin neither; switched on, it is back.
  await part(admin, 'Funkciók');
  const intents = admin.locator('input[name=feat_intents]');
  await intents.click();
  await expect(admin.getByRole('tab', { name: /^Ki jön\?/ })).toHaveCount(0);
  await player.reload();
  await expect(player.getByRole('tab', { name: 'Asztalok' })).toBeVisible();
  await expect(player.getByRole('tab', { name: /^Ki jön\?/ })).toHaveCount(0);
  await intents.click();
  await expect(admin.getByRole('tab', { name: /^Ki jön\?/ })).toBeVisible();

  // The player sees the ranking; to be on it, the way is to the profile, where it is asked for.
  await player.reload();
  const ranking = player.locator('.card', { has: player.getByRole('heading', { name: 'Ranglista' }) });
  // A ranking for each type of event: the tournaments' first.
  await expect(ranking).toContainText('A „Verseny” típusú események');
  await ranking.getByLabel('Típus').selectOption({ label: 'Egyéb' });
  await expect(ranking).toContainText('Ide számítanak a foglalások visszaigazolt játékai is.');
  await ranking.getByRole('link', { name: 'Profil' }).click();
  await player.getByLabel('Szerepeljek a helyszínek ranglistáin').click();
  await expect(player.getByLabel('Szerepeljek a helyszínek ranglistáin')).toBeChecked();
  // Not to see the rankings: neither at the location nor on the home page; on them still.
  await player.getByLabel('A ranglisták mutatása').click();
  await expect(player.getByLabel('A ranglisták mutatása')).not.toBeChecked();
  await player.goto(`/#/l/${SLUG}?tab=tables`);
  await expect(player.locator('main h1')).toContainText('Teszt');
  await expect(player.getByRole('heading', { name: 'Ranglista' })).toHaveCount(0);
  await player.goto('/');
  await expect(player.locator('main a.tile').first()).toBeVisible();
  await expect(player.locator('main').getByRole('link', { name: /^Ranglista/ })).toHaveCount(0);
  await player.goto('/#/ranking');
  await expect(player.locator('main h1')).toHaveText('Helyszínek');
  await call(player, 'PATCH', '/me', { rankingShown: true });
  await player.goto(`/#/l/${SLUG}?tab=tables`);
  await player.reload();
  await expect(player.getByRole('heading', { name: 'Ranglista' })).toBeVisible();

  // A holiday: only once there are usual hours (the bar does not follow them here).
  await part(admin, 'Nyitvatartás');
  await expect(admin.getByText('Előbb add meg a szokásos nyitvatartást')).toBeVisible();
  const hours = { tz: 'Europe/Budapest', auto: false, days: Array.from({ length: 7 }, () => ({ open: 600, close: 1320 })) };
  await call(admin, 'PATCH', `/admin/locations/${LOCATION}`, { hours });
  await admin.reload();
  await admin.getByRole('button', { name: '+ Új kivétel' }).click();
  await admin.locator('input[name=hxFrom0]').fill(day(3));
  await expect(admin.locator('input[name=hxTo0]')).toHaveValue(day(3));
  await admin.locator('input[name=hxTo0]').fill(day(5));
  await admin.locator('input[name=hxNote0]').fill('Felújítás');
  await admin.locator('form', { has: admin.locator('input[name=hxFrom0]') }).getByRole('button', { name: 'Mentés' }).click();
  await player.reload();
  await expect(player.locator('.hx-list')).toContainText('Zárva · Felújítás');

  // As it was, for the other tests.
  await call(admin, 'PATCH', `/admin/locations/${LOCATION}`, { exceptions: [], features: { ranking: false } });
  await call(admin, 'PATCH', `/admin/locations/${LOCATION}`, { hours: null });
  await call(player, 'PATCH', '/me', { ranking: false, rankingShown: true });
});

test('a fault found at booking goes with a photo', async ({ as }) => {
  const admin = await as('admin');
  const { location } = await call<{ location: { tables: Array<{ id: string; qrToken: string }> } }>(admin, 'GET', `/admin/locations/${LOCATION}`);
  const qr = location.tables.find((x) => x.id === 'dev-t2')!.qrToken;
  const player = await as('user');
  await player.goto(`/#/t/${qr}`);
  await player.getByRole('button', { name: 'Hibát látok' }).click();
  await player.locator('textarea[name=note]').fill('Laza a harmadik rúd');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64');
  await player.locator('input[type=file]').first().setInputFiles({ name: 'hiba.png', mimeType: 'image/png', buffer: png });
  await expect(player.locator('.fb-thumb img')).toBeVisible();
  await player.getByRole('button', { name: /^Foglalás:/ }).first().click();
  await expect(player.locator('.ticket-pending')).toBeVisible();

  await admin.goto(`/#/bar/${SLUG}`);
  const asked = admin.locator('.card-accent li', { hasText: 'Laza a harmadik rúd' });
  await expect(asked.locator('.gallery-item img')).toBeVisible();
  await call(player, 'DELETE', `/t/${qr}/book`);
});

test('a location has a time zone of its own, changed in its details', async ({ as }) => {
  const admin = await as('admin');
  await admin.goto(`/#/l/${SLUG}?tab=details`);
  const zone = admin.locator('select[name=tz]');
  await expect(zone).toHaveValue('Europe/Budapest');
  await zone.selectOption('Europe/Bucharest');
  await admin.locator('form', { has: zone }).getByRole('button', { name: 'Mentés' }).click();
  await expect(admin.getByRole('status').filter({ hasText: 'Mentve' })).toBeVisible();
  // Its times are entered by that clock now, and the form says so.
  await admin.goto(`/#/l/${SLUG}?tab=events&ev=new`);
  await admin.locator('.ev-form input[name=name]').fill('Időzóna kupa');
  await admin.getByRole('button', { name: /Tovább/ }).click();
  await expect(admin.locator('main')).toContainText('Időzóna: Europe/Bucharest.');
  // As it was, for the other tests.
  await call(admin, 'PATCH', `/admin/locations/${LOCATION}`, { tz: 'Europe/Budapest' });
});
