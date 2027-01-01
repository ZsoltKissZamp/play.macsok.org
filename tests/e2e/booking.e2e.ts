// Booking a table: the player asks, the bar approves with the code, the ball goes back. And when
// something comes in between: no network, a second phone, a lost session, a double tap, a refresh.
import type { Page } from '@playwright/test';
import { agree, bookingAt, call, expect, giveBack, LOCATION, mailedLink, newPerson, playing, seedTable, type SeedTable, SLUG, test } from './fixtures';

/** The table's page, up to the choice of the length; the first length's button. */
async function readyToBook(page: Page, table: SeedTable) {
  await page.goto(`/#/t/${table.qrToken}`);
  await page.getByRole('button', { name: 'Igen, rendben van' }).click();
  return page.getByRole('button', { name: /^Foglalás:/ }).first();
}

test('a booking from the QR code to the returned ball', async ({ as }) => {
  const admin = await as('admin');
  const { location } = await call<{ location: { tables: Array<{ id: string; name: string; qrToken: string }> } }>(admin, 'GET', `/admin/locations/${LOCATION}`);
  const table = location.tables.find((x) => x.id === 'dev-t1')!;

  const player = await as('jatekos');
  // The address on the table's sticker.
  await player.goto(`/?t=${table.qrToken}`);
  await expect(player.locator('main h1')).toHaveText(table.name);
  await player.getByRole('button', { name: 'Igen, rendben van' }).click();
  await player.getByRole('button', { name: /^Foglalás:/ }).first().click();
  await expect(player.locator('.ticket-pending')).toBeVisible();
  // On the other pages the strip says how it stands, there too as soon as the bar approves.
  const elsewhere = await player.context().newPage();
  await elsewhere.goto('/#/');
  await expect(elsewhere.locator('header .strip')).toContainText('jóváhagyásra vár a pultnál');
  const code = (await player.locator('.ticket-code').innerText()).match(/\d{4}/)![0];

  const bar = await as('pult');
  await bar.goto(`/#/bar/${SLUG}`);
  await bar.getByRole('button', { name: 'Jóváhagyás kóddal' }).click();
  // A wrong code is refused.
  await bar.locator('input[name=code]').fill(code === '1234' ? '4321' : '1234');
  await bar.getByRole('button', { name: /Jóváhagyom/ }).click();
  await expect(bar.locator('.modal .alert-danger')).toBeVisible();
  await bar.locator('input[name=code]').fill(code);
  await bar.getByRole('button', { name: /Jóváhagyom/ }).click();
  await expect(bar.locator('.modal')).toHaveCount(0);

  await expect(player.locator('.ticket-ball')).toContainText('Játékos');
  await expect(elsewhere.locator('header .strip-running')).toContainText(table.name, { timeout: 12_000 });
  await elsewhere.close();

  // Somebody else sees it taken.
  const other = await as('user');
  await other.goto(`/#/t/${table.qrToken}`);
  await expect(other.locator('main')).not.toContainText('Az asztal szabad');
  await expect(other.getByRole('button', { name: /^Foglalás:/ })).toHaveCount(0);

  await bar.getByRole('button', { name: /Labda visszaadva/ }).click();
  await expect(player.locator('.ticket-ball')).toHaveCount(0);
  // The ball is back, the booking still runs: not in the way of the other tests.
  await call(player, 'POST', `/t/${table.qrToken}/end`);
});

