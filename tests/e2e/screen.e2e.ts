// The event on a TV: it follows what happens without anybody touching it.
import type { ScreenRes, TournamentRes } from '../../shared/api';
import { call, expect, inHours, test, tournamentEvent } from './fixtures';

test('the TV page follows the tournament by itself', async ({ as }) => {
  const admin = await as('admin');
  const id = await tournamentEvent(admin, 'Kivetített kupa', inHours(50));
  await admin.goto(`/#/e/${id}?tab=play`);
  await admin.getByRole('link', { name: /Nézet tévére/ }).click();
  await expect(admin.locator('.tv h1')).toHaveText('Kivetített kupa');

  // The TV itself: nobody is logged in.
  const tv = await as('guest');
  await tv.setViewportSize({ width: 1920, height: 1080 });
  await tv.goto(`/#/e/${id}/tv`);
  await expect(tv.locator('.tv-middle .qr')).toBeVisible();
  await expect(tv.locator('.nav-bar')).toHaveCount(0);

  const { tournament } = await call<TournamentRes>(admin, 'POST', `/events/${id}/tournaments`, {
    name: 'Esti kör',
    mode: 'round_robin',
    formation: 'single',
    playerIds: ['dev-admin', 'dev-bar', 'dev-player', 'dev-user'],
    tableIds: ['dev-t1'],
    settings: { goalsToWin: 5 },
  });
  await expect(tv.locator('.tv-now li')).toHaveCount(1);
  await expect(tv.locator('.tv-next li')).toHaveCount(5);
  const first = tournament.matches.find((m) => m.tableId)!;
  await call(admin, 'POST', `/events/${id}/tournaments/${tournament.id}/result`, { matchId: first.id, sets: [{ a: 5, b: 2 }] });
  await expect(tv.locator('.tv-next li')).toHaveCount(4);
  await expect(tv.locator('.tv-fit .tn-top')).toContainText('+3');
  // All of it is on the screen.
  const box = await tv.locator('.tv-fit table').boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(1920);
  expect(box!.y + box!.height).toBeLessThanOrEqual(1080);

  await call(admin, 'POST', `/events/${id}/tournaments/${tournament.id}/finish`);
  await expect(tv.locator('.tv-done .podium')).toBeVisible();
});

test('the TV shows all that is played, however much it is, and nothing covers it', async ({ as }) => {
  const admin = await as('admin');
  const id = await tournamentEvent(admin, 'Zsúfolt kupa', inHours(51));
  const { tournament } = await call<TournamentRes>(admin, 'POST', `/events/${id}/tournaments`, {
    name: 'Esti kör',
    mode: 'round_robin',
    formation: 'single',
    playerIds: ['dev-admin', 'dev-bar', 'dev-player', 'dev-user'],
    tableIds: ['dev-t1'],
    settings: { goalsToWin: 5 },
  });
  const tv = await as('guest');
  // A browser that was never here: nobody presses the notice's button at a TV.
  await tv.addInitScript(() => localStorage.removeItem('play_notice'));
  // Four tables of doubles with long names, five more waiting.
  const pair = (i: number) => `Szabó-Tóth Krisztián ${i} / Lakatos-Nagy Maximilián ${i}`;
  await tv.route('**/api/events/*/screen*', async (route) => {
    const headers = { ...route.request().headers() };
    delete headers['if-none-match'];
    const res = await route.fetch({ headers });
    const body = (await res.json()) as ScreenRes;
    if (!body.tournaments) return route.fulfill({ response: res });
    const row = (i: number) => ({ matchId: `m${i}`, sides: [pair(i), pair(i + 20)] as [string, string] });
    body.now = [1, 2, 3, 4].map((i) => ({ ...row(i), tableName: `Bonzini a sarokban ${i}` }));
    body.next = [5, 6, 7, 8, 9].map(row);
    await route.fulfill({ response: res, json: body });
  });
  for (const size of [{ width: 1920, height: 1080 }, { width: 1024, height: 768 }, { width: 1080, height: 1920 }]) {
    await tv.setViewportSize(size);
    await tv.goto(`/#/e/${id}/tv`);
    await expect(tv.locator('.tv-now li')).toHaveCount(4);
    await expect
      .poll(() =>
        tv.evaluate(() => {
          const box = document.querySelector('.tv-left')!.getBoundingClientRect();
          const rows = [...document.querySelectorAll<HTMLElement>('.tv-left li')].filter((x) => !x.hidden);
          return { now: rows.filter((x) => x.closest('.tv-now')).length, cut: rows.filter((x) => x.getBoundingClientRect().bottom > box.bottom + 1).length };
        }),
      )
      .toEqual({ now: 4, cut: 0 });
    const qr = (await tv.locator('.tv-follow .qr').boundingBox())!;
    expect(qr.y + qr.height).toBeLessThanOrEqual(size.height);
  }
  // Once nobody moves the mouse, the notice is gone too: the QR code can be scanned.
  await expect(tv.locator('.tv-still')).toBeVisible();
  await expect(tv.locator('.notice')).toBeHidden();
  await tv.mouse.move(300, 300);
  await expect(tv.locator('.notice')).toBeVisible();
  await expect(tv.getByRole('button', { name: 'Teljes képernyő' })).toBeVisible();
  await call(admin, 'POST', `/events/${id}/tournaments/${tournament.id}/finish`);
});
