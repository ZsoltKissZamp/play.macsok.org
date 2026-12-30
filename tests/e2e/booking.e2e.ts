// Booking a table: the player asks, the bar approves with the code, the ball goes back.
import { agree, bookingAt, call, expect, LOCATION, playing, type SeedTable, SLUG, test } from './fixtures';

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

  await admin.goto(`/#/admin/l/${SLUG}?tab=setup`);
  const card = admin.locator('.manage-part:visible .grid > .card', { hasText: name }).last();
  await card.getByRole('button', { name: 'Kikapcsolás' }).click();
  await agree(admin, 'Most Játékos foglalása van rajta', 'Kikapcsolás');
  await expect(card).toContainText('Kikapcsolva');

  await expect(player.locator('main')).toContainText('Ezt az asztalt kikapcsolták');
  await expect(player.getByRole('button', { name: /^Hosszabbítás/ })).toHaveCount(0);
  await other.goto(`/#/t/${table.qrToken}`);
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
