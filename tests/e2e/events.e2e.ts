// Events and tournaments: made by the bar, published, edited; the wizard, and a result entered.
import type { Page } from '@playwright/test';
import type { PlayEventRes, TournamentRes } from '../../shared/api';
import { agree, call, expect, giveBack, inHours, LOCATION, pick, playing, type SeedTable, SLUG, test, tournamentEvent, type Who } from './fixtures';

test('the bar makes an event, publishes it and changes its name', async ({ as }) => {
  const page = await as('pult');
  await page.goto(`/#/bar/${SLUG}?tab=events`);
  await page.locator('.chips').getByRole('button', { name: 'Új esemény' }).click();
  await page.locator('input[name=name]').fill('E2E kupa');
  const next = page.getByRole('button', { name: /Tovább/ });
  await next.click();
  await next.click();
  await page.getByRole('button', { name: /Létrehozás/ }).click();
  await expect(page.locator('main h1')).toContainText('E2E kupa');
  await page.getByRole('button', { name: 'Közzététel' }).click();
  await expect(page.getByRole('button', { name: 'Közzététel' })).toHaveCount(0);
  const id = page.url().match(/#\/e\/([^/?]+)/)![1];

  // Changed from the organizer's tab; a look elsewhere loses nothing typed, and Back is that tab.
  await page.getByRole('link', { name: 'Szerkesztés' }).click();
  await page.locator('input[name=name]').fill('Félkész');
  await page.getByRole('tab', { name: 'Adatok' }).click();
  await page.getByRole('tab', { name: 'Szervezés' }).click();
  await page.getByRole('link', { name: 'Szerkesztés' }).click();
  await expect(page.locator('input[name=name]')).toHaveValue('Félkész');
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Szerkesztés' })).toBeFocused();
  await page.reload();
  await page.getByRole('link', { name: 'Szerkesztés' }).click();
  await expect(page.locator('input[name=name]')).toHaveValue('E2E kupa');
  await page.locator('input[name=name]').fill('E2E kupa 2');
  await page.getByRole('button', { name: 'Mentés' }).click();
  await expect(page.locator('main h1')).toContainText('E2E kupa 2');
  await expect(page.getByRole('tab', { name: 'Adatok' })).toHaveAttribute('aria-selected', 'true');
  await page.goto(`/#/e/${id}/edit`); // its own page before
  await expect(page.locator('input[name=name]')).toHaveValue('E2E kupa 2');

  const guest = await as('guest');
  await guest.goto('/#/?tab=events');
  await expect(guest.locator('main')).toContainText('E2E kupa 2');
});

test('the type of the event says where its matches count; a practice may be left out of the statistics', async ({ as }) => {
  const page = await as('pult');
  await page.goto(`/#/bar/${SLUG}?tab=events`);
  await page.locator('.chips').getByRole('button', { name: 'Új esemény' }).click();
  const type = page.locator('select[name=type]');
  await expect(page.getByText('A meccsek ebbe a ranglistába számítanak: Verseny.')).toBeVisible();
  await expect(page.locator('input[name=inStats]')).toHaveCount(0);
  await expect(type.locator('option')).toHaveText(['Verseny', 'Klubest', 'Gyakorlás', 'Zártkörű', 'Egyéb']); // a league round is an admin's
  await type.selectOption('practice');
  await page.locator('input[name=inStats]').uncheck();
  await expect(page.getByText('A meccsek nem számítanak a statisztikába.')).toBeVisible();
  await page.locator('input[name=name]').fill('Edzés');
  const next = page.getByRole('button', { name: /Tovább/ });
  await next.click();
  await next.click();
  await page.getByRole('button', { name: /Létrehozás/ }).click();
  await expect(page.locator('main h1')).toContainText('Edzés');
  await expect(page.locator('main')).toContainText('Gyakorlás');
  await page.getByRole('tab', { name: 'Adatok' }).click();
  await expect(page.locator('main')).toContainText('A meccsek nem számítanak a statisztikába.');

  const admin = await as('admin');
  await admin.goto(`/#/bar/${SLUG}?tab=events`);
  await admin.locator('.chips').getByRole('button', { name: 'Új esemény' }).click();
  await admin.locator('select[name=type]').selectOption('league');
  await expect(admin.getByText('A meccsek csak a játékosok saját statisztikájába számítanak, ranglistába nem.')).toBeVisible();
});

test('the fields beside each other stay in line when one of them has a mistake', async ({ as }) => {
  const page = await as('pult');
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto(`/#/l/${SLUG}?tab=events&ev=new`);
  await page.getByRole('button', { name: /Tovább/ }).click();
  await expect(page.locator('#err-name')).toBeVisible();
  const [type, name] = [(await page.locator('select[name=type]').boundingBox())!, (await page.locator('input[name=name]').boundingBox())!];
  expect(name.x).toBeGreaterThan(type.x + type.width);
  expect(Math.abs(name.y - type.y)).toBeLessThanOrEqual(1);
});

test('a new event half filled in is still there after a reload, until it is created or started over', async ({ as }) => {
  const page = await as('pult');
  const main = page.locator('main');
  const name = page.locator('input[name=name]');
  const next = page.getByRole('button', { name: /Tovább/ });
  const resumed = main.getByText('Onnan folytatod, ahol abbahagytad.');
  const open = `/#/l/${SLUG}?tab=events&ev=new`;
  await page.goto(open);
  await expect(name).toHaveValue('');
  // Only looked at: nothing to go on with.
  await page.reload();
  await expect(name).toHaveValue('');
  await expect(resumed).toHaveCount(0);

  await name.fill('Félbehagyott kupa');
  await page.locator('textarea[name=description]').fill('Hosszú leírás');
  await next.click();
  await page.locator('input[name=startsAt]').fill('2027-07-10T18:00');
  await page.reload();
  await expect(resumed).toBeVisible();
  await expect(page.locator('input[name=startsAt]')).toHaveValue('2027-07-10T18:00');
  await page.getByRole('button', { name: /Vissza/ }).last().click();
  await expect(resumed).toHaveCount(0);
  await expect(name).toHaveValue('Félbehagyott kupa');
  await expect(page.locator('textarea[name=description]')).toHaveValue('Hosszú leírás');

  // Another organizer at the same browser does not get it.
  const kept = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('play_event_')));
  expect(kept).toEqual([`play_event_dev-bar_${LOCATION}`]);

  await page.reload();
  await main.getByRole('button', { name: 'Elölről kezdem' }).click();
  await expect(name).toHaveValue('');
  await page.reload();
  await expect(name).toHaveValue('');
  await expect(resumed).toHaveCount(0);

  await name.fill('Végül kész kupa');
  await next.click();
  await next.click();
  await page.getByRole('button', { name: /Létrehozás/ }).click();
  await expect(page.locator('main h1')).toContainText('Végül kész kupa');
  await page.goto(open);
  await expect(name).toHaveValue('');
  await expect(resumed).toHaveCount(0);
});