test('at a darts board the texts are about the equipment, not a ball', async ({ as }) => {
  const admin = await as('admin');
  const name = 'Darts próba';
  const { location } = await call<{ location: { tables: Array<{ id: string; name: string; qrToken: string }> } }>(admin, 'POST', `/admin/locations/${LOCATION}/tables`, { name, sport: 'darts' });
  // The last one: a retry finds the first try's, switched off.
  const table = location.tables.filter((x) => x.name === name).at(-1)!;
  const player = await as('user');
  await player.goto(`/#/t/${table.qrToken}`);
  await player.getByRole('button', { name: 'Igen, rendben van' }).click();
  await player.getByRole('button', { name: /^Foglalás:/ }).first().click();
  await expect(player.locator('main')).toContainText('megkapod a felszerelést');
  const code = (await player.locator('.ticket-code').innerText()).match(/\d{4}/)![0];

  const bar = await as('pult');
  await bar.goto(`/#/bar/${SLUG}`);
  await bar.getByRole('button', { name: 'Jóváhagyás kóddal' }).click();
  await bar.locator('input[name=code]').fill(code);
  await bar.getByRole('button', { name: 'Jóváhagyom – felszerelés kiadva' }).click();
  await expect(player.locator('.ticket-ball')).toContainText('Nálad a felszerelés');
  await expect(player.locator('main')).not.toContainText(/labd/i);
  // Among what is to be done: the gear out, to take back.
  const out = bar.locator('.bar-todo li', { hasText: name });
  await expect(out).toBeVisible();
  await out.getByRole('button', { name: 'Felszerelés visszaadva' }).click();
  await expect(player.locator('.ticket-ball')).toHaveCount(0);
  // Not in the way of the other tests.
  await player.request.post(`/api/t/${table.qrToken}/end`, { data: {} });
  await call(admin, 'PATCH', `/admin/locations/${LOCATION}/tables/${table.id}`, { active: false });
});

test('a table switched off while somebody plays: the admin is told, the player finishes, nobody else gets in', async ({ as }) => {
  const [admin, player, other] = [await as('admin'), await as('jatekos'), await as('user')];
  const name = 'Kikapcsolt próba';
  const { location } = await call<{ location: { tables: SeedTable[] } }>(admin, 'POST', `/admin/locations/${LOCATION}/tables`, { name });
  const table = location.tables.filter((x) => x.name === name).at(-1)!;
  await playing(player, admin, table);
  await player.goto(`/#/t/${table.qrToken}`);
  await expect(player.locator('.ticket')).toBeVisible();
  await other.goto(`/#/t/${table.qrToken}`);
  await other.getByRole('button', { name: 'Beállok a sorba' }).click();
  await expect(other.getByRole('button', { name: 'Kilépek a sorból' })).toBeVisible();

  await admin.goto(`/#/admin/l/${SLUG}?tab=setup`);
  const card = admin.locator('.manage-part:visible .grid > .card', { hasText: name }).last();
  await card.getByRole('button', { name: 'Kikapcsolás' }).click();
  await agree(admin, 'Most Játékos foglalása van rajta', 'Kikapcsolás');
  await expect(card).toContainText('Kikapcsolva');

  await expect(player.locator('main')).toContainText('Ezt az asztalt kikapcsolták');
  await expect(player.getByRole('button', { name: /^Hosszabbítás/ })).toHaveCount(0);
  // Who waited for it is told, and can go; then they are like anybody else.
  await expect(other.locator('main')).toContainText('Ezt az asztalt kikapcsolták');
  await expect(other.getByRole('button', { name: 'Még itt vagyok' })).toHaveCount(0);
  await other.getByRole('button', { name: 'Kilépek a sorból' }).click();
  await expect(other.locator('main')).toContainText('Ilyen asztal nincs');

  const id = await bookingAt(admin, table);
  await player.getByRole('button', { name: 'Befejezem' }).click();
  await player.getByRole('alertdialog').getByRole('button', { name: 'Befejezem' }).click();
  await expect(player.locator('.ticket')).toHaveCount(0);
  await expect(player.locator('main')).toContainText('Ezt az asztalt kikapcsolták');
  await expect(player.getByRole('button', { name: /^Foglalás:/ })).toHaveCount(0);
  await call(admin, 'POST', `/bar/${LOCATION}/bookings/${id}/ball`, { ball: 'back' });
  await expect(player.locator('main')).toContainText('Ilyen asztal nincs');
});

