// Playing at the table: the game for the stats with its players and results, its tournament, and
// the queue for a table that is taken.
import type { Page } from '@playwright/test';
import { agree, call, expect, giveBack, LOCATION, playing, seedTable, test } from './fixtures';

const card = (page: Page) => page.locator('.card', { has: page.getByRole('heading', { name: 'Statisztikás játék', exact: true }) });
const games = (page: Page) => card(page).locator('li', { has: page.locator('.gm-score') });

/** The players' part of the game, opened if it is folded. */
async function players(page: Page) {
  const fold = card(page).getByRole('button', { name: /^Játékosok \(/ });
  await expect(fold).toBeVisible();
  if ((await fold.getAttribute('aria-expanded')) === 'false') await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
}

/** Enters a result; the players of both sides by name, the score of each. */
async function enter(page: Page, a: string[], sa: number, b: string[], sb: number) {
  const sides = card(page).locator('.gm-sides fieldset');
  for (const [i, who, score] of [[0, a, sa], [1, b, sb]] as const) {
    for (const [k, name] of who.entries()) {
      const select = sides.nth(i).locator('select').nth(k);
      await select.selectOption({ label: await select.locator('option', { hasText: name }).innerText() });
    }
    await sides.nth(i).locator('input').fill(String(score));
  }
  await card(page).getByRole('button', { name: 'Eredmény mentése' }).click();
}

test('a game for the stats: chosen at booking, joined, played, confirmed, disputed, taken back', async ({ as }) => {
  test.slow(); // long, and each side sees the other's step only when it asks again
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t2');
  const booker = await as('jatekos');
  await booker.goto(`/#/t/${table.qrToken}`);
  await booker.getByRole('button', { name: 'Igen, rendben van' }).click();
  await booker.getByLabel('Statisztikás játék (bekerül a statisztikába)').check();
  await booker.locator('select[name=format]').selectOption({ label: 'Egyéni (1–1)' });
  await booker.getByRole('button', { name: /^Foglalás:/ }).first().click();
  // Nothing to play with before the ball is out.
  await expect(card(booker)).toContainText('A labda átvétele után');
  await expect(card(booker).locator('.gm-sides')).toHaveCount(0);
  const code = (await booker.locator('.ticket-code').innerText()).match(/\d{4}/)![0];
  const { location } = await (await admin.request.get('/api/bar/dev-klub')).json();
  const bookingId = location.tables.find((x: { id: string }) => x.id === table.id).bookingId;
  expect((await admin.request.post(`/api/bar/dev-klub/bookings/${bookingId}/approve`, { data: { code } })).ok()).toBe(true);
  await expect(card(booker)).toContainText('Ehhez a formátumhoz legalább 2 játékos kell.');

  // Another one scans the table and joins.
  const other = await as('user');
  await other.goto(`/#/t/${table.qrToken}`);
  await expect(card(other)).toContainText('Foglaló: Játékos');
  await card(other).getByRole('button', { name: 'Beszállok' }).click();
  await expect(card(other).getByRole('button', { name: 'Kiszállok' })).toBeVisible();
  // Enough of them now: folded, with their names on it.
  await expect(card(booker).getByRole('button', { name: 'Játékosok (2) Játékos, Felhasználó' })).toHaveAttribute('aria-expanded', 'false');

  // Before the game a coin toss: the sides chosen, the server tosses, the other's open page shows the
  // same (its sides filled in too); once the result is in, it is gone.
  const sides = card(booker).locator('.gm-sides fieldset');
  for (const [i, name] of [[0, 'Játékos'], [1, 'Felhasználó']] as const) {
    const select = sides.nth(i).locator('select').first();
    await select.selectOption({ label: await select.locator('option', { hasText: name }).innerText() });
  }
  await card(booker).locator('select[name=tossDecides]').selectOption('side');
  await card(booker).getByRole('button', { name: 'Pénzfeldobás' }).click();
  const won = card(booker).locator('.toss', { hasText: 'nyerte a sorsolást: ő választ oldalt.' });
  await expect(won).toBeVisible();
  const winner = (await won.innerText()).match(/(\S.*) nyerte a sorsolást/)![1];
  expect(['Játékos', 'Felhasználó']).toContain(winner);
  await expect(card(other).locator('.toss')).toContainText(`${winner} nyerte a sorsolást: ő választ oldalt.`);

  // The other side confirms, on the table's page.
  await enter(booker, ['Játékos'], 10, ['Felhasználó'], 7);
  await expect(card(booker).locator('.toss')).toHaveCount(0);
  await expect(games(booker)).toContainText(['megerősítésre vár']);
  await expect(games(booker).getByRole('button', { name: 'Megerősítem' })).toHaveCount(0);
  await expect(card(other).getByRole('heading', { level: 3 }).first()).toHaveText('Megerősítésre váró játékok');
  await games(other).getByRole('button', { name: 'Megerősítem' }).click();
  await expect(games(other)).toContainText(['megerősítve']);
  await expect(games(booker)).toContainText(['megerősítve']);

  // It is among their results on the profile, with no zeros for the matches they have not had.
  const profile = await other.context().newPage();
  await profile.goto('/#/profile');
  await expect(profile.locator('.stat', { hasText: 'Szabad játékok' })).toContainText('1');
  for (const value of await profile.locator('.stat-value').allInnerTexts()) expect(value).not.toMatch(/^(0|–)/);
  await profile.close();

  // Or says no, on the home page.
  await enter(booker, ['Játékos'], 10, ['Felhasználó'], 0);
  await expect(games(booker)).toHaveCount(2);
  await other.goto('/#/');
  const waiting = other.locator('.card', { hasText: 'Megerősítésre váró játékok' });
  await expect(waiting).toContainText('Asztal 2');
  await waiting.getByRole('button', { name: 'Nem így volt' }).click();
  await expect(waiting).toHaveCount(0);
  await expect(games(booker).filter({ hasText: 'nem számít' })).toHaveCount(1);

  // Entered wrong: taken back. It stays in the list, but does not count.
  await enter(booker, ['Játékos'], 1, ['Felhasználó'], 2);
  await expect(games(booker)).toHaveCount(3);
  await games(booker).getByRole('button', { name: 'Visszavonás' }).first().click();
  await expect(games(booker).filter({ hasText: 'nem számít' })).toHaveCount(2);
  await expect(games(booker)).toHaveCount(3);

  // The connection is gone just after it was saved: entered again, it is still one game.
  await booker.route(/\/game$/, (r) => r.abort());
  await booker.route(/\/game\/results$/, async (r) => (await r.fetch(), await r.abort()), { times: 1 });
  await enter(booker, ['Játékos'], 9, ['Felhasználó'], 8);
  await expect(card(booker).getByRole('alert')).toContainText('Nincs kapcsolat a szerverrel');
  await expect(games(booker)).toHaveCount(3);
  await enter(booker, ['Játékos'], 9, ['Felhasználó'], 8);
  await expect(games(booker)).toHaveCount(4);
  await booker.unroute(/\/game$/);

  // One without an account: the game counts at once, as played only.
  await players(booker);
  const add = card(booker).getByLabel('Lokális játékos');
  await add.fill('Feri');
  await card(booker).getByRole('button', { name: 'Hozzáadás' }).click();
  await expect(card(booker).locator('li', { hasText: 'Feri' })).toContainText('lokális');
  await enter(booker, ['Játékos'], 4, ['Feri'], 10);
  await expect(games(booker).filter({ hasText: 'Feri' })).toContainText('számít (győzelem nélkül)');

  // DYP: four are needed, the app draws the pairs.
  await card(booker).locator('select[name=format]').selectOption({ label: 'DYP (sorsolt párok)' });
  await expect(card(booker)).toContainText('legalább 4 játékos');
  await add.fill('Mari');
  await card(booker).getByRole('button', { name: 'Hozzáadás' }).click();
  await card(booker).getByRole('button', { name: /Sorsolás/ }).click();
  const drawn = await card(booker).locator('.gm-sides select').evaluateAll((xs) => xs.map((x) => (x as HTMLSelectElement).value));
  expect(new Set(drawn).size).toBe(4);
  expect(drawn).not.toContain('');
  for (const [i, n] of ['10', '8'].entries()) await card(booker).locator('.gm-sides input').nth(i).fill(n);
  await card(booker).getByRole('button', { name: 'Eredmény mentése' }).click();
  await expect(games(booker)).toHaveCount(6);

  // Taken off by the booker; then the game is turned off, and on again.
  await card(booker).locator('li', { hasText: 'Mari' }).getByRole('button', { name: 'Eltávolítás' }).click();
  await expect(card(booker).getByRole('button', { name: /Sorsolás/ })).toHaveCount(0);
  await card(booker).getByRole('button', { name: 'Statisztikás játék kikapcsolása' }).click();
  await agree(booker, 'Kikapcsolod a statisztikás játékot?', 'Statisztikás játék kikapcsolása');
  await booker.locator('summary', { hasText: 'Statisztikás játék' }).click();
  await booker.getByRole('button', { name: 'Statisztikás játék indítása' }).click();
  await expect(card(booker)).toContainText('Ehhez a formátumhoz legalább 2 játékos kell.');
  await giveBack(booker, admin, table);
});

test('a tournament at the booking: started at the table, found again there', async ({ as }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t2');
  const booker = await as('jatekos');
  await playing(booker, admin, table, 'singles');
  await booker.goto(`/#/t/${table.qrToken}`);
  for (const name of ['Feri', 'Mari']) {
    await card(booker).getByLabel('Lokális játékos').fill(name);
    await card(booker).getByRole('button', { name: 'Hozzáadás' }).click();
    await expect(card(booker).locator('li', { hasText: name })).toBeVisible();
  }
  // Entering a result comes before a tournament.
  await expect(card(booker).getByRole('heading', { level: 3 })).toHaveText(['Új játék', 'Versenyek', /^Játékosok \(3\)/]);
  await card(booker).getByRole('button', { name: 'Verseny indítása' }).click();
  await expect(booker.locator('.people .chip.on')).toHaveCount(3);
  const next = booker.getByRole('button', { name: /Tovább/ });
  await next.click();
  await booker.getByRole('button', { name: 'Módosítom' }).click();
  await booker.locator('.mode', { hasText: 'Körmérkőzés' }).first().click();
  await next.click();
  await booker.getByRole('button', { name: /Verseny indítása/ }).click();
  await expect(booker.locator('.match')).toHaveCount(3);
  await booker.goto(`/#/t/${table.qrToken}`);
  await card(booker).locator('a[href*="/t/"]').first().click();
  await expect(booker.locator('.match')).toHaveCount(3);
  await giveBack(booker, admin, table);
});

test('one’s booking: how long is left at a glance, made longer when it can be, the end of it', async ({ as }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t3');
  const player = await as('jatekos');
  const settings = (x: object) => call(admin, 'PATCH', `/admin/locations/${LOCATION}`, { settings: x });
  await playing(player, admin, table);
  try {
    await player.goto(`/#/t/${table.qrToken}`);
    const ticket = player.locator('.ticket');
    await expect(ticket).toContainText('Még 30 perc');
    await expect(ticket.locator('.ticket-clock')).toHaveText(/^\d\d?:\d\d:\d\d$/);
    // Too early: a sentence, no buttons that do nothing.
    await expect(player.locator('main')).toContainText('Hosszabbítani');
    await expect(player.getByRole('button', { name: /Hosszabbítás/ })).toHaveCount(0);
    await settings({ extendWindowMin: 60 });
    await player.getByRole('button', { name: 'Hosszabbítás +30 perc' }).click();
    await expect(ticket).toContainText('Még 1 óra');
    // Only what still fits into the longest time.
    await settings({ maxTotalMin: 90 });
    await expect(player.getByRole('button', { name: 'Hosszabbítás +1 óra' })).toHaveCount(0);
    await player.getByRole('button', { name: 'Hosszabbítás +30 perc' }).click();
    await expect(player.locator('main')).toContainText('Elérted a leghosszabb játékidőt.');
    // The last minutes: to the second, and the ball is to be taken back.
    await player.route(`**/api/t/${table.qrToken}`, async (r) => {
      // Always the whole of it, not "as before" (304).
      const answer = await r.fetch({ headers: { ...r.request().headers(), 'if-none-match': '' } });
      const body = await answer.json();
      body.table.mine.endsAt = Date.now() + 4 * 60_000;
      await r.fulfill({ response: answer, json: body });
    });
    await expect(ticket.locator('.ticket-time')).toHaveText(/^Még [34]:\d\d$/);
    await expect(ticket).toContainText('Hamarosan lejár – vidd vissza a labdát a pulthoz!');
  } finally {
    await settings({ extendWindowMin: 10, maxTotalMin: 120 });
    await giveBack(player, admin, table);
  }
});

test('the queue: in, still here, out; then one’s turn, and the request withdrawn', async ({ as }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t3');
  const owner = await as('user');
  await playing(owner, admin, table);
  await owner.goto(`/#/t/${table.qrToken}`);
  await expect(owner.locator('main')).toContainText('Hosszabbítani');

  const player = await as('jatekos');
  await player.goto(`/#/t/${table.qrToken}`);
  await expect(player.locator('main')).toContainText('Az asztal foglalt');
  await player.getByRole('button', { name: 'Beállok a sorba' }).click();
  await expect(player.locator('main')).toContainText('Sorban állsz: 1. vagy');
  await expect(owner.locator('main')).toContainText('Valaki sorban áll – nem lehet hosszabbítani.');
  await player.getByRole('button', { name: 'Még itt vagyok' }).click();
  // The home page leads back to the table.
  await player.goto('/#/');
  // Another test's tournament may be running: then the queue is behind the button.
  const strip = player.locator('header .strip-queue, header .strip-offer');
  const more = player.locator('header .strip-more');
  await expect(player.locator('header .strip').first()).toBeVisible();
  if (await more.count()) await more.click();
  await expect(strip).toContainText('Sorban állsz: 1. vagy');
  await strip.getByRole('link').click();
  await expect(strip).toHaveCount(0); // the page itself says it
  await player.getByRole('button', { name: 'Kilépek a sorból' }).click();
  await player.getByRole('button', { name: 'Beállok a sorba' }).click();
  await expect(player.locator('main')).toContainText('Sorban állsz: 1. vagy');

  // Looking at something else when the turn comes: the strip says it there too.
  await player.goto('/#/?tab=events');
  await expect(strip).toContainText('Sorban állsz');
  await owner.getByRole('button', { name: 'Befejezem' }).click();
  await expect(owner.getByRole('alertdialog', { name: 'Biztosan befejezed?' })).toBeVisible();
  await agree(owner, 'Az asztal azonnal szabad lesz. Vidd vissza a labdát a pulthoz!', 'Befejezem');
  await expect(owner.locator('header .strip-ball')).toContainText('Vidd vissza a labdát a pulthoz!');
  await expect(strip).toContainText(/Te jössz!.*[0-2]:\d\d/, { timeout: 12_000 });
  await strip.getByRole('link').click();
  await expect(owner.locator('main')).toContainText('Az asztal a sorban állónak van felajánlva');
  await expect(player.locator('main')).toContainText('Te jössz!');
  await player.getByRole('button', { name: 'Igen, rendben van' }).click();
  await player.getByRole('button', { name: /^Foglalás:/ }).first().click();
  await expect(player.locator('.ticket-pending')).toBeVisible();
  await expect(owner.locator('main')).toContainText('Valaki épp a pultnál vár');
  await player.getByRole('button', { name: 'Visszavonom a kérést' }).click();
  await agree(player, 'Visszavonod a foglalási kérést?', 'Visszavonom a kérést');
  await expect(player.locator('main')).toContainText('Az asztal szabad');
  const { ballsOut } = await (await admin.request.get('/api/bar/dev-klub')).json();
  for (const b of ballsOut) await admin.request.post(`/api/bar/dev-klub/bookings/${b.bookingId}/ball`, { data: { ball: 'back' } });
  await expect(owner.locator('header .strip-ball')).toHaveCount(0, { timeout: 12_000 });
});