test('a phone set to another zone shows and takes the location’s time, and tells the zone', async ({ as }) => {
  const [admin, there] = [await as('admin'), await as('admin', 'Europe/Bucharest')];
  // A summer evening and a winter one: the clocks change in between.
  for (const [day, shown, zone, startsAt] of [
    ['2027-07-10', 'júl. 10. 18:00–22:00', 'CEST', '2027-07-10T16:00:00.000Z'],
    ['2027-12-11', 'dec. 11. 18:00–22:00', 'CET', '2027-12-11T17:00:00.000Z'],
  ]) {
    await there.goto(`/#/bar/${SLUG}?tab=events`);
    await there.locator('.chips').getByRole('button', { name: 'Új esemény' }).click();
    await there.locator('input[name=name]').fill(`Időzóna ${zone}`);
    const next = there.getByRole('button', { name: /Tovább/ });
    await next.click();
    await expect(there.locator('main')).toContainText('Időzóna: Europe/Budapest.');
    await there.locator('input[name=startsAt]').fill(`${day}T18:00`);
    await there.locator('input[name=endsAt]').fill(`${day}T22:00`);
    await next.click();
    await there.getByRole('button', { name: /Létrehozás/ }).click();
    await expect(there.locator('main h1')).toContainText(`Időzóna ${zone}`);
    await expect(there.locator('main').getByText(`${shown} ${zone}`, { exact: true })).toBeVisible();

    const id = there.url().match(/#\/e\/([^/?]+)/)![1];
    await admin.goto(`/#/e/${id}`);
    await expect(admin.locator('main').getByText(shown, { exact: true })).toBeVisible();
    const { event } = await call<{ event: { startsAt: number } }>(admin, 'GET', `/events/${id}`);
    expect(new Date(event.startsAt).toISOString()).toBe(startsAt);
  }
});

test('an event over a running booking: the organizer is asked, the player sees the new end', async ({ as }) => {
  const [admin, player] = [await as('admin'), await as('jatekos')];
  const name = 'Eseményes próba';
  const { location } = await call<{ location: { tables: SeedTable[] } }>(admin, 'POST', `/admin/locations/${LOCATION}/tables`, { name });
  const table = location.tables.filter((x) => x.name === name).at(-1)!;
  await playing(player, admin, table);
  await player.goto(`/#/t/${table.qrToken}`);
  const ticket = player.locator('.ticket');
  await expect(ticket).toBeVisible();

  const startsAt = Date.now() + 10 * 60_000;
  const { event } = await call<{ event: { id: string } }>(admin, 'POST', '/events', {
    locationId: LOCATION, type: 'tournament', name: 'Ráérő kupa', startsAt, endsAt: startsAt + 3_600_000, tableIds: [table.id], setupMin: 0, teamForm: 'single', access: 'open',
  });
  const end = await player.evaluate((ms) => new Date(ms).toLocaleTimeString('hu', { hour: '2-digit', minute: '2-digit' }), startsAt);
  await expect(ticket).toContainText(/Még (30|29) perc/);
  await admin.goto(`/#/e/${event.id}`);
  const publish = admin.getByRole('button', { name: 'Közzététel' });
  await publish.click();
  const question = admin.getByRole('alertdialog');
  await expect(question).toContainText(`${end}-kor véget érnek: ${name}`);
  // No is no: nothing has changed.
  await question.getByRole('button', { name: 'Mégse' }).click();
  await expect(publish).toBeVisible();
  await publish.click();
  await question.getByRole('button', { name: 'Közzététel' }).click();
  await expect(publish).toHaveCount(0);
  await expect(ticket).toContainText(/Még (10|9) perc/, { timeout: 12_000 });

  // Not in the way of the other tests.
  await giveBack(player, admin, table);
  await call(admin, 'PATCH', `/events/${event.id}`, { status: 'cancelled' });
  await call(admin, 'PATCH', `/admin/locations/${LOCATION}/tables/${table.id}`, { active: false });
});

test('a table tennis tournament: its own tables, rules and sets two points ahead', async ({ as }) => {
  const page = await as('admin');
  const name = 'Pingpong próba';
  const { location } = await call<{ location: { tables: Array<{ id: string; name: string }> } }>(page, 'POST', `/admin/locations/${LOCATION}/tables`, { name, sport: 'table_tennis' });
  const table = location.tables.find((t) => t.name === name)!.id;
  const id = await tournamentEvent(page, 'Pingpong kupa', inHours(44));
  await page.goto(`/#/e/${id}/tournament/new`);
  await page.getByRole('group', { name: 'Sportág' }).getByRole('button', { name: 'Ping-pong' }).click();
  const next = page.getByRole('button', { name: /Tovább/ });
  await next.click();
  await page.getByRole('button', { name: 'Módosítom' }).click();
  await page.locator('.mode', { hasText: 'Körmérkőzés' }).first().click();
  await next.click();
  await expect(page.locator('select[name=goalsToWin]')).toHaveValue('11');
  await expect(page.locator('select[name=winningSets]')).toHaveValue('3');
  await expect(page.locator('select[name=winBy]')).toHaveValue('all');
  await expect(page.locator('main')).toContainText('11 pontig');
  await page.getByRole('button', { name: /Verseny indítása/ }).click();
  await expect(page.locator('main')).toContainText('Ping-pong · Körmérkőzés');
  await page.locator('.match').first().click();
  const button = (set: number, side: number, score: number) => page.locator('.score-row').nth(set).locator('.score-btns').nth(side).getByRole('button', { name: String(score), exact: true });
  // Picking the loser's score gives the winner's: 9 is 11:9, 10 is 12:10.
  await button(0, 1, 9).click();
  await expect(page.locator('.score-row').nth(0).locator('.mid')).toContainText('11:9');
  await button(1, 1, 10).click();
  await expect(page.locator('.score-row').nth(1).locator('.mid')).toContainText('12:10');
  await button(2, 0, 13).click();
  await expect(page.locator('.score-row').nth(2).locator('.mid')).toContainText('13:11');
  await page.locator('.editor').getByRole('button', { name: 'Mentés' }).click();
  await expect(page.locator('.editor')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Tabella' }).click();
  await expect(page.locator('main')).toContainText('Szett +/−');
  // Not in the way of the other tests.
  await call(page, 'PATCH', `/admin/locations/${LOCATION}/tables/${table}`, { active: false });
});

test('two ahead in the deciding set only: 5:4, 4:5, then 6:4', async ({ as }) => {
  const page = await as('admin');
  const id = await tournamentEvent(page, 'Döntő szettes kupa', inHours(45));
  await page.goto(`/#/e/${id}/tournament/new`);
  const next = page.getByRole('button', { name: /Tovább/ });
  await next.click();
  await page.getByRole('button', { name: 'Módosítom' }).click();
  await page.locator('.mode', { hasText: 'Körmérkőzés' }).first().click();
  await next.click();
  await page.locator('select[name=goalsToWin]').selectOption('5');
  const rule = page.locator('select[name=winBy]');
  await page.locator('select[name=winningSets]').selectOption('1');
  await expect(rule.locator('option')).toHaveCount(2);
  await page.locator('select[name=winningSets]').selectOption('2');
  await rule.selectOption({ label: 'csak a döntő szettben' });
  await expect(page.locator('main')).toContainText('a döntő szett két különbséggel');
  await page.getByRole('button', { name: /Verseny indítása/ }).click();
  await page.locator('.match').first().click();
  const row = (set: number) => page.locator('.score-row').nth(set);
  const press = (set: number, side: number, score: number) => row(set).locator('.score-btns').nth(side).getByRole('button', { name: String(score), exact: true }).click();
  const save = page.locator('.editor').getByRole('button', { name: 'Mentés' });
  // The loser's 4 gives the winner's 5; two such sets are the match already.
  await press(0, 1, 4);
  await expect(row(0).locator('.mid')).toContainText('5:4');
  await press(1, 1, 4);
  await expect(row(1).locator('.mid')).toContainText('5:4');
  await expect(save).toBeEnabled();
  await expect(page.locator('.score-row')).toHaveCount(2);
  // The second one lost: the deciding set, where 4 means 6.
  await press(1, 1, 5);
  await press(1, 0, 4);
  await expect(row(1).locator('.mid')).toContainText('4:5');
  await expect(save).toBeDisabled();
  await press(2, 1, 4);
  await expect(row(2).locator('.mid')).toContainText('6:4');
  await save.click();
  await expect(page.locator('.editor')).toHaveCount(0);
  await expect(page.locator('main')).toContainText(/5\s*:\s*4.*4\s*:\s*5.*6\s*:\s*4/s);
});

test('the own table type: asked for by the organizer, chosen at sign-up; the match waits for such a table, a final goes on both', async ({ as }) => {
  const admin = await as('admin');
  const model = (id: string, x: string | null) => call(admin, 'PATCH', `/admin/locations/${LOCATION}/tables/${id}`, { model: x });
  await model('dev-t1', 'Bonzini');
  await model('dev-t2', 'Garlando');
  const startsAt = inHours(72);
  const { event } = await call<PlayEventRes>(admin, 'POST', '/events', {
    locationId: LOCATION, type: 'tournament', name: 'Saját asztal kupa', startsAt, endsAt: startsAt + 3_600_000, tableIds: ['dev-t1', 'dev-t2'], setupMin: 0, teamForm: 'single', access: 'open',
  });
  const page = `/#/e/${event.id}`;
  await admin.goto(`${page}?tab=edit`);
  const next = admin.getByRole('button', { name: /Tovább/ });
  await next.click();
  await admin.locator('input[name=tableChoice]').check();
  await expect(admin.getByText('Ezekből választhatnak: Bonzini / Garlando.')).toBeVisible();
  await next.click();
  await admin.getByRole('button', { name: 'Mentés' }).click();
  await expect(admin.getByRole('tab', { name: 'Adatok' })).toHaveAttribute('aria-selected', 'true');
  await call(admin, 'PATCH', `/events/${event.id}`, { status: 'published' });

  // Chosen with the sign-up, and changed after it.
  const a = await as('jatekos');
  const b = await as('user');
  for (const p of [a, b]) {
    await p.goto(page);
    await p.locator('select[name=tableModel]').selectOption('Garlando');
    await p.getByRole('button', { name: 'Jelentkezem', exact: true }).first().click();
    await expect(p.getByText('Jelentkeztél')).toBeVisible();
    await expect(p.locator('select[name=tableModel]')).toHaveValue('Garlando');
  }

  // The first match has the only table of theirs, the second one waits for it.
  const cup = (name: string, mode: string, settings = {}) =>
    call<TournamentRes>(admin, 'POST', `/events/${event.id}/tournaments`, { name, mode, formation: 'single', playerIds: ['dev-player', 'dev-user'], tableIds: ['dev-t1', 'dev-t2'], settings, toss: { mode: 'off', decides: 'choice' }, options: { seeding: 'order' } });
  const { tournament } = await cup('Kör', 'round_robin');
  await admin.goto(`${page}?tab=play`);
  await admin.reload();
  await expect(admin.locator('.pq-row').first()).toContainText('Asztal 2');
  await call(admin, 'DELETE', `/events/${event.id}/tournaments/${tournament.id}`);

  // Two choices, a final of several sets: on both tables.
  await b.locator('select[name=tableModel]').selectOption('Bonzini');
  await expect(b.locator('select[name=tableModel]')).toBeEnabled();
  await cup('Döntő', 'elimination', { winningSets: 2 });
  await a.reload();
  await expect(a.locator('.card-accent', { hasText: 'A meccsed' })).toContainText('Asztal 2 + Asztal 1');
  await expect(a.getByText('A szettek felváltva mennek a két asztalon. Az első itt: Asztal 2.')).toBeVisible();
  await call(admin, 'PATCH', `/events/${event.id}`, { status: 'cancelled' });
  for (const id of ['dev-t1', 'dev-t2']) await model(id, null);
});

test('the tournament’s tables: the event’s own first, the others apart, in the wizard and while it runs', async ({ as }) => {
  const page = await as('admin');
  const id = await tournamentEvent(page, 'Asztalos kupa', inHours(68), ['dev-t1', 'dev-t2']);
  await page.goto(`/#/e/${id}/tournament/new`);
  const next = page.getByRole('button', { name: /Tovább/ });
  await next.click();
  await page.getByRole('button', { name: 'Módosítom' }).click();
  await page.locator('.mode', { hasText: 'Körmérkőzés' }).first().click();
  await next.click();
  const held = page.getByRole('group', { name: 'Az eseményhez lefoglalva' });
  const others = page.getByRole('group', { name: 'Többi asztal' });
  // The event's own are chosen; the other one is there, with what to know about it.
  await expect(held.locator('.chip.on')).toHaveText(['Asztal 1', 'Asztal 2']);
  await expect(others.locator('.chip')).toHaveText(['Asztal 3']);
  await expect(others.locator('.chip.on')).toHaveCount(0);
  await expect(others).toContainText('az esemény nem foglalja le');
  await held.getByRole('button', { name: 'Asztal 2' }).click();
  await page.getByRole('button', { name: /Verseny indítása/ }).click();

  await page.getByRole('button', { name: 'Asztalok (1)' }).click();
  await expect(held.locator('.chip')).toHaveText(['Asztal 1', 'Asztal 2']);
  await expect(held.locator('.chip.on')).toHaveText(['Asztal 1']);
  await others.getByRole('button', { name: 'Asztal 3' }).click();
  await expect(page.getByRole('button', { name: 'Asztalok (2)' })).toBeVisible();
  await expect(others.locator('.chip.on')).toHaveText(['Asztal 3']);
  // Its tables are not held any more: not in the way of the other tests.
  await call(page, 'PATCH', `/events/${id}`, { status: 'cancelled' });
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
  await expect(on).toContainText('Összefoglaló');
  await page.getByRole('button', { name: 'Módosítom' }).click();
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
  await page.getByRole('button', { name: /^További \d+ meccs$/ }).click();
  await expect(page.locator('.match')).toHaveCount(12);
  await page.locator('.match.playing').first().click();
  await page.locator('.editor .score-btns').first().getByRole('button', { name: '3', exact: true }).click();
  await expect(page.locator('.editor .mid')).toContainText('3:7');
  await page.locator('.editor').getByRole('button', { name: 'Mentés' }).click();
  await page.getByText('Lejátszott').click();
  await expect(page.locator('.match .score', { hasText: '3' }).first()).toBeVisible();
  await expect(page.locator('.badge', { hasText: '11' }).first()).toBeVisible();
});

test('a tournament in two steps: who plays, and a summary to start with; left half-done it goes on from there', async ({ as }) => {
  const page = await as('admin');
  const id = await tournamentEvent(page, 'Gyors indítás', inHours(24), ['dev-t1', 'dev-t2']);
  const wizard = `/#/e/${id}/tournament/new`;
  const main = page.locator('main');
  const next = page.getByRole('button', { name: /Tovább/ });
  const chosen = page.locator('.people .chip.on');
  const resumed = main.getByText('Onnan folytatod, ahol abbahagytad.');
  await page.goto(wizard);
  await expect(chosen).toHaveCount(4);
  // Only looked at: nothing to go on with.
  await page.reload();
  await expect(chosen).toHaveCount(4);
  await expect(resumed).toHaveCount(0);
  // The way on is in sight without scrolling, the page being longer than the screen.
  await page.setViewportSize({ width: 390, height: 500 });
  await expect(next).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 390, height: 844 });
  await next.click();
  const facts = main.locator('.wizard-facts');
  await expect(facts).toContainText('Svájci rendszer');
  await expect(facts).toContainText('Asztal 1, Asztal 2');
  await expect(facts).toContainText('kb. ');

  // Changed, left, somebody gone and come back meanwhile: it is all there, and so is who came.
  await page.getByRole('button', { name: 'Módosítom' }).click();
  await page.locator('.mode', { hasText: 'Körmérkőzés' }).first().click();
  await page.getByRole('button', { name: /Vissza/ }).last().click();
  await page.locator('.people .chip', { hasText: 'Pultos' }).click();
  await expect(chosen).toHaveCount(3);
  await call(page, 'POST', `/events/${id}/participants/dev-user/checkin`, { checkedIn: false });
  await page.goto(`/#/e/${id}`);
  await page.goto(wizard);
  await expect(resumed).toBeVisible();
  await expect(chosen).toHaveCount(2); // without the one who left, and the one taken out
  await call(page, 'POST', `/events/${id}/participants/dev-user/checkin`, { checkedIn: true });
  await page.reload();
  await expect(chosen).toHaveCount(3);
  await next.click();
  await expect(resumed).toHaveCount(0);
  await expect(page.locator('.mode.on')).toContainText('Körmérkőzés');

  // Started over: as at first.
  await page.reload();
  await expect(page.locator('.mode.on')).toContainText('Körmérkőzés');
  await main.getByRole('button', { name: 'Elölről kezdem' }).click();
  await expect(chosen).toHaveCount(4);
  await expect(page.locator('.steps li')).toHaveCount(2);
  await next.click();
  await page.getByRole('button', { name: /Verseny indítása/ }).click();
  await expect(page).toHaveURL(/\/t\/[^/]+$/);
  await expect(page.locator('.wizard-bar')).toHaveCount(0);
  await expect(main).toContainText('Svájci rendszer');
  // What has started is no draft any more.
  await page.goto(wizard);
  await expect(chosen).toHaveCount(4);
  await expect(resumed).toHaveCount(0);
  await call(page, 'PATCH', `/events/${id}`, { status: 'cancelled' });
});

