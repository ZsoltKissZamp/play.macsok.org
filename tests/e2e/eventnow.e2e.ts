// An event that starts now, with no end set: three new players sign up, a single-player
// tournament starts, and closing the event is its end.
import type { Page } from '@playwright/test';
import { call, expect, mailedLink, newPerson, sayYes, SLUG, test } from './fixtures';

/** A time as a datetime-local field takes it, in the browser's own time zone. */
const fieldTime = (page: Page, ms: number) =>
  page.evaluate((x) => {
    const d = new Date(x);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }, ms);

test('an event from now until it is closed: three sign up, a single-player tournament starts', async ({ as }) => {
  const admin = await as('admin');
  const main = admin.locator('main');

  // The admin makes it at the public location: it starts now, no end; signing up is open for an hour.
  await admin.goto(`/#/bar/${SLUG}?tab=events`);
  await admin.getByRole('button', { name: 'Új esemény' }).click();
  await admin.locator('input[name=name]').fill('Most induló kupa');
  const next = admin.getByRole('button', { name: /Tovább/ });
  await next.click();
  const now = Date.now();
  await admin.locator('input[name=startsAt]').fill(await fieldTime(admin, now));
  await expect(admin.locator('input[name=endsAt]')).toHaveValue('');
  await expect(main).toContainText('Üresen hagyva az esemény a lezárásáig tart');
  await admin.locator('input[name=registrationEndsAt]').fill(await fieldTime(admin, now + 3_600_000));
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
    for (const name of names) {
      const player = await as('guest');
      const email = await newPerson(player, name);
      await player.goto(await mailedLink(email, 'verify'));
      await expect(player.locator('main')).toContainText('Az e-mail-címed megerősítve.');
      await player.goto(`/#/e/${id}`);
      await player.getByRole('button', { name: 'Jelentkezem' }).click();
      await expect(player.locator('main')).toContainText('Jelentkeztél – várunk!');
      await player.getByRole('button', { name: 'Itt vagyok' }).click();
      await expect(player.locator('main .alert-ok')).toBeVisible();
    }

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

    // Closed: its end is now, and the page no longer says "until closed".
    sayYes(admin);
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
