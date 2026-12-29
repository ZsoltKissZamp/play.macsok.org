// The admins' work: people (role, ban, log), a user's own location and its approval, a location's
// visitors, tables, staff, log and utilisation.
import type { Page } from '@playwright/test';
import type { AdminLocationRes } from '../../shared/api';
import { agree, call, expect, giveBack, LOCATION, mailedLink, newPerson, playing, seedTable, SLUG, test } from './fixtures';

const row = (admin: Page, name: string) => admin.locator('.user-card', { hasText: name });
/** Opens the dialog of one user on the admins' users tab. */
async function edit(admin: Page, name: string) {
  await row(admin, name).getByRole('button', { name: /Szerkesztés/ }).click();
  return admin.getByRole('dialog');
}

test('a user’s role and ban, and what they see of it', async ({ as }) => {
  const person = await as('guest');
  const email = await newPerson(person, 'Szerepes Szilvi');
  const main = person.locator('main');
  const admin = await as('admin');
  await admin.goto('/#/admin?tab=users');
  await admin.locator('input[name=q]').last().fill('Szerepes');
  await expect(admin.locator('.user-card')).toHaveCount(1);
  await expect(row(admin, 'Szerepes')).toContainText('Érkezett: Ismeretlen');

  let dialog = await edit(admin, 'Szerepes');
  await dialog.getByRole('button', { name: 'Bezár' }).click();
  await expect(dialog).toHaveCount(0);
  dialog = await edit(admin, 'Szerepes');
  await dialog.locator('select[name=role]').selectOption('bar');
  await expect(dialog.getByRole('button', { name: 'Mentés' })).toBeDisabled(); // which bar?
  await dialog.getByLabel('Teszt Klub').check();
  await dialog.getByRole('button', { name: 'Mentés' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(admin, 'Szerepes')).toContainText('Pultos');
  await expect(row(admin, 'Szerepes')).toContainText('Teszt Klub');
  await person.goto(`/#/bar/${SLUG}`);
  await expect(person.getByRole('button', { name: /QR beolvasása/ })).toBeVisible();

  dialog = await edit(admin, 'Szerepes');
  await dialog.locator('select[name=role]').selectOption('admin');
  // Asked over the window of the user: "no" leaves that open, as it was.
  await dialog.getByRole('button', { name: 'Mentés' }).click();
  await admin.getByRole('alertdialog').getByRole('button', { name: 'Mégse' }).click();
  await expect(dialog.locator('select[name=role]')).toHaveValue('admin');
  await dialog.getByRole('button', { name: 'Mentés' }).click();
  await agree(admin, 'Szerepes Szilvi admin lesz', 'Adminná teszem');
  await expect(dialog).toHaveCount(0);
  await person.goto('/#/admin');
  await person.reload();
  await expect(main.getByRole('link', { name: /^Felhasználók/ })).toBeVisible();

  dialog = await edit(admin, 'Szerepes');
  await dialog.locator('select[name=role]').selectOption('user');
  await dialog.getByRole('button', { name: 'Mentés' }).click();
  await expect(dialog).toHaveCount(0);
  await person.reload();
  await expect(main.locator('h1')).toHaveText('Helyszínek');
  await expect(main.getByRole('link', { name: /^Felhasználók/ })).toHaveCount(0);

  dialog = await edit(admin, 'Szerepes');
  await dialog.getByLabel('Tiltás oka').fill('Eltörte a rudat');
  await dialog.getByRole('button', { name: 'Tiltás', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(admin, 'Szerepes')).toContainText('Tiltva: Eltörte a rudat');
  await person.goto('/#/');
  await person.reload();
  await expect(person.locator('header')).toContainText('Belépés'); // logged out everywhere
  await call(person, 'POST', '/auth/login', { email, password: 'jelszo123' });
  await person.reload();
  await expect(main.locator('.alert-danger')).toBeVisible();
  await admin.locator('select[name=filter]').selectOption('banned');
  await expect(row(admin, 'Szerepes')).toHaveCount(1);

  // What happened to them, in their log.
  await row(admin, 'Szerepes').getByRole('button', { name: /Napló/ }).click();
  await expect(admin.getByRole('region', { name: 'Napló: Szerepes Szilvi' })).toContainText('Eltörte a rudat');
  await row(admin, 'Szerepes').getByRole('button', { name: /Napló/ }).click();
  await expect(admin.getByRole('region', { name: 'Napló: Szerepes Szilvi' })).toHaveCount(0);

  dialog = await edit(admin, 'Szerepes');
  await dialog.getByRole('button', { name: 'Tiltás feloldása' }).click();
  await expect(row(admin, 'Szerepes')).toHaveCount(0); // no longer among the banned
  await person.reload();
  await expect(main.locator('.alert-danger')).toHaveCount(0);
});

test('a user’s own location: asked for, refused, approved, renamed, revoked, deleted and back', async ({ as }) => {
  test.slow();
  const owner = await as('guest');
  const email = await newPerson(owner, 'Klubos Klára');
  const main = owner.locator('main');
  await owner.goto('/#/new-location');
  await expect(main.locator('.alert-warn').first()).toBeVisible(); // the email first
  await owner.goto(await mailedLink(email, 'verify'));
  await expect(main).toContainText('Az e-mail-címed megerősítve.');
  await main.getByRole('link', { name: 'Helyszínek' }).click();
  await main.getByRole('link', { name: /Saját helyszín létrehozása/ }).click();
  await main.getByLabel('Név').fill('Klára Garázsa');
  await main.getByLabel('Cím').fill('Garázs utca 1.');
  await main.getByRole('button', { name: 'Csocsó +1' }).click();
  // Foosball alone is in sight; the others are a tap away, and stay when set back to none.
  await expect(main.locator('.sport-counts').getByRole('group')).toHaveCount(1);
  await main.getByRole('button', { name: '+ További sportágak' }).click();
  await expect(main.getByRole('group', { name: 'Ping-pong' })).toBeFocused();
  await main.getByRole('button', { name: 'Ping-pong +1' }).click();
  await main.getByRole('button', { name: 'Ping-pong −1' }).click();
  await expect(main.getByRole('group', { name: 'Ping-pong' })).toBeVisible();
  await main.getByRole('button', { name: 'Létrehozás' }).click();
  await expect(main.locator('h1')).toContainText('Klára Garázsa');
  const setup = owner.url();

  // Not official: not public, no bar staff.
  await expect(main.locator('input[name=public]')).toBeDisabled();
  await main.getByLabel(/Üzenet az adminnak/).fill('Egy garázs, heti két este');
  await main.getByRole('button', { name: 'Jóváhagyás kérése' }).click();
  await expect(main).toContainText('Jóváhagyásra vár');

  const admin = await as('admin');
  await admin.goto('/#/admin?tab=locations');
  const pending = admin.locator('.card-accent', { hasText: 'Jóváhagyásra vár (1)' });
  await expect(pending).toContainText('Egy garázs, heti két este');
  await pending.getByRole('link', { name: 'Klára Garázsa' }).click();
  const box = admin.locator('.card', { has: admin.getByRole('heading', { name: 'Hivatalos jóváhagyás' }) });
  await box.getByRole('button', { name: 'Elutasítás' }).click();
  await agree(admin, 'a tulajdonos e-mailben megkapja', 'Elutasítás', 'Hiányzik a házszám');
  await expect(box).toContainText('Indoklás: Hiányzik a házszám');
  await owner.reload();
  await expect(main).toContainText('Indoklás: Hiányzik a házszám');
  await expect(main).toContainText('Újra kérheted:');
  await expect(main.getByRole('button', { name: 'Jóváhagyás kérése' })).toHaveCount(0);

  // The admin may change their mind; not public yet.
  await box.getByLabel('Legyen rögtön publikus is').uncheck();
  await box.getByRole('button', { name: 'Jóváhagyás' }).click();
  await expect(box).toContainText('Hivatalos helyszín.');
  await owner.reload();
  await main.locator('input[name=public]').click();
  await expect(main).toContainText('Mindenki látja a listában');
  const guest = await as('guest');
  await guest.goto('/#/?tab=locations');
  await expect(guest.locator('a.tile', { hasText: 'Klára Garázsa' })).toBeVisible();

  // Renamed: the admins are to look at it.
  await main.locator('input[name=name]').fill('Klára Klubja');
  await main.locator('form', { has: owner.locator('input[name=name]') }).getByRole('button', { name: 'Mentés' }).click();
  await expect(owner.locator('.toasts')).toHaveText('Mentve.');
  await expect(main.locator('h1')).toContainText('Klára Klubja');
  await admin.goto('/#/admin?tab=locations');
  await admin.locator('.card', { hasText: 'Változott hivatalos helyszínek (1)' }).getByRole('link', { name: 'Klára Klubja' }).click();
  await box.getByRole('button', { name: 'Rendben, láttam' }).click();
  await expect(box.getByRole('button', { name: 'Rendben, láttam' })).toHaveCount(0);
  await box.getByRole('button', { name: 'Hivatalos státusz visszavonása' }).click();
  await agree(admin, 'a tulajdonos e-mailben megkapja', 'Hivatalos státusz visszavonása', 'Megváltozott a neve');
  await expect(box).toContainText('Nem hivatalos');

  // Not official any more: the owner may delete it. The admin brings it back, then deletes it for good.
  await owner.goto('/#/manage'); // an old address: the locations, theirs first
  await expect(main.locator('a.tile').first()).toContainText('A saját helyszíned');
  await main.locator('a.tile').first().click();
  await expect(owner).toHaveURL(/\/l\/klara-klubja/);
  await main.getByRole('tab', { name: 'Kezelés' }).click();
  await main.getByRole('link', { name: /^Adatok/ }).click();
  await main.getByRole('button', { name: 'Helyszín törlése' }).click();
  await agree(owner, 'Biztosan törlöd: Klára Klubja?', 'Helyszín törlése');
  await expect(main.locator('h1')).toHaveText('Helyszínek');
  await expect(main.getByRole('link', { name: /Saját helyszín létrehozása/ })).toBeVisible();
  await owner.goto(setup);
  await expect(main).not.toContainText('Klára Klubja');
  await admin.goto('/#/admin?tab=locations');
  await admin.locator('summary', { hasText: 'Törölt helyszínek' }).click();
  await admin.locator('a.deleted', { hasText: 'Klára Klubja' }).click();
  await expect(admin.locator('main')).toContainText('Csak az adminok látják');
  await admin.getByRole('button', { name: 'Visszaállítás' }).click();
  await expect(admin.locator('main h1')).not.toContainText('Törölve');
  await admin.getByRole('button', { name: 'Helyszín törlése' }).click();
  await agree(admin, 'Később visszaállítható.', 'Helyszín törlése');
  await expect(admin.locator('main h1')).toContainText('Törölve');
});

test('a location’s visitors: barred from it with a reason, and let back', async ({ as }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t3');
  const person = await as('guest');
  await newPerson(person, 'Látogató Laci');
  const main = person.locator('main');
  await person.goto(`/#/t/${table.qrToken}`);
  await expect(main.locator('h1')).toHaveText(table.name);
  await admin.goto(`/#/admin/l/${SLUG}?tab=guests`);
  const panel = admin.locator('.manage-part:visible');
  await panel.locator('input[name=q]').fill('Látogató');
  const who = panel.locator('.loc-user');
  await expect(who).toHaveCount(1);
  // Not without a reason, nor with too short a one: the window stays, and says why.
  await who.getByRole('button', { name: 'Tiltás' }).click();
  const ask = admin.getByRole('alertdialog', { name: 'Tiltás' });
  await expect(ask.locator('textarea')).toBeFocused();
  await expect(ask.getByRole('button', { name: 'Tiltás' })).toBeDisabled();
  await ask.locator('textarea').fill('x');
  await ask.getByRole('button', { name: 'Tiltás' }).click();
  await expect(ask.getByRole('alert')).toContainText('legalább 3 karakter');
  await expect(who).not.toContainText('Kitiltva');
  await agree(admin, 'Miért tiltod ki Látogató Laci felhasználót', 'Tiltás', 'Hangoskodott');
  await expect(who).toContainText('Kitiltva');
  await expect(who).toContainText('Hangoskodott');
  expect((await person.request.post(`/api/t/${table.qrToken}/book`, { data: { minutes: 30, conditionOk: true } })).ok()).toBe(false);
  await admin.goto('/#/admin?tab=users');
  await panel.locator('input[name=q]').fill('Látogató');
  await expect(row(admin, 'Látogató').getByRole('link', { name: 'Kitiltva: Teszt Klub' })).toBeVisible();
  await admin.goto(`/#/admin/l/${SLUG}?tab=guests`);
  await panel.locator('input[name=q]').fill('Látogató');
  await who.getByRole('button', { name: 'Tiltás feloldása' }).click();
  await agree(admin, 'Feloldod Látogató Laci tiltását', 'Tiltás feloldása');
  await expect(who).not.toContainText('Kitiltva');
});

test('a location’s tables and their details, its staff and settings', async ({ as }) => {
  const admin = await as('admin');
  const { location } = await call<AdminLocationRes>(admin, 'POST', '/admin/locations', { name: 'Próba Terem', address: 'Próba tér 1.', public: false, sports: [{ sport: 'foosball', count: 1 }] });
  await admin.goto(`/#/admin/l/${location.id}?tab=setup`);
  const panel = admin.locator('.manage-part:visible');
  const tables = panel.locator('.grid > .card');
  const part = async (name: string) => {
    await admin.locator('.manage-back:visible').click();
    await admin.locator('.manage-nav').getByRole('link', { name: new RegExp(`^${name}`) }).click();
  };
  await panel.locator('input[name=newTable]').fill('Pingpong');
  await panel.locator('form.form-row select[name=sport]').selectOption('table_tennis');
  await panel.getByRole('button', { name: 'Asztal hozzáadása' }).click();
  await expect(tables).toHaveCount(2);
  const one = tables.first();
  // Renamed where it is; "no" leaves the name.
  await one.getByRole('button', { name: 'Átnevezés' }).click();
  await one.locator('input[name=tableName]').fill('Jobb szélső');
  await one.getByRole('button', { name: 'Mégse' }).click();
  await one.getByRole('button', { name: 'Átnevezés' }).click();
  await expect(one.locator('input[name=tableName]')).not.toHaveValue('Jobb szélső');
  await one.locator('input[name=tableName]').fill('Bal szélső');
  await one.getByRole('button', { name: 'Mentés' }).click();
  await expect(one.locator('input[name=tableName]')).toHaveCount(0);
  await expect(one).toContainText('Bal szélső');
  await one.getByRole('button', { name: 'Kikapcsolás' }).click();
  await expect(one).toContainText('Kikapcsolva');
  await one.getByRole('button', { name: 'Bekapcsolás' }).click();
  await expect(one).not.toContainText('Kikapcsolva');
  const qr = async () => (await call<AdminLocationRes>(admin, 'GET', `/admin/locations/${location.id}`)).location.tables[0].qrToken;
  const before = await qr();
  await one.getByRole('button', { name: 'Új QR-kód' }).click();
  await agree(admin, 'A régi matrica nem fog működni.', 'Új QR-kód');
  await expect.poll(qr).not.toBe(before);

  await one.getByRole('button', { name: 'Részletek' }).click();
  const form = one.locator('form.card-inset');
  const model = (await form.locator('select[name=model] option').nth(1).innerText()).trim();
  await form.locator('select[name=model]').selectOption({ label: model });
  for (const name of ['Labda', 'Ütő']) {
    await form.getByRole('button', { name: /Tétel/ }).click();
    await form.getByLabel('Megnevezés').last().fill(name);
  }
  await form.getByLabel('Db').first().fill('3');
  await form.getByRole('button', { name: 'Eltávolítás' }).last().click();
  await form.getByLabel('Megjegyzés').fill('Kicsit lejt');
  await form.getByRole('button', { name: 'Mentés' }).click();
  await expect(form).toHaveCount(0);
  await expect(one).toContainText(model);
  await expect(one).toContainText('3× Labda');
  await one.getByRole('button', { name: 'Részletek' }).click();
  // Another sport: the make does not fit it.
  await form.locator('select[name=sport]').selectOption('darts');
  await expect(form.locator('select[name=model]')).toHaveValue('');
  await form.getByRole('button', { name: 'Mégse' }).click();
  await expect(one).toContainText(model);

  await part('Munkatársak');
  const bar = panel.locator('.card', { has: admin.getByRole('heading', { name: 'Pultosok' }) });
  await expect(bar).toContainText('Ennek a helyszínnek nincs pultosa.');
  await bar.locator('input[name=barEmail]').fill('nincs-ilyen@example.com');
  await bar.getByRole('button', { name: 'Hozzáadás' }).click();
  await expect(admin.locator('main > .stack > .alert-danger, main .alert-danger').first()).toBeVisible();
  await bar.locator('input[name=barEmail]').fill('jatekos@example.com');
  await bar.getByRole('button', { name: 'Hozzáadás' }).click();
  await expect(bar.locator('li')).toContainText('Játékos');
  await bar.locator('li').getByRole('button', { name: 'Eltávolítás' }).click();
  await agree(admin, 'Elveszed Játékos pult-jogát', 'Eltávolítás');
  await expect(bar.locator('li')).toHaveCount(0);
  const managers = panel.locator('.card', { has: admin.getByRole('heading', { name: 'Helyszín-adminok' }) });
  await managers.locator('input[name=managerEmail]').fill('jatekos@example.com');
  await managers.getByRole('button', { name: 'Hozzáadás' }).click();
  await expect(managers.locator('li')).toContainText('Játékos');
  await managers.locator('li').getByRole('button', { name: 'Eltávolítás' }).click();
  await agree(admin, 'Elveszed Játékos helyszín-admin jogát?', 'Eltávolítás');
  await expect(managers.locator('li')).toHaveCount(0);

  await part('Szabályok');
  await panel.locator('input[name=confirmMin]').fill('7');
  await panel.getByRole('button', { name: 'Mentés' }).click();
  await expect.poll(async () => (await call<AdminLocationRes>(admin, 'GET', `/admin/locations/${location.id}`)).location.settings.confirmMin).toBe(7);
  await call(admin, 'POST', `/admin/locations/${location.id}/delete`);
});

test('the log and the utilisation show what was booked; where the users came from', async ({ as }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t2');
  const player = await as('user');
  await playing(player, admin, table);
  await giveBack(player, admin, table);
  await admin.goto(`/#/admin/l/${SLUG}?tab=log`);
  const panel = admin.locator('.manage-part:visible');
  await expect(panel.locator('.log li', { hasText: 'Felhasználó' }).first()).toContainText(table.name);
  await panel.getByRole('button', { name: /^Szűrés/ }).click();
  await panel.locator('select[name=tableId]').selectOption({ label: 'Asztal 3' });
  await expect(panel.locator('.log li', { hasText: 'Asztal 2' })).toHaveCount(0);
  await panel.locator('input[name=from]').fill('2020-01-01');
  await panel.locator('input[name=to]').fill('2020-01-02');
  await expect(panel).toContainText('Nincs bejegyzés.');
  await panel.getByRole('button', { name: 'Frissítés' }).click();
  // The way out of the empty list: every table, the last week.
  const week = panel.getByRole('button', { name: 'Minden asztal, az elmúlt 7 nap' });
  await week.click();
  await expect(panel.locator('.log li', { hasText: 'Felhasználó' }).first()).toContainText(table.name);
  await expect(panel.locator('select[name=tableId]')).toHaveValue('');
  await expect(week).toHaveCount(0);

  await admin.goto(`/#/admin/l/${SLUG}?tab=usage`);
  await expect(panel).toContainText('Asztalonként');
  await expect(panel.locator('.us-grid')).toBeVisible();
  await panel.getByRole('button', { name: 'Elmúlt 7 nap' }).click();
  await expect(panel.locator('li', { hasText: table.name })).toBeVisible();

  const guest = await as('guest');
  await guest.goto(`/?t=${table.qrToken}`); // the sticker was the first they saw of the app
  await expect(guest.locator('main h1')).toHaveText(table.name);
  await guest.context().setExtraHTTPHeaders({ 'x-forwarded-for': '10.3.0.2' });
  await guest.goto('/#/register');
  await guest.locator('main').getByLabel('Név').fill('Matricás Máté');
  await guest.locator('main').getByLabel('E-mail').fill(`matricas${Date.now()}@example.com`);
  await guest.locator('main').getByLabel('Jelszó').fill('jelszo123');
  for (const box of await guest.locator('.legal-checks input').all()) await box.check();
  await guest.locator('main').getByRole('button', { name: 'Regisztráció' }).click();
  await expect(guest.locator('header')).toContainText('Matricás Máté');
  await admin.goto('/#/admin?tab=signups');
  await expect(panel.locator('li', { hasText: 'Asztal QR-kódja' }).first()).toBeVisible();
  await panel.getByRole('button', { name: 'Összes' }).click();
  await expect(panel.locator('li', { hasText: 'Ismeretlen' })).toBeVisible(); // the seeded ones
  await expect(panel.getByRole('link', { name: 'Teszt Klub' })).toHaveAttribute('href', new RegExp(`/l/(${SLUG}|${LOCATION})$`));
});

test('the logs with long names: by days, the time in one line, nothing wider than the screen', async ({ as }) => {
  const admin = await as('admin');
  const day = 24 * 3_600_000;
  const noon = new Date().setHours(12, 5, 0, 0);
  const long = 'Donaudampfschifffahrtsgesellschaftskapitän';
  const entry = (at: number) => ({ at, kind: 'extend', by: 'x', byName: 'Nagykanizsai-Kovácsházi Maximilián', userName: long, tableName: 'A pult melletti nagy versenyasztal', locationName: long, data: { minutes: 30 } });
  let rows = [entry(noon), entry(noon - 60_000), entry(noon - day)];
  await admin.route(/\/events\?.*limit=/, (r) => r.fulfill({ json: rows }));
  const log = admin.locator('.log:visible');
  const fits = async () => {
    await expect(log.locator('h3')).toHaveCount(2);
    await expect(log.locator('li')).toHaveCount(3);
    await expect(log.locator('time').first()).toHaveText(/^\d\d:05$/); // the browser's time zone is not this machine's
    expect((await log.locator('time').first().boundingBox())!.height).toBeLessThan(30);
    expect(await admin.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(await log.evaluate((x) => x.scrollWidth - x.clientWidth)).toBeLessThanOrEqual(0);
  };
  for (const width of [320, 1100]) {
    await admin.setViewportSize({ width, height: 800 });
    await admin.goto('/#/admin?tab=users');
    await admin.getByRole('button', { name: /Napló/ }).first().click();
    await fits();
    await admin.goto(`/#/admin/l/${SLUG}?tab=log`);
    await fits();
  }
  // More than what is sent at once: it is said so.
  await expect(admin.locator('main')).not.toContainText('Csak a legfrissebb');
  rows = Array.from({ length: 1000 }, (_, i) => entry(noon - i * 1000));
  await admin.getByRole('button', { name: 'Frissítés' }).click();
  await expect(admin.locator('main')).toContainText('Csak a legfrissebb 1000 bejegyzés látszik.');
  await expect(log.locator('li')).toHaveCount(25);
});