test('a knockout of three on the phone: from the bracket to the podium', async ({ as }) => {
  const page = await as('admin');
  const id = await tournamentEvent(page, 'Hármas kupa', inHours(36));
  await page.goto(`/#/e/${id}/tournament/new`);
  const next = page.getByRole('button', { name: /Tovább/ });
  await page.locator('.people .chip', { hasText: 'Pultos' }).first().click();
  await next.click();
  await page.getByRole('button', { name: 'Módosítom' }).click();
  await page.locator('.mode', { hasText: 'Egyenes kiesés' }).first().click();
  // Nobody to play for the third place with.
  await expect(page.locator('input[name=thirdPlace]')).toHaveCount(0);
  await expect(page.locator('.card', { hasText: 'Egyenes kiesés – beállítások' }).locator('p')).toBeVisible();
  await next.click();
  await page.getByRole('button', { name: /Verseny indítása/ }).click();
  // On a phone the matches come first; the final is not among them until it is known who plays it.
  await expect(page.locator('.match')).toHaveCount(1);
  await page.getByRole('tab', { name: 'Ágrajz' }).click();
  for (let i = 0; i < 2; i++) {
    await page.locator('.bm:not(.locked)', { has: page.locator('.meta', { hasText: /^Asztal/ }) }).click();
    await page.locator('.editor .score-btns').last().getByRole('button', { name: '4', exact: true }).click();
    await page.locator('.editor').getByRole('button', { name: 'Mentés' }).click();
    await expect(page.locator('.editor')).toHaveCount(0);
    await expect(page.locator('.bm .meta', { hasText: 'kész' }).filter({ hasNotText: 'még' })).toHaveCount(i + 1);
  }
  await expect(page.locator('main')).toContainText('Minden meccs lejátszva');
  await page.getByRole('button', { name: 'Verseny lezárása' }).click();
  await expect(page.locator('.badge-ok')).toBeVisible();
  await page.goto(`/#/e/${id}?tab=play`);
  await expect(page.locator('.podium > span')).toHaveCount(3);
});

