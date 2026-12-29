// An account from signing up to deleting it, with the links in the emails; feedback with a picture.
import { readFileSync } from 'node:fs';
import { agree, call, expect, mailedLink, newPerson, seedTable, SLUG, test } from './fixtures';

test('signing up: what must be accepted, the link in the email, once', async ({ as }) => {
  const page = await as('guest');
  await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': '10.3.0.1' });
  const main = page.locator('main');
  await page.goto(`/#/register?next=${encodeURIComponent(`/l/${SLUG}`)}`);
  const go = main.getByRole('button', { name: 'Regisztráció' });
  await main.getByLabel('Név').fill('Próba Panna');
  await main.getByLabel('E-mail').fill('user@example.com');
  await main.getByLabel('Jelszó').fill('jelszo123');
  await expect(go).toBeDisabled();
  for (const box of await main.locator('.legal-checks input').all()) await box.check();
  await go.click();
  await expect(main.locator('.alert-danger')).toBeVisible(); // somebody has this address
  await main.getByLabel('E-mail').fill('panna@example.com');
  await go.click();

  // Before anything else: the rules, one by one.
  await expect(main.getByRole('heading', { name: 'Használati szabályzat' })).toBeVisible();
  const accept = main.getByRole('button', { name: 'Elfogadom' });
  await expect(accept).toBeDisabled();
  for (const box of await main.locator('.rules input').all()) await box.check();
  await accept.click();
  await expect(main.locator('h1')).toContainText('Teszt Klub'); // where they were going

  // The email's link; a new one is sent when asked for.
  await expect(main).toContainText('panna@example.com');
  const first = await mailedLink('panna@example.com', 'verify');
  await main.locator('.alert-warn').getByRole('button').click();
  await expect(main.locator('.alert-warn').getByRole('button')).toHaveCount(0);
  await page.goto(first);
  await expect(main).toContainText('Az e-mail-címed megerősítve.');
  await expect(main.getByRole('link', { name: 'Folytatás' })).toHaveAttribute('href', `#/l/${SLUG}`);
  await main.getByRole('link', { name: 'Helyszínek' }).click();
  await expect(main.locator('.alert-warn')).toHaveCount(0);
  await page.goto('/?verify=rossz');
  await expect(main.locator('.alert-danger')).toHaveText('A link lejárt vagy már felhasználták.');
});

test('from the table’s QR code: the email first, then back to the table', async ({ as }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t2');
  const page = await as('guest');
  const main = page.locator('main');
  const email = await newPerson(page, 'Bori');
  await page.goto(`/#/t/${table.qrToken}`);
  // No questions that would lead nowhere, and it is said once.
  await expect(main).toContainText('erősítsd meg az e-mail-címed');
  await expect(main).toContainText(email);
  await expect(main.getByRole('button', { name: 'Igen, rendben van' })).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'Újraküldés' })).toHaveCount(1);
  await main.getByRole('button', { name: 'Megerősítettem' }).click();
  await expect(main).toContainText('Még nem látjuk a megerősítést.');

  await page.goto(await mailedLink(email, 'verify'));
  await main.getByRole('link', { name: `Vissza ide: ${table.name}` }).click();
  await expect(main.locator('h1')).toHaveText(table.name);
  await expect(main.getByRole('button', { name: 'Igen, rendben van' })).toBeVisible();
});

