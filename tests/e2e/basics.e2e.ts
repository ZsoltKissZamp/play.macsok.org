// What every page has: a title, its top and its heading first, "not found" said plainly, windows and
// matches that can be used from the keyboard.
import type { TournamentRes } from '../../shared/api';
import { call, expect, fakeCamera, inHours, SLUG, seedTable, test, tournamentEvent } from './fixtures';

test('a page opened from another: its title, its top, its heading in focus; back where one was', async ({ as }) => {
  const page = await as('guest');
  await page.setViewportSize({ width: 360, height: 360 });
  await page.goto('/#/?tab=locations');
  await expect(page).toHaveTitle('MACSOK Play');
  const tile = page.locator('a.tile').first();
  await tile.waitFor();
  await page.evaluate(() => window.scrollTo(0, 200));
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(200);
  await tile.click();
  const h1 = page.locator('main h1');
  await expect(h1).toBeFocused();
  await expect(page).toHaveTitle(/^\S.* – MACSOK Play$/);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  // Another tab of the same page is not another page.
  const events = page.getByRole('tab', { name: 'Események' });
  await events.click();
  await expect(events).toBeFocused();
  await page.goBack();
  await expect(tile).toBeVisible();
  await expect(page).toHaveTitle('MACSOK Play');
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(200);
});