test('the result entered on the event’s page; a break asked for there; the organizer moves the matches', async ({ as }) => {
  const admin = await as('admin');
  const id = await tournamentEvent(admin, 'Rövid út kupa', inHours(62));
  const { tournament } = await call<TournamentRes>(admin, 'POST', `/events/${id}/tournaments`, {
    name: 'Mindenki', mode: 'round_robin', formation: 'single', playerIds: ['dev-player', 'dev-user', 'dev-bar', 'dev-admin'], tableIds: ['dev-t1'], options: { seeding: 'order' },
  });
  const first = tournament.matches.find((m) => m.tableId)!;
  const playing = first.sides.map((x) => tournament.participants.find((p) => p.id === x.participantIds[0])!.playerIds[0]);
  const who = { 'dev-player': 'jatekos', 'dev-user': 'user', 'dev-bar': 'pult', 'dev-admin': 'admin' } as Record<string, Who>;
  const a = await as(who[playing.find((x) => x !== 'dev-admin')!]);
  await a.goto(`/#/e/${id}`);
  const card = a.locator('.card-accent', { hasText: 'A meccsed' });
  await expect(card).toContainText('most játszol');
  // In the place of the sign-up, which is further down now.
  await expect(a.locator('main')).not.toContainText('Jelentkeztél – várunk!');
  await card.getByRole('button', { name: 'Meccs indítása', exact: true }).click();
  await card.getByRole('button', { name: 'Eredmény beírása' }).click();
  await a.locator('.editor .score-btns').nth(1).getByRole('button', { name: '3', exact: true }).click();
  await a.locator('.editor').getByRole('button', { name: 'Mentés' }).click();
  await expect(a.locator('.editor')).toHaveCount(0);
  await expect(a).toHaveURL(new RegExp(`/e/${id}$`));

  const box = a.locator('.pq-break');
  await box.getByRole('button', { name: 'Szünetet kérek' }).click();
  await box.getByRole('button', { name: '5 perc', exact: true }).click();
  await expect(box).toContainText('Szüneten vagy eddig');
  await box.getByRole('button', { name: 'Visszajöttem' }).click();
  await expect(box.getByRole('button', { name: 'Szünetet kérek' })).toHaveAttribute('aria-expanded', 'false');

  // On the tournament's page: the one waiting last is called next, from its menu.
  await admin.goto(`/#/e/${id}/t/${tournament.id}`);
  const waiting = admin.locator('.match-line', { has: admin.locator('.table-name', { hasText: /^\d\.$/ }) });
  const last = waiting.last();
  const names = `${await last.locator('.side-a').innerText()} – ${await last.locator('.side-b').innerText()}`;
  await pick(admin, names, 'Most ez jön');
  await expect(waiting.first().locator('.side-a')).toHaveText(names.split(' – ')[0]);
  await expect(waiting.first().locator('.side-b')).toHaveText(names.split(' – ')[1]);
  await admin.getByRole('tab', { name: 'Tabella' }).click();
  await expect(admin.locator('.tn-table tbody tr')).toHaveCount(4);
  await call(admin, 'DELETE', `/events/${id}/tournaments/${tournament.id}`);
});