test('new at the table’s QR code: straight to signing up, and through the email back to the table', async ({ as }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t2');
  const page = await as('guest');
  await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': '10.3.0.3' });
  const main = page.locator('main');
  const email = `ujonc${Date.now()}@example.com`;
  await page.goto(`/?t=${table.qrToken}`);
  await expect(main).toContainText('A foglaláshoz fiók kell.');
  await main.getByRole('link', { name: 'Van fiókom' }).click();
  await expect(main.getByRole('heading', { level: 1 })).toHaveText('Belépés');
  await expect(main).toContainText(`Utána visszaviszünk ide: ${table.name}`);
  // The wrong one of the two: the other is a tap away, with the email typed already.
  await main.getByLabel('E-mail').fill(email);
  await main.getByRole('link', { name: 'Regisztráció' }).click();
  await expect(main.getByRole('heading', { level: 1 })).toHaveText('Regisztráció');
  await expect(main.getByRole('link', { name: 'Regisztráció' })).toHaveAttribute('aria-current', 'page');
  await expect(main.getByLabel('E-mail')).toHaveValue(email);
  await expect(main).toContainText(`Utána visszaviszünk ide: ${table.name}`);
  // Back is the table, not the other form.
  await page.goBack();
  await expect(main.locator('h1')).toHaveText(table.name);
  await main.getByRole('link', { name: 'Új vagyok, regisztrálok' }).click();
  await main.getByLabel('Név').fill('Újonc Ubul');
  await main.getByLabel('E-mail').fill(email);
  await main.getByLabel('Jelszó').fill('jelszo123');
  for (const box of await main.locator('.legal-checks input').all()) await box.check();
  await main.getByRole('button', { name: 'Regisztráció' }).click();
  await expect(main.getByRole('heading', { name: 'Használati szabályzat' })).toBeVisible();
  for (const box of await main.locator('.rules input').all()) await box.check();
  await main.getByRole('button', { name: 'Elfogadom' }).click();
  await expect(main.locator('h1')).toHaveText(table.name);
  await expect(main).toContainText('erősítsd meg az e-mail-címed');
  await page.goto(await mailedLink(email, 'verify'));
  await main.getByRole('link', { name: `Vissza ide: ${table.name}` }).click();
  await expect(main.getByRole('button', { name: 'Igen, rendben van' })).toBeVisible();
});

test('the header’s login leads back to the page one was on', async ({ as }) => {
  const page = await as('guest');
  await page.goto(`/#/l/${SLUG}?tab=events`);
  await page.locator('header').getByRole('link', { name: 'Belépés' }).click();
  await expect(page).toHaveURL(new RegExp(`next=${encodeURIComponent(`/l/${SLUG}?tab=events`)}$`));
  // Once more there: the same.
  await page.locator('header').getByRole('link', { name: 'Belépés' }).click();
  await expect(page).toHaveURL(new RegExp(`next=${encodeURIComponent(`/l/${SLUG}?tab=events`)}$`));
});

test('a forgotten password: a new one with the link, which works once', async ({ as }) => {
  const page = await as('guest');
  const email = await newPerson(page, 'Feledékeny Feri');
  await call(page, 'POST', '/auth/logout');
  const main = page.locator('main');
  await page.goto('/#/login');
  await main.getByRole('link', { name: 'Elfelejtett jelszó' }).click();
  // The login page has an email field too: not before it is gone.
  await expect(main.locator('h1')).toHaveText('Elfelejtett jelszó');
  await main.getByLabel('E-mail').fill(email);
  await main.getByRole('button', { name: 'Link küldése' }).click();
  await expect(main).toContainText('Ha van ilyen fiók, elküldtük a linket.');
  const link = await mailedLink(email, 'reset');
  await page.goto(link);
  await main.getByLabel('Új jelszó').fill('masik-jelszo');
  await main.getByRole('button', { name: 'Mentés' }).click();
  await expect(page.locator('header')).toContainText('Feledékeny Feri'); // logged in
  await call(page, 'POST', '/auth/logout');
  await page.goto(link);
  await page.reload();
  await main.getByLabel('Új jelszó').fill('harmadik-jelszo');
  await main.getByRole('button', { name: 'Mentés' }).click();
  await expect(main.locator('.alert-danger')).toHaveText('A link lejárt vagy már felhasználták.');
  await page.goto('/#/login?next=/profile');
  await main.getByLabel('E-mail').fill(email);
  await main.getByLabel('Jelszó').fill('jelszo123');
  await main.getByRole('button', { name: 'Belépés' }).click();
  await expect(main.locator('.alert-danger')).toHaveText('Hibás e-mail vagy jelszó.');
  await main.getByLabel('Jelszó').fill('masik-jelszo');
  await main.getByRole('button', { name: 'Belépés' }).click();
  await expect(main.getByRole('tab', { name: 'Eredményeim' })).toBeVisible();
});

