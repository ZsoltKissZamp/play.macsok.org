// An event that starts now, with no end set: three new players sign up, a single-player
// tournament starts, one result is entered (one entry is enough) and shows on the others' open
// pages, and closing the event is its end. Two players confirming a result: events.e2e.ts.
import type { Page } from '@playwright/test';
import { call, expect, mailedLink, newPerson, sayYes, SLUG, test } from './fixtures';

/** A time as a datetime-local field takes it, in the browser's own time zone. */
const fieldTime = (page: Page, ms: number) =>
  page.evaluate((x) => {
    const d = new Date(x);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }, ms);

test('an event from now until it is closed: three sign up, a single-player tournament, a result, closed', async ({ as }) => {
  const admin = await as('admin');
  const main = admin.locator('main');
  sayYes(admin);

  // The admin makes it at the public location: it starts now, with no end; signing up is open until it is closed.
  await admin.goto(`/#/bar/${SLUG}?tab=events`);
  await admin.getByRole('button', { name: 'Új esemény' }).click();
  await admin.locator('input[name=name]').fill('Most induló kupa');
  const next = admin.getByRole('button', { name: /Tovább/ });
  await next.click();
  const now = Date.now();
  await admin.locator('input[name=startsAt]').fill(await fieldTime(admin, now));
  await expect(admin.locator('input[name=endsAt]')).toHaveValue('');
  await expect(main).toContainText('Üresen hagyva az esemény a lezárásáig tart');
  await expect(main).toContainText('Üresen hagyva: a lezárásig.');
  await next.click();
  await admin.getByRole('button', { name: /Létrehozás/ }).click();
  await expect(admin.locator('main h1')).toContainText('Most induló kupa');
  const id = admin.url().match(/#\/e\/([^/?]+)/)![1];

  try {
    await admin.getByRole('button', { name: 'Közzététel' }).click();
    await expect(admin.getByRole('button', { name: 'Közzététel' })).toHaveCount(0);
    await expect(main).toContainText('lezárásig');

    // Three new players, each with their address confirmed, sign up on the event's page and, as it
    // has started, say they are there (the tournament's wizard picks those who are).
    const names = ['Első Elek', 'Második Mari', 'Harmadik Hugó'];
    const players: Page[] = [];
    for (const name of names) {
      const player = await as('guest');
      players.push(player);
      const email = await newPerson(player, name);
      await player.goto(await mailedLink(email, 'verify'));
      await expect(player.locator('main')).toContainText('Az e-mail-címed megerősítve.');
      await player.goto(`/#/e/${id}`);
      await player.getByRole('button', { name: 'Jelentkezem' }).click();
      await expect(player.locator('main')).toContainText('Jelentkeztél – várunk!');
      await player.getByRole('button', { name: 'Itt vagyok' }).click();
      await expect(player.locator('main .alert-ok')).toBeVisible();
    }

    // One entry of a result is enough: the other side need not confirm it.
    await admin.goto(`/#/e/${id}?tab=manage`);
    await admin.getByRole('tab', { name: 'Szervezés' }).click();
    const one = admin.getByRole('button', { name: 'Egy beírás elég' });
    await one.click();
    await expect(one).toHaveAttribute('aria-pressed', 'true');

    // The admin starts a single-player round robin of the three.
    await admin.goto(`/#/e/${id}/tournament/new`);
    const chosen = admin.locator('.people .chip.on');
    await expect(chosen).toHaveCount(3);
    for (const name of names) await expect(admin.locator('.people .chip.on', { hasText: name })).toBeVisible();
    await next.click();
    await admin.locator('.mode', { hasText: 'Körmérkőzés' }).first().click();
    await next.click();
    await admin.getByRole('button', { name: /Verseny indítása/ }).click();
    // Everyone with everyone once: three matches.
    await expect(admin.locator('.match')).toHaveCount(3);
    await expect(main).toContainText('3 meccs hátra');
    const tournamentPage = admin.url().replace(/^.*#/, '/#');
    expect(tournamentPage).toMatch(/\/e\/[^/]+\/t\/[^/?]+/);

    // Each player looks at the tournament. Two of them play the first match; one of those enters its result.
    for (const p of players) {
      await p.goto(tournamentPage);
      await expect(p.locator('main')).toContainText('3 meccs hátra');
    }
    const enter = (p: Page) => p.getByRole('button', { name: 'Eredmény beírása' });
    await expect(async () => {
      expect((await Promise.all(players.map((p) => enter(p).count()))).filter(Boolean)).toHaveLength(2);
    }).toPass();
    const [scorer] = (await Promise.all(players.map(async (p) => ((await enter(p).count()) ? p : null)))).filter((p) => p !== null);
    await enter(scorer).click();
    await scorer.locator('.editor .score-btns').nth(1).getByRole('button', { name: '3', exact: true }).click();
    await scorer.locator('.editor').getByRole('button', { name: 'Mentés' }).click();
    await expect(scorer.locator('.editor')).toHaveCount(0);
    await expect(scorer.locator('main')).toContainText('2 meccs hátra');
    // Without reloading, the other open pages show it: the admin's with the score, the other players'.
    await expect(main).toContainText('2 meccs hátra');
    await expect(admin.locator('.match .score', { hasText: '7:3' })).toHaveCount(1);
    for (const p of players.filter((x) => x !== scorer)) await expect(p.locator('main')).toContainText('2 meccs hátra');

    // Closed: its end is now, and the page no longer says "until closed".
    await admin.goto(`/#/e/${id}?tab=manage`);
    await admin.getByRole('button', { name: 'Esemény lezárása' }).click();
    await expect(admin.locator('main h1')).toContainText('Lezárva');
    await expect(main).not.toContainText('lezárásig');
  } finally {
    // A failed run leaves no running event behind for the tests after it.
    const { event } = await call<{ event: { status: string } }>(admin, 'GET', `/events/${id}`);
    if (event.status === 'published' || event.status === 'draft') await call(admin, 'PATCH', `/events/${id}`, { status: event.status === 'draft' ? 'cancelled' : 'finished' });
  }
});