test('two organizers with the same thing open: the second one is asked before the first one’s change is lost', async ({ as }) => {
  const [admin, bar] = [await as('admin'), await as('pult')];
  const id = await tournamentEvent(admin, 'Közös kupa', inHours(90));
  const name = (p: Page) => p.locator('input[name=name]');
  const save = (p: Page) => p.locator('.ev-form').getByRole('button', { name: 'Mentés' }).click();
  for (const p of [admin, bar]) {
    await p.goto(`/#/e/${id}?tab=edit`);
    await expect(name(p)).toHaveValue('Közös kupa');
  }
  await admin.locator('input[name=fee]').fill('1000 Ft');
  await save(admin);
  await expect(admin.getByRole('tab', { name: 'Adatok' })).toHaveAttribute('aria-selected', 'true');

  // What was typed stays until they choose; the fresh data has the other one's change, and can be saved.
  await name(bar).fill('Pultos kupa');
  await save(bar);
  await expect(bar.getByRole('alert')).toContainText('közben más is módosította');
  await expect(name(bar)).toHaveValue('Pultos kupa');
  await bar.getByRole('button', { name: 'Friss adatok betöltése' }).click();
  await expect(name(bar)).toHaveValue('Közös kupa');
  await expect(bar.locator('input[name=fee]')).toHaveValue('1000 Ft');
  await name(bar).fill('Pultos kupa');
  await save(bar);
  await expect(bar.locator('main h1')).toContainText('Pultos kupa');

  // The first one's form is still in the page, now the old one: written over, if they say so.
  await admin.getByRole('tab', { name: 'Szervezés' }).click();
  await admin.getByRole('link', { name: 'Szerkesztés' }).click();
  await name(admin).fill('Admin kupa');
  await save(admin);
  await admin.getByRole('button', { name: 'Felülírás' }).click();
  await expect(admin.locator('main h1')).toContainText('Admin kupa');

  // The same match open at both.
  const { tournament } = await call<TournamentRes>(admin, 'POST', `/events/${id}/tournaments`, {
    name: 'Közös', mode: 'round_robin', formation: 'single', playerIds: ['dev-player', 'dev-user'], tableIds: ['dev-t1'],
  });
  const enter = async (p: Page, score: number) => {
    await p.locator('.editor .score-btns').nth(1).getByRole('button', { name: String(score), exact: true }).click();
    await p.locator('.editor').getByRole('button', { name: 'Mentés' }).click();
  };
  for (const p of [admin, bar]) {
    await p.goto(`/#/e/${id}/t/${tournament.id}`);
    await p.locator('.match').first().click();
    await expect(p.locator('.editor')).toBeVisible();
  }
  // The bar saves before the admin's result gets to its page: no news for it from here on.
  await bar.route(/\/tournaments\/[^/]+\?v=/, () => undefined);
  await enter(admin, 2);
  await expect(admin.locator('.editor')).toHaveCount(0);
  await enter(bar, 4);
  await expect(bar.getByRole('alertdialog')).toContainText('közben más eredményt írtak be: 7:2');
  await bar.getByRole('alertdialog').getByRole('button', { name: 'Mégse' }).click();
  const now = await call<TournamentRes>(admin, 'GET', `/events/${id}/tournaments/${tournament.id}`);
  expect(now.tournament.matches[0].sets).toEqual([{ a: 7, b: 2 }]);
  await bar.locator('.editor').getByRole('button', { name: 'Mentés' }).click();
  await agree(bar, 'Így is folytatod?', 'Felülírás');
  await expect(bar.locator('.editor')).toHaveCount(0);
  await admin.getByText('Lejátszott').click();
  await expect(admin.locator('.match').first()).toContainText('7:4');
  await call(admin, 'PATCH', `/events/${id}`, { status: 'cancelled' });
});

test('double elimination with other rules in the lower bracket: set in the wizard, and the match there is over after one set', async ({ as }) => {
  const admin = await as('admin');
  const id = await tournamentEvent(admin, 'Két ág kupa', inHours(64));
  await admin.goto(`/#/e/${id}/tournament/new`);
  const next = admin.getByRole('button', { name: /Tovább/ });
  for (const name of ['Játékos', 'Felhasználó', 'Pultos', 'Admin']) {
    const chip = admin.locator('.people .chip', { hasText: name });
    if (!/\bon\b/.test((await chip.getAttribute('class')) ?? '')) await chip.click();
  }
  await next.click();
  const change = admin.getByRole('button', { name: 'Módosítom' });
  if (await change.isVisible()) await change.click();
  await admin.locator('.mode', { hasText: 'Dupla kiesés' }).first().click();
  await next.click();
  await admin.locator('select[name=goalsToWin]').selectOption('5');
  await admin.locator('select[name=winningSets]').selectOption('2');
  await admin.getByRole('checkbox', { name: 'Az alsó ágon más a szabály' }).check();
  await admin.locator('select[name=lowerGoalsToWin]').selectOption('7');
  await expect(admin.locator('select[name=lowerWinningSets]')).toHaveValue('1');
  await admin.getByRole('button', { name: /Verseny indítása/ }).click();
  // The wizard's summary says the rules too: its own page first.
  await expect(admin).toHaveURL(/\/t\/[^/]+$/);
  await expect(admin.locator('main')).toContainText('5 gólig, 2 nyert szett; alsó ágon: 7 gólig');

  // The first round above is played; the two who lost meet below.
  const url = `/events/${id}/tournaments/${admin.url().match(/\/t\/([^/?]+)/)![1]}`;
  const at = async () => (await call<TournamentRes>(admin, 'GET', url)).tournament.matches.filter((m) => m.status === 'pending' && m.tableId);
  let below = (await at()).find((m) => m.bracket?.stage === 'losers');
  for (let i = 0; i < 3 && !below; i++) {
    await call(admin, 'POST', `${url}/result`, { matchId: (await at())[0].id, sets: [{ a: 5, b: 1 }, { a: 5, b: 1 }] });
    below = (await at()).find((m) => m.bracket?.stage === 'losers');
  }
  const { tournament } = await call<TournamentRes>(admin, 'GET', url);
  const [one, two] = below!.sides.map((x) => tournament.participants.find((p) => p.id === x.participantIds[0])!.name);
  await admin.goto(`/#/e/${id}/t/${tournament.id}?tab=matches`);
  await admin.locator('.match', { hasText: one }).filter({ hasText: two }).first().click();
  const loser = admin.locator('.editor .score-btns').nth(1);
  await expect(loser.getByRole('button')).toHaveCount(8); // 0 to 7
  await loser.getByRole('button', { name: '3', exact: true }).click();
  await expect(admin.locator('.editor .score-row')).toHaveCount(1);
  await admin.locator('.editor').getByRole('button', { name: 'Mentés' }).click();
  await expect(admin.locator('.editor')).toHaveCount(0);
  await expect.poll(async () => (await call<TournamentRes>(admin, 'GET', url)).tournament.matches.find((m) => m.id === below!.id)?.sets).toEqual([{ a: 7, b: 3 }]);
  await call(admin, 'PATCH', `/events/${id}`, { status: 'cancelled' });
});