test('the profile: name, picture, look, language; the data downloaded, the account deleted', async ({ as }) => {
  const page = await as('guest');
  const email = await newPerson(page, 'Távozó Tamás');
  const main = page.locator('main');
  await page.goto('/#/profile');
  // The results are first; before the first game they say what will be there, not zeros.
  await expect(main.locator('h1')).toHaveText('Távozó Tamás');
  await expect(main.getByRole('tab')).toHaveText(['Eredményeim', 'Beállítások', 'Adataid']);
  await expect(main).toContainText('Az első játékod után itt látod az eredményeidet.');
  await expect(main.locator('.stat')).toHaveCount(0);
  await main.getByRole('tab', { name: 'Beállítások' }).click();
  // A switch is saved at the tap, and says so.
  await main.getByLabel('Kérek e-mailt az eseményeimről').click();
  await expect(page.locator('.toasts')).toHaveText('Mentve.');
  await expect(page.locator('.toast')).toHaveCount(0); // a moment later it is gone
  await page.goto('/#/rules');
  await page.goto('/#/profile?tab=look'); // the look's old tab
  await expect(main.getByLabel('Kérek e-mailt az eseményeimről')).not.toBeChecked();
  await main.getByLabel('Név').fill('Távozó Tomi');
  await main.getByRole('button', { name: 'Mentés' }).click();
  await expect(page.locator('.toasts')).toHaveText('Mentve.');
  await expect(page.locator('header')).toContainText('Távozó Tomi');

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64');
  const photo = main.locator('input[type=file]').first();
  await photo.setInputFiles({ name: 'nem-kep.png', mimeType: 'image/png', buffer: Buffer.from('nem kép') });
  await expect(main.locator('.alert-danger')).toBeVisible();
  await photo.setInputFiles({ name: 'en.png', mimeType: 'image/png', buffer: png });
  await expect(page.locator('header img')).toBeVisible();
  await main.getByRole('button', { name: 'Profilkép törlése' }).click();
  await expect(page.locator('header img')).toHaveCount(0);

  await main.getByRole('radio', { name: 'Sötét' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await main.getByRole('radio', { name: 'Garlando' }).click();
  await expect(main.getByRole('radio', { name: 'Garlando' })).toBeChecked();
  await main.locator('select[name=lang]').selectOption('de');
  await expect(main.getByRole('tab', { selected: true })).toHaveText('Einstellungen');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await main.locator('select[name=lang]').selectOption('hu');

  await main.getByRole('tab', { name: 'Adataid' }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), main.getByRole('link', { name: /Adataim letöltése/ }).click()]);
  const data = readFileSync(await file.path(), 'utf8');
  expect(data).toContain(email);
  expect(data).not.toContain('passwordHash');

  await main.getByRole('button', { name: 'Fiók törlése' }).click();
  await main.getByRole('button', { name: 'Mégse' }).click();
  await main.getByRole('button', { name: 'Fiók törlése' }).click();
  await main.getByLabel('Jelszavad a megerősítéshez').fill('nem-ez-az');
  await main.getByRole('button', { name: 'Fiók törlése' }).click();
  await agree(page, 'Biztosan véglegesen törlöd a fiókodat?', 'Fiók törlése');
  await expect(main.locator('.alert-danger')).toBeVisible();
  await main.getByLabel('Jelszavad a megerősítéshez').fill('jelszo123');
  await main.getByRole('button', { name: 'Fiók törlése' }).click();
  await agree(page, 'Biztosan véglegesen törlöd a fiókodat?', 'Fiók törlése');
  await agree(page, 'A fiókodat töröltük.', 'Rendben');
  await expect(page.locator('header')).toContainText('Belépés');
  expect((await page.request.post('/api/auth/login', { data: { email, password: 'jelszo123' } })).status()).toBe(401);
});