test('the network goes before the bar approves: the code stays to be shown, and the booking is there when it is back', async ({ as }) => {
  const [admin, player] = [await as('admin'), await as('jatekos')];
  const table = await seedTable(admin, 'dev-t1');
  await (await readyToBook(player, table)).click();
  await expect(player.locator('.ticket-pending')).toBeVisible();
  const code = (await player.locator('.ticket-code').innerText()).match(/\d{4}/)![0];

  await player.context().setOffline(true);
  await call(admin, 'POST', `/bar/${LOCATION}/bookings/${await bookingAt(admin, table)}/approve`, { code });
  // Looked at again, twice: one lost question is not talked about.
  for (let i = 0; i < 2; i++) await player.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(player.locator('header .strip-stale')).toBeVisible();
  await expect(player.locator('.ticket-code')).toContainText(code);

  await player.context().setOffline(false);
  await expect(player.locator('.ticket-ball')).toBeVisible();
  await expect(player.locator('.ticket-pending')).toHaveCount(0);
  await giveBack(player, admin, table);
});

test('two phones with one account: both show the one request, and it is withdrawn on both', async ({ as }) => {
  const [admin, first, second] = [await as('admin'), await as('jatekos'), await as('jatekos')];
  const [table, another] = [await seedTable(admin, 'dev-t1'), await seedTable(admin, 'dev-t2')];
  const bookAnother = await readyToBook(second, another);
  await (await readyToBook(first, table)).click();
  const code = await first.locator('.ticket-code').innerText();

  await bookAnother.click();
  await expect(second.locator('main .alert-danger')).toHaveText('Már van futó foglalásod.');
  await second.goto(`/#/t/${table.qrToken}`);
  await expect(second.locator('.ticket-code')).toHaveText(code);

  await second.getByRole('button', { name: 'Visszavonom a kérést' }).click();
  await second.getByRole('alertdialog').getByRole('button', { name: 'Visszavonom a kérést' }).click();
  await expect(second.locator('.ticket-pending')).toHaveCount(0);
  await expect(first.locator('.ticket-pending')).toHaveCount(0);
});

test('the password changed on another phone: booking says that a login is needed, and offers it', async ({ as }) => {
  const [admin, player, another] = [await as('admin'), await as('guest'), await as('guest')];
  const email = await newPerson(player, 'Kiléptetett Kata');
  await player.goto(await mailedLink(email, 'verify'));
  await expect(player.locator('header')).toContainText('Kiléptetett Kata');
  const book = await readyToBook(player, await seedTable(admin, 'dev-t1'));

  await call(another, 'POST', '/auth/forgot', { email });
  const token = new URL(await mailedLink(email, 'reset')).searchParams.get('reset');
  await call(another, 'POST', '/auth/reset', { token, password: 'masik-jelszo' });

  await book.click();
  await expect(player.locator('main .alert-danger')).toHaveText('Ehhez be kell lépned.');
  await expect(player.locator('main').getByRole('link', { name: 'Van fiókom' })).toBeVisible();
  await expect(player.locator('header')).not.toContainText('Kiléptetett Kata');
});

test('a double tap asks for the table once', async ({ as }) => {
  const table = await seedTable(await as('admin'), 'dev-t1');
  const player = await as('jatekos');
  const book = await readyToBook(player, table);
  let asked = 0;
  player.on('request', (r) => void (r.url().endsWith('/book') && asked++));
  await book.dblclick();
  await expect(player.locator('.ticket-pending')).toBeVisible();
  await expect(player.locator('main .alert-danger')).toHaveCount(0);
  expect(asked).toBe(1);
  await call(player, 'DELETE', `/t/${table.qrToken}/book`);
});

test('the page loaded again while the request is on its way: it is there, once', async ({ as }) => {
  const table = await seedTable(await as('admin'), 'dev-t1');
  const player = await as('jatekos');
  const book = await readyToBook(player, table);
  let made = () => {};
  const booked = new Promise<void>((ok) => (made = ok));
  // The server has it, the page does not know yet.
  await player.route('**/book', async (r) => (await r.fetch(), made()), { times: 1 });
  await book.click();
  await booked;
  await expect(player.locator('.ticket-pending')).toHaveCount(0);
  await player.reload();
  await expect(player.locator('.ticket-pending')).toBeVisible();
  await expect(player.getByRole('button', { name: /^Foglalás:/ })).toHaveCount(0);
  await call(player, 'DELETE', `/t/${table.qrToken}/book`);
});