test('fixed positions: chosen in the wizard, and the player is told where to play', async ({ as }) => {
  const admin = await as('admin');
  const id = await tournamentEvent(admin, 'Négy hely', inHours(68));
  await admin.goto(`/#/e/${id}/tournament/new`);
  const next = admin.getByRole('button', { name: /Tovább/ });
  for (const name of ['Játékos', 'Felhasználó', 'Pultos', 'Admin']) {
    const chip = admin.locator('.people .chip', { hasText: name });
    if (!/\bon\b/.test((await chip.getAttribute('class')) ?? '')) await chip.click();
  }
  await next.click();
  const change = admin.getByRole('button', { name: 'Módosítom' });
  if (await change.isVisible()) await change.click();
  await admin.locator('.mode', { hasText: 'Fix pozíciók' }).click();
  await admin.locator('select[name=positionTimes]').selectOption('2');
  await next.click();
  // Who plays on which side is given: there is nothing to choose about the toss.
  await admin.locator('details', { hasText: 'Pénzfeldobás' }).locator('summary').click();
  await admin.locator('select[name=tossMode]').selectOption('button');
  await expect(admin.locator('select[name=tossDecides]')).toHaveCount(0);
  await admin.getByRole('button', { name: /Verseny indítása/ }).click();
  await expect(admin).toHaveURL(/\/t\/[^/]+$/);
  await expect(admin.locator('main')).toContainText('8 meccs hátra');
  await expect(admin.locator('main')).toContainText('az elsőnek írt játékos van elöl');

  const tid = admin.url().match(/\/t\/([^/?]+)/)![1];
  const res = await call<TournamentRes>(admin, 'GET', `/events/${id}/tournaments/${tid}`);
  expect(res.toss.decides).toBe('kickoff');
  const { tournament } = res;
  const now = tournament.matches.find((m) => m.tableId)!;
  const seat = now.sides.flatMap((x) => x.participantIds).findIndex((x) => tournament.participants.find((p) => p.id === x)!.playerIds.includes('dev-player'));
  const player = await as('jatekos');
  const told = ['A bal oldalon, elöl játszol.', 'A bal oldalon, hátul játszol.', 'A jobb oldalon, elöl játszol.', 'A jobb oldalon, hátul játszol.'][seat];
  for (const path of [`/#/e/${id}/t/${tid}`, `/#/e/${id}`]) {
    await player.goto(path);
    await expect(player.locator('.card-accent', { hasText: 'A meccsed' })).toContainText(told);
  }
  await call(admin, 'PATCH', `/events/${id}`, { status: 'cancelled' });
});

test('two players enter their result: corrected, confirmed, disputed and settled', async ({ as }) => {
  const admin = await as('admin');
  const id = await tournamentEvent(admin, 'Telefonos kupa', inHours(60));
  const { tournament } = await call<TournamentRes>(admin, 'POST', `/events/${id}/tournaments`, {
    name: 'Oda-vissza', mode: 'round_robin', formation: 'single', playerIds: ['dev-player', 'dev-user'], tableIds: ['dev-t1'], options: { doubleRound: true, seeding: 'order' },
  });
  const a = await as('jatekos');
  const b = await as('user');
  for (const p of [a, b]) await p.goto(`/#/e/${id}/t/${tournament.id}`);
  const card = (p: Page) => p.locator('.card-accent', { hasText: 'A meccsed' });
  /** The second side got `score`; the first one the target. */
  const enter = async (p: Page, score: number, button: string) => {
    await card(p).getByRole('button', { name: button }).click();
    await p.locator('.editor .score-btns').nth(1).getByRole('button', { name: String(score), exact: true }).click();
    await p.locator('.editor').getByRole('button', { name: 'Mentés' }).click();
    await expect(p.locator('.editor')).toHaveCount(0);
  };

  // A slip is corrected before the other side answers.
  await card(a).getByRole('button', { name: 'Meccs indítása', exact: true }).click();
  await enter(a, 3, 'Eredmény beírása');
  await expect(card(a)).toContainText('Beírtad: 7:3');
  await enter(a, 5, 'Mást írok be');
  await expect(card(b)).toContainText('7:5. Stimmel?');
  await card(b).getByRole('button', { name: 'Igen, megerősítem' }).click();
  await expect(b.locator('main')).toContainText('1 meccs hátra');

  // They enter different scores: both are told so, and one of them gives way.
  await card(a).getByRole('button', { name: 'Meccs indítása', exact: true }).click();
  await enter(a, 2, 'Eredmény beírása');
  await expect(card(b)).toContainText('7:2. Stimmel?');
  await enter(b, 4, 'Mást írok be');
  for (const p of [a, b]) {
    await expect(card(p)).toContainText('vitatott');
    await expect(card(p)).not.toContainText('megerősítésére vár');
  }
  await card(a).getByRole('button', { name: /7:4 – ez a helyes/ }).click();
  for (const p of [a, b]) {
    await expect(p.locator('main')).toContainText('0 meccs hátra');
    await expect(p.locator('main')).not.toContainText('vitatott');
  }
});

test('a local admin’s doubles event, where one entry is enough', async ({ as }) => {
  const admin = await as('admin');
  const page = await as('user');
  await call(admin, 'POST', `/admin/locations/${LOCATION}/managers`, { email: 'user@example.com' });
  const id = await tournamentEvent(page, 'Páros kupa', inHours(70));
  await page.goto(`/#/e/${id}?tab=manage`);
  await page.getByRole('tab', { name: 'Szervezés' }).click();
  const one = page.getByRole('button', { name: 'Egy beírás elég' });
  await one.click();
  await agree(page, 'Átállítod?', 'Egy beírás elég');
  await expect(one).toHaveAttribute('aria-pressed', 'true');
  const { tournament } = await call<TournamentRes>(page, 'POST', `/events/${id}/tournaments`, {
    name: 'Párosok', mode: 'round_robin', formation: 'fixed_pairs', playerIds: ['dev-player', 'dev-bar', 'dev-user', 'dev-admin'],
    pairs: [['dev-player', 'dev-bar'], ['dev-user', 'dev-admin']], tableIds: ['dev-t1'],
  });
  const player = await as('jatekos');
  await player.goto(`/#/e/${id}/t/${tournament.id}`);
  await expect(player.locator('main')).not.toContainText('megerősíti');
  await player.getByRole('button', { name: 'Meccs indítása', exact: true }).click();
  await player.getByRole('button', { name: 'Eredmény beírása', exact: true }).click();
  await player.locator('.editor .score-btns').nth(1).getByRole('button', { name: '3', exact: true }).click();
  await player.locator('.editor').getByRole('button', { name: 'Mentés' }).click();
  await expect(player.locator('main')).toContainText('0 meccs hátra');
  await call(admin, 'DELETE', `/admin/locations/${LOCATION}/managers/dev-user`);
});