test('feedback with a picture; the admin closes it, opens it again and deletes it', async ({ as }) => {
  const guest = await as('guest');
  await guest.goto('/#/feedback');
  await expect(guest.locator('main')).toContainText('Visszajelzéshez lépj be');
  const user = await as('user');
  const main = user.locator('main');
  await user.goto('/#/rules');
  await user.getByRole('link', { name: 'Visszajelzés' }).click();
  await main.getByRole('button', { name: 'Ötlet' }).click();
  await main.getByLabel('Üzenet').fill('Legyen biliárd is');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64');
  for (let i = 1; i <= 2; i++) {
    await main.locator('input[type=file]').first().setInputFiles({ name: 'kep.png', mimeType: 'image/png', buffer: png });
    await expect(main.locator('.fb-thumb')).toHaveCount(i);
  }
  await main.getByRole('button', { name: 'Kép eltávolítása' }).first().click();
  await expect(main.locator('.fb-thumb')).toHaveCount(1);
  await main.getByRole('button', { name: 'Küldés' }).click();
  await expect(main).toContainText('Köszönjük! Megkaptuk a visszajelzésed.');
  await main.getByRole('button', { name: 'Újabb visszajelzés' }).click();
  await expect(main.getByLabel('Üzenet')).toHaveValue('');

  const admin = await as('admin');
  await admin.goto('/#/admin?tab=feedback');
  const card = admin.locator('.fb-card', { hasText: 'Legyen biliárd is' });
  await expect(card).toContainText('Felhasználó');
  await expect(card).toContainText('/rules');
  await expect(card.locator('.fb-text ~ .gallery img, .gallery-item img').first()).toBeVisible();
  await card.getByRole('button', { name: /Kész/ }).click();
  await expect(card).toHaveCount(0);
  await admin.getByLabel('Lezártak is').check();
  await card.getByRole('button', { name: 'Újranyitás' }).click();
  await expect(card.getByRole('button', { name: /Kész/ })).toBeVisible();
  await card.getByRole('button', { name: 'Törlés' }).click();
  await agree(admin, 'Törlöd ezt a visszajelzést a képeivel együtt?', 'Törlés');
  await expect(card).toHaveCount(0);
});

test('the first visit’s notice, and the legal pages in three languages', async ({ as }) => {
  const page = await as('guest');
  await page.goto('/#/rules');
  await page.evaluate(() => localStorage.clear());
  // The fixtures mark it as seen before each page: not on this one.
  await page.addInitScript(() => localStorage.removeItem('play_notice'));
  await page.reload();
  const notice = page.getByRole('region', { name: 'Üdv a MACSOK Play-ben!' });
  // Beside it the page can be used: it takes no focus, and the end of the page is above it.
  await expect(notice).toBeVisible();
  expect(await notice.evaluate((x) => x.contains(document.activeElement))).toBe(false);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const foot = (await page.locator('footer a').last().boundingBox())!;
  expect(foot.y + foot.height).toBeLessThanOrEqual((await notice.boundingBox())!.y + 1);
  await notice.getByRole('button', { name: 'Rendben' }).click();
  await expect(notice).toHaveCount(0);
  const main = page.locator('main');
  const seen = new Set<string>();
  for (const [lang, english] of [['hu', false], ['ro', false], ['en', false], ['de', true]] as const) {
    await page.locator('footer select[name=lang]').selectOption(lang);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    for (const path of ['/terms', '/privacy']) {
      await page.goto(`/#${path}`);
      await expect(main.locator('.legal section').first()).toBeVisible();
      await expect(main.locator('.placeholder')).toHaveCount(0);
      await expect(main.locator('.legal > p.muted')).toHaveCount(english ? 1 : 0);
      if (!english) seen.add(await main.locator('h1').innerText());
    }
  }
  expect(seen.size).toBe(6);
});