test('what is not there: said on a page of its own, with the ways on', async ({ as }) => {
  const page = await as('guest');
  for (const [path, why] of [
    ['/nincs-ilyen-cim', 'Ilyen cím nincs, vagy az oldal már megszűnt.'],
    ['/t/nincs-ilyen', 'Ilyen asztal nincs'],
    ['/l/nincs-ilyen', 'Ilyen helyszín nincs, vagy nem nyilvános.'],
    ['/e/nincs-ilyen', ''],
  ]) {
    await page.goto(`/#${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ez az oldal nem található');
    await expect(page.locator('main')).toContainText(why);
    await expect(page).toHaveTitle('Ez az oldal nem található – MACSOK Play');
    await expect(page.getByRole('button', { name: 'QR-kód beolvasása' })).toBeVisible();
  }
  await page.locator('main').getByRole('link', { name: 'Kezdőlap' }).click();
  await expect(page).toHaveURL(/#\/$/);
});

test('a hidden location is not told apart from one that does not exist', async ({ as }) => {
  const admin = await as('admin');
  const made = await call<{ location: { id: string } }>(admin, 'POST', '/admin/locations', { name: 'Rejtett próba', address: 'Titok utca 1.', isPublic: false });
  const guest = await as('guest');
  const seen: string[] = [];
  for (const id of [made.location.id, 'nincs-ilyen']) {
    await guest.goto(`/#/l/${id}`);
    await expect(guest.getByRole('heading', { level: 1 })).toHaveText('Ez az oldal nem található');
    seen.push(await guest.locator('main').innerText(), await guest.title());
  }
  expect(seen.slice(0, 2)).toEqual(seen.slice(2));
});

test('the scanner: Escape closes it, the camera stops, the button has the focus again', async ({ as }) => {
  const page = await as('guest');
  await fakeCamera(page);
  await page.goto('/#/');
  await page.evaluate(() => {
    const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => ((window as unknown as { cam: MediaStream }).cam = await ask(c));
  });
  const live = () => page.evaluate(() => (window as unknown as { cam?: MediaStream }).cam?.getTracks().filter((x) => x.readyState === 'live').length);
  const scan = page.getByRole('button', { name: /QR-kód beolvasása/ });
  await scan.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Tartsd a kamera elé az asztal QR-kódját' });
  await expect(dialog).toBeVisible();
  await expect.poll(live).toBe(1);
  // The focus does not get out of it to the page behind.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('dialog'))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect.poll(live).toBe(0);
  await expect(scan).toBeFocused();
});

test('the bar’s windows: turning down goes back or closes by itself, the code has its field first', async ({ as }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t2');
  const player = await as('user');
  const { table: asked } = await call<{ table: { mine: { pending: { token: string } } } }>(player, 'POST', `/t/${table.qrToken}/book`, { minutes: 30, conditionOk: true });
  const bar = await as('pult');
  await bar.goto(`/?c=${asked.mine.pending.token}`);
  const dialog = bar.getByRole('dialog');
  await expect(dialog).toHaveAccessibleName('Foglalási kérés');
  // To the reasons, and back to the request: the one closing does not take the other with it.
  await dialog.getByRole('button', { name: 'Elutasítom' }).click();
  await expect(dialog).toHaveAccessibleName(/^Kérés elutasítása/);
  await bar.keyboard.press('Escape');
  await expect(dialog).toHaveAccessibleName('Foglalási kérés');
  await dialog.getByRole('button', { name: 'Mégse' }).click();
  await expect(dialog).toHaveCount(0);
  await bar.locator('li', { hasText: table.name }).getByRole('button', { name: /kóddal|Kód/ }).first().click();
  await expect(dialog.locator('input[name=code]')).toBeFocused();
  await bar.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await call(player, 'DELETE', `/t/${table.qrToken}/book`);
});

test('a result entered from the keyboard alone, in the list and on the bracket; a sheet on the phone', async ({ as }) => {
  const page = await as('admin');
  const id = await tournamentEvent(page, 'Billentyűs kupa', inHours(90));
  const make = (mode: string) =>
    call<TournamentRes>(page, 'POST', `/events/${id}/tournaments`, { name: `Kupa ${mode}`, mode, formation: 'single', playerIds: ['dev-admin', 'dev-bar', 'dev-player', 'dev-user'], tableIds: ['dev-t1'] });
  const list = (await make('round_robin')).tournament.id;
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto(`/#/e/${id}/t/${list}`);
  const row = page.getByRole('button', { name: /–.*Eredmény beírása$/ }).first();
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await row.focus();
  await page.keyboard.press('Enter');
  const editor = page.locator('.editor');
  await expect(editor).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(row).toBeFocused();
  await page.keyboard.press('Enter');
  // The loser's score picked with Enter; Enter once more saves it.
  const three = editor.locator('.score-btns').first().getByRole('button', { name: '3', exact: true });
  await three.focus();
  await page.keyboard.press('Enter');
  await expect(three).toHaveAttribute('aria-pressed', 'true');
  await expect(editor).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(editor).toHaveCount(0);
  await expect(page.locator('.match .score', { hasText: '3' })).toHaveCount(1);

  await call(page, 'DELETE', `/events/${id}/tournaments/${list}`);
  const cup = (await make('elimination')).tournament.id;
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/#/e/${id}/t/${cup}?tab=bracket`);
  const box = page.locator('.bm button').first();
  await box.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: /Eredmény beírása$/ })).toBeVisible();
  // Beside the sheet: it closes, nothing is saved.
  await page.mouse.click(100, 40);
  await expect(editor).toHaveCount(0);
  await expect(box).toBeFocused();
  await page.goto(`/#/l/${SLUG}`);
  // No match left to play: the strip of the tests after this one would show it.
  await call(page, 'DELETE', `/events/${id}/tournaments/${cup}`);
});