test('a half-filled form on the location’s admin page survives a look at another tab', async ({ as }) => {
  const page = await as('admin');
  await page.goto(`/#/admin/l/${SLUG}?tab=manage`);
  const part = (name: RegExp) => page.locator('.manage-nav').getByRole('link', { name }).click();
  await part(/^Asztalok beállítása/);
  await page.locator('input[name=newTable]').fill('Asztal 4');
  await page.getByRole('tab', { name: /^Ki jön\?/ }).click();
  await expect(page.locator('input[name=newTable]')).toBeHidden();
  await page.getByRole('tab', { name: /^Kezelés/ }).click();
  await part(/^Nyitvatartás/);
  // Back, by the browser too, is the list, at the part one was in.
  await page.goBack();
  await expect(page.locator('[data-part=hours]')).toBeFocused();
  await part(/^Asztalok beállítása/);
  await expect(page.locator('input[name=newTable]')).toHaveValue('Asztal 4');
});

test('only the winner is entered, though more sets were chosen before', async ({ as }) => {
  const page = await as('admin');
  const id = await tournamentEvent(page, 'Gyors kupa', inHours(30));
  await page.goto(`/#/e/${id}/tournament/new`);
  const next = page.getByRole('button', { name: /Tovább/ });
  await next.click();
  await page.getByRole('button', { name: 'Módosítom' }).click();
  await next.click();
  await page.locator('select[name=winningSets]').selectOption('3');
  await page.getByRole('button', { name: 'Csak győztes' }).click();
  await expect(page.locator('select[name=winningSets]')).toHaveCount(0);
  await page.getByRole('button', { name: /Verseny indítása/ }).click();
  await page.locator('.match.playing').first().click();
  await page.locator('.editor .quick-btns .btn').first().click();
  await expect(page.locator('.match .score', { hasText: '1 : 0' })).toHaveCount(1);
});