test('while the app is on its way its header is there, in the look last used; what comes later pushes nothing away', async ({ as }) => {
  const admin = await as('admin');
  const id = await tournamentEvent(admin, 'Lassú kupa', inHours(98));
  const cup = async (...playerIds: string[]) =>
    (
      await call<{ tournament: { id: string; matches: Array<{ id: string }> } }>(admin, 'POST', `/events/${id}/tournaments`, {
        name: 'Kör', mode: 'round_robin', formation: 'single', playerIds, tableIds: ['dev-t1'], toss: { mode: 'off', decides: 'choice' },
      })
    ).tournament;
  // The first one has the table, so the viewer's match waits.
  const first = await cup('dev-bar', 'dev-player');
  const own = await cup('dev-admin', 'dev-user');
  const page = await as('user');
  await page.goto('/#/rules');
  await page.evaluate(() => localStorage.setItem('play_theme', 'dark'));

  // The app itself is still being downloaded.
  let arrive = () => {};
  const held = new Promise<void>((r) => (arrive = r));
  await page.route(/\/assets\/index-[^/]+\.js$/, async (r) => (await held, r.continue()));
  await page.reload({ waitUntil: 'commit' });
  await expect(page.locator('.brand')).toHaveText('MACSOK Play');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('main .loading')).toHaveCSS('opacity', '1');
  arrive();
  await expect(page.locator('main h1')).toBeVisible();
  await expect(page.locator('main .loading')).toHaveCount(0);

  // On the event's page the match, with all there is to do about it, comes after the rest.
  const match = page.locator('main .card-accent');
  const tabs = page.getByRole('tablist');
  const staysInPlace = async (says: string) => {
    let more = () => {};
    const later = new Promise<void>((r) => (more = r));
    const url = `**/api/events/${id}/tournaments/${own.id}*`;
    await page.route(url, async (r) => (await later, r.continue()));
    await page.goto('/#/rules');
    await page.goto(`/#/e/${id}`);
    await page.reload();
    await expect(match).toContainText('Ellenfél:');
    await expect(match).toContainText(says);
    const before = (await tabs.boundingBox())!.y;
    more();
    await expect(match).not.toContainText('Ellenfél:');
    await expect(match).toContainText(says);
    expect(Math.abs((await tabs.boundingBox())!.y - before)).toBeLessThanOrEqual(4);
    await page.unroute(url);
  };
  await staysInPlace('Várj');
  await call(admin, 'DELETE', `/events/${id}/tournaments/${first.id}`);
  await staysInPlace('Meccs indítása');
  await call(admin, 'POST', `/events/${id}/tournaments/${own.id}/start`, { matchId: own.matches[0].id });
  await staysInPlace('Eredmény beírása');
  await call(admin, 'DELETE', `/events/${id}/tournaments/${own.id}`);
});

test('a page that fails says so, and the server is told, without the address', async ({ browser }) => {
  // Not with `as`: there a failed page fails the test.
  const context = await browser.newContext();
  const page = await context.newPage();
  // An answer the page cannot draw.
  await page.route('**/api/t/titkos-kulcs-123', (r) => r.fulfill({ json: { location: { id: 'x' } } }));
  const told = page.waitForResponse('**/api/problems');
  await page.goto('/#/t/titkos-kulcs-123');
  await expect(page.locator('main').getByRole('button', { name: 'Újratöltés' })).toBeVisible();
  const answer = await told;
  expect(answer.status()).toBe(200);
  expect(answer.request().postDataJSON().text).toContain('Error');
  await context.close();
});

test('the event’s own page is downloaded only by who opens one; from its link at once, not after the rest', async ({ as }) => {
  const admin = await as('admin');
  const id = await tournamentEvent(admin, 'Külön töltött kupa', inHours(70));
  const page = await as('guest');
  const downloads: string[] = [];
  page.on('request', (r) => downloads.push(r.url()));
  const eventPage = () => downloads.filter((x) => /\/assets\/EventPage-/.test(x));
  await page.goto(`/?t=${(await seedTable(admin, 'dev-t1')).qrToken}`);
  await expect(page.locator('main h1')).toBeVisible();
  expect(eventPage()).toEqual([]);

  // Who is logged in is not known yet.
  let answer = () => {};
  const held = new Promise<void>((r) => (answer = r));
  await page.route('**/api/me', async (r) => (await held, r.continue()));
  await page.goto(`/?e=${id}`);
  await expect.poll(eventPage).toHaveLength(1);
  answer();
  await expect(page.locator('main h1')).toContainText('Külön töltött kupa');
  expect(eventPage()).toHaveLength(1);
});