test('one’s own events: their number in the navigation, a list of them; "Back" from one leads to the list it was opened from', async ({ as }) => {
  const admin = await as('admin');
  const player = await as('user');
  const id = await tournamentEvent(admin, 'Egyetlen kupa', inHours(90));
  // The other tests' events and running tournaments would be there too: only this one.
  await player.route('**/api/me', async (r) => {
    const headers = r.request().headers();
    delete headers['if-none-match']; // the whole answer, to change it
    const res = await r.fetch({ headers });
    const me = (await res.json()) as { myEvents: string[] };
    await r.fulfill({ response: res, json: { ...me, myNow: [], myEvents: me.myEvents.filter((x) => x === id) } });
  });
  await player.goto('/');
  await player.locator('.nav-bar').getByRole('link', { name: 'Eseményeim: 1' }).click();
  await player.getByRole('button', { name: 'Eseményeim' }).click();
  await expect(player.locator('main a.tile')).toHaveCount(1);
  await player.locator('main a.tile').click();
  await expect(player.locator('main h1')).toContainText('Egyetlen kupa');
  await player.locator('.back-link').click();
  await expect(player.getByRole('button', { name: 'Eseményeim' })).toHaveAttribute('aria-pressed', 'true');
  await player.goto('/#/my-events'); // its own page before
  await expect(player).toHaveURL(/#\/events\?ev=mine$/);

  await player.goto(`/#/l/${SLUG}`);
  await player.getByRole('tab', { name: 'Események' }).click();
  await player.locator('main a.card-link', { hasText: 'Egyetlen kupa' }).click();
  await expect(player.locator('.back-link')).toBeVisible();
  // Back on the tab it was opened from.
  await player.locator('.back-link').click();
  await expect(player.getByRole('tab', { name: 'Események' })).toHaveAttribute('aria-selected', 'true');
  // Not signed up: an event like any other.
  await call(player, 'DELETE', `/events/${id}/register`);
  await player.goto(`/#/e/${id}`);
  await player.reload();
  await expect(player.locator('.back-link')).toBeVisible();
});

test('a new event from the admin pages: for a chosen location, or on the location’s own page', async ({ as }) => {
  const page = await as('admin');
  // A second location, so that there is one to choose.
  const { location } = await call<{ location: { id: string } }>(page, 'POST', '/admin/locations', { name: 'Másik klub', public: false });
  await page.goto('/#/events');
  const view = (name: string) => page.locator('main').getByRole('button', { name });
  await expect(view('Közelgő')).toHaveAttribute('aria-pressed', 'true');
  await view('Új esemény').click();
  await expect(page.locator('.ev-form')).toHaveCount(0); // where?
  await page.locator('select[name=eventLocation]').selectOption({ label: 'Másik klub' });
  await expect(page.locator('.ev-form')).toContainText('Másik klub');
  // What is filled in is still there after a look at the past ones.
  await page.locator('input[name=name]').fill('Félkész');
  await view('Elmúlt').click();
  await expect(page.locator('.ev-form')).toBeHidden();
  await view('Új esemény').click();
  await expect(page.locator('input[name=name]')).toHaveValue('Félkész');
  await call(page, 'POST', `/admin/locations/${location.id}/delete`);

  await page.goto(`/#/admin/l/${SLUG}?tab=events`);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.chips').getByRole('button', { name: 'Új esemény' }).click();
  await page.locator('input[name=name]').fill('Admin kupa');
  const next = page.getByRole('button', { name: /Tovább/ });
  await next.click();
  await next.click();
  await page.locator('.ev-form button[type=submit], .ev-form .btn-primary').last().click();
  await expect(page.locator('main h1')).toContainText('Admin kupa');
});

test('an admin deletes an event and restores it; the bar only calls it off', async ({ as }) => {
  const page = await as('admin');
  const bar = await as('pult');
  const id = await tournamentEvent(page, 'Törlendő kupa', inHours(60));
  await bar.goto(`/#/e/${id}?tab=manage`);
  await expect(bar.getByRole('button', { name: 'Lemondás' })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Esemény törlése' })).toHaveCount(0);

  await page.goto(`/#/e/${id}?tab=manage`);
  await page.getByRole('button', { name: 'Esemény törlése' }).click();
  await agree(page, 'Törlöd: Törlendő kupa?', 'Esemény törlése');
  await expect(page.getByRole('tab', { name: 'Események' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('main')).not.toContainText('Törlendő kupa');

  await page.goto('/#/admin?tab=events&ev=past');
  await page.getByText(/Törölt események/).click();
  await page.locator('li', { hasText: 'Törlendő kupa' }).getByRole('button', { name: 'Visszaállítás' }).click();
  await expect(page.locator('main h1')).toContainText('Törlendő kupa');
  await expect(page.locator('main .alert-danger')).toContainText('lemondták');
});

test('the local admin deletes an event of their location and restores it there', async ({ as }) => {
  const admin = await as('admin');
  const page = await as('user');
  await call(admin, 'POST', `/admin/locations/${LOCATION}/managers`, { email: 'user@example.com' });
  const id = await tournamentEvent(page, 'Helyi törlendő', inHours(80));
  await page.goto(`/#/e/${id}?tab=manage`);
  await page.getByRole('button', { name: 'Esemény törlése' }).click();
  await agree(page, 'Törlöd: Helyi törlendő?', 'Esemény törlése');
  await expect(page.getByRole('tab', { name: 'Események' })).toHaveAttribute('aria-selected', 'true');
  await page.goto(`/#/admin/l/${SLUG}?tab=events&ev=past`);
  await page.getByText(/Törölt események/).click();
  await page.locator('li', { hasText: 'Helyi törlendő' }).getByRole('button', { name: 'Visszaállítás' }).click();
  await expect(page.locator('main h1')).toContainText('Helyi törlendő');
  await call(admin, 'DELETE', `/admin/locations/${LOCATION}/managers/dev-user`);
});

test('the admins’ sports: a new one with its table type, chosen for a table; a type renamed and taken out', async ({ as }) => {
  const admin = await as('admin');
  await admin.goto('/#/admin?tab=types');
  await admin.getByRole('button', { name: 'Új sportág' }).click();
  await admin.getByLabel('A sportág neve').fill('csocsó');
  await admin.getByRole('button', { name: 'Mentés' }).click();
  await expect(admin.getByText('Van már ilyen nevű sportág.')).toBeVisible();
  await admin.getByLabel('A sportág neve').fill('Bowling');
  await admin.getByRole('button', { name: 'Mentés' }).click();
  const card = admin.locator('.tile', { hasText: 'Bowling' });
  await card.getByRole('button', { name: 'Új típus' }).click();
  await card.getByLabel('Márka').fill('Brunswik');
  await card.getByRole('button', { name: 'Mentés' }).click();
  await card.getByRole('button', { name: 'Szerkesztés: Brunswik' }).click();
  await card.getByLabel('Márka').fill('Brunswick');
  await card.getByRole('button', { name: 'Mentés' }).click();
  await expect(card.getByRole('button', { name: 'Szerkesztés: Brunswick' })).toBeVisible();

  // It can be chosen for a table.
  await admin.goto('/#/admin');
  await admin.locator('main').getByRole('link', { name: /^Helyszínek/ }).click();
  await admin.getByRole('button', { name: '+ Új helyszín' }).click();
  await admin.getByRole('button', { name: '+ További sportágak' }).click();
  await expect(admin.getByRole('group', { name: 'Bowling' })).toBeVisible();
  await admin.getByRole('button', { name: 'Mégse' }).click();
  await expect(admin.getByRole('button', { name: '+ Új helyszín' })).toBeVisible();

  await admin.goto('/#/admin?tab=types');
  await card.getByRole('button', { name: 'Eltávolítás: Brunswick' }).click();
  await agree(admin, 'Kiveszed a katalógusból: Brunswick?', 'Eltávolítás');
  await expect(card).not.toContainText('Brunswick');
  await card.getByRole('button', { name: 'Szerkesztés' }).click();
  await admin.getByRole('button', { name: 'Törlés' }).click();
  await agree(admin, 'Törlöd ezt a sportágat: Bowling?', 'Törlés');
  await expect(admin.getByText('Bowling')).toHaveCount(0);
});

test('the admins’ users, five on a page', async ({ as }) => {
  const admin = await as('admin');
  const guest = await as('guest');
  // Signing up is limited per address: not from the one the logins use. Four are there already.
  await guest.context().setExtraHTTPHeaders({ 'x-forwarded-for': '10.1.0.1' });
  for (let i = 1; i <= 3; i++) await call(guest, 'POST', '/auth/register', { name: `Lapozó ${i}`, email: `lapozo${i}@example.com`, password: 'jelszo123', ageOk: true, acceptTerms: true });
  await admin.goto('/#/admin?tab=users');
  const cards = admin.locator('.user-card');
  await expect(cards).toHaveCount(5);
  const first = await cards.first().innerText();
  await admin.getByRole('button', { name: 'Következő oldal' }).click();
  await expect(admin.getByRole('button', { name: '2. oldal' })).toHaveAttribute('aria-current', 'page');
  await expect(cards.first()).not.toHaveText(first, { useInnerText: true });
  expect(await cards.allInnerTexts()).not.toContain(first);
  await admin.getByLabel('Oldalanként').selectOption('10');
  await expect(cards.first()).toHaveText(/Lapozó/);
  expect(await cards.count()).toBeGreaterThan(6);
});

test('a running tournament is a line on its event’s card, not a card of its own', async ({ as }) => {
  const admin = await as('admin');
  const player = await as('user');
  const id = await tournamentEvent(admin, 'Egykártyás kupa', inHours(94));
  const { tournament } = await call<{ tournament: { id: string } }>(admin, 'POST', `/events/${id}/tournaments`, {
    name: 'Esti kör', mode: 'round_robin', formation: 'single', playerIds: ['dev-admin', 'dev-bar', 'dev-player', 'dev-user'], tableIds: ['dev-t1'],
  });
  const main = player.locator('main');
  const card = main.locator('.tile', { hasText: 'Egykártyás kupa' });
  const line = card.getByRole('link', { name: /^Esti kör · / });
  for (const path of ['/events?ev=mine', '/events', `/l/${SLUG}?tab=events`]) {
    await player.goto(`/#${path}`);
    await expect(line).toBeVisible();
    await expect(card).toHaveCount(1);
    await expect(main.locator('.tile', { hasText: 'Esti kör' })).toHaveCount(1);
  }
  await player.goto('/#/events?ev=mine');
  await line.click();
  await expect(player).toHaveURL(new RegExp(`/e/${id}/t/${tournament.id}`));
  await player.goBack();
  // Anywhere else on the card: the event.
  await card.click({ position: { x: 20, y: 20 } });
  await expect(player).toHaveURL(new RegExp(`/e/${id}$`));

  // Its event is not in the list (a cup made of a booking has none): the tournament keeps its own card.
  await player.route('**/api/events', async (r) => {
    const headers = r.request().headers();
    delete headers['if-none-match']; // the whole answer, to change it
    const res = await r.fetch({ headers });
    await r.fulfill({ response: res, json: ((await res.json()) as Array<{ id: string }>).filter((e) => e.id !== id) });
  });
  await player.goto('/#/rules');
  await player.goto('/#/events?ev=mine');
  await expect(main.getByRole('heading', { name: 'Most zajlik' })).toBeVisible();
  await expect(main.locator('a.tile', { hasText: 'Esti kör' })).toHaveCount(1);
  await call(admin, 'DELETE', `/events/${id}/tournaments/${tournament.id}`);
});
