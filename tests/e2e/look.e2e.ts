// The main pages in all 16 languages on a small phone, and what axe finds on them, light and dark.
import AxeBuilder from '@axe-core/playwright';
import { LANGS } from '../../src/i18n';
import type { Page } from '@playwright/test';
import type { TableRes } from '../../shared/api';
import { call, expect, giveBack, inHours, LOCATION, pick, playing, seedTable, SLUG, test, tournamentEvent } from './fixtures';

const THEMES = ['light', 'dark', 'garlando', 'leonhart', 'tornado', 'bonzini'] as const;
type Theme = (typeof THEMES)[number];

/** What may be open over a page. */
const OVER_THE_PAGE = 'dialog[open], [role=menu], .editor, .toast, .notice';

/** What axe finds by WCAG 2.2 AA, a line for each element; `place`: where that is; `only`: in these alone. */
async function axeFinds(page: Page, theme: Theme, place: string, only?: string): Promise<string[]> {
  const axe = new AxeBuilder({ page });
  if (only) axe.include(only);
  // The table makers' looks differ in their colours only.
  const coloursOnly = theme !== 'light' && theme !== 'dark';
  const { violations } = await (coloursOnly ? axe.withRules('color-contrast') : axe.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])).analyze();
  return violations.flatMap((v) => v.nodes.map((n) => `${place}: ${v.id}: ${n.html.slice(0, 160)} ${n.any[0]?.message.slice(0, 160) ?? ''}`));
}

/** The page is there with its data. Opened anew: nothing of the one before is left. */
async function open(page: Page, path: string) {
  await page.goto('/#/rules');
  await page.goto(`/#${path}`);
  await expect(page.locator('main').locator('h1, h2').first()).toBeVisible();
  await expect(page.locator('main .loading')).toHaveCount(0);
}

/** A white picture, as tall as a phone: base64 JPEG. */
const whitePhoto = (page: Page) =>
  page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 900, height: 1600 });
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  });

/** The tournament wizard's further steps: the summary, or the rules with what is folded there. */
async function wizardOn(page: Page, path: string) {
  const next = page.locator('.wizard-bar .btn-primary');
  if (!/\?(summary|rules)$/.test(path)) return;
  await next.click();
  await expect(page.locator('.wizard-facts')).toBeVisible();
  if (path.endsWith('?rules')) {
    await page.locator('.wizard-facts ~ .btn').click();
    await next.click();
    const folded = page.locator('main details:not([open]) > summary');
    while (await folded.count()) await folded.first().click();
    await expect(page.locator('select[name=tossMode]')).toBeVisible();
  }
}

test('every language fits on a small phone, with no text missing', async ({ as }) => {
  test.setTimeout(180_000); // sixteen languages, over twenty pages each
  const admin = await as('admin');
  const id = await tournamentEvent(admin, 'Nyelvek kupa', inHours(44));
  const table = await seedTable(admin, 'dev-t1');
  const cup = await call<{ tournament: { id: string } }>(admin, 'POST', `/events/${id}/tournaments`, {
    name: 'Kupa', mode: 'round_robin', formation: 'single', playerIds: ['dev-admin', 'dev-bar', 'dev-player', 'dev-user'], tableIds: ['dev-t1'],
  });
  const bad: string[] = [];
  const pages = [
    [await as('guest'), ['/', '/?tab=locations', `/l/${SLUG}`, '/register', '/rules', `/e/${id}`]],
    [await as('jatekos'), [`/t/${table.qrToken}`, '/profile', '/profile?tab=settings', '/me/stats', '/my-events', '/feedback', '/ranking', '/events?ev=mine', `/e/${id}`]],
    [admin, [`/bar/${SLUG}`, '/admin', '/admin?tab=locations', '/admin?tab=users', '/events?ev=new', `/admin/l/${SLUG}`, `/admin/l/${SLUG}?tab=hours`, `/admin/l/${SLUG}?tab=setup`, `/l/${SLUG}?tab=manage`, `/e/${id}?tab=people`, `/e/${id}/edit`, `/e/${id}/tournament/new`, `/e/${id}/tournament/new?summary`, `/e/${id}/t/${cup.tournament.id}`, `/e/${id}/t/${cup.tournament.id}?tab=table`]],
  ] as const;
  for (const [page, paths] of pages) {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/#/rules');
    for (const { code } of LANGS) {
      await page.evaluate((l) => localStorage.setItem('play-lang', l), code);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('lang', code);
      // The navigation's words on the smallest phones: whole, and in one line.
      await page.setViewportSize({ width: 320, height: 640 });
      const cut = await page.locator('.nav-bar > *').evaluateAll((all) => all.filter((x) => x.scrollWidth > x.clientWidth || x.scrollHeight > x.clientHeight).map((x) => x.textContent));
      if (cut.length) bad.push(`${code} navigation: ${cut.join(', ')}`);
      await page.setViewportSize({ width: 360, height: 740 });
      for (const path of paths) {
        await open(page, path);
        await wizardOn(page, path);
        const found = await page.evaluate(() => {
          const text = document.body.innerText;
          return {
            wide: document.documentElement.scrollWidth - innerWidth,
            // A key shown instead of its text, or a {param} not filled in.
            raw: text.match(/\{\w+\}|\b(?:admin|auth|ev|err|loc|tn|bar|home|st|us|uf|tbl|nav|profile|t)_[a-z_]+\b/g) ?? [],
          };
        });
        if (found.wide > 0) bad.push(`${code} ${path}: ${found.wide} px wider than the phone`);
        if (found.raw.length) bad.push(`${code} ${path}: ${found.raw.join(' ')}`);
      }
    }
  }
  // The strip of the tests after this one would show it.
  await call(admin, 'DELETE', `/events/${id}/tournaments/${cup.tournament.id}`);
  expect(bad).toEqual([]);
});

for (const theme of THEMES)
  test(`accessible: ${theme}`, async ({ as }) => {
    test.slow();
    const admin = await as('admin');
    const table = await seedTable(admin, 'dev-t3');
    const player = await as('jatekos');
    const guest = await as('guest');
    const id = await tournamentEvent(admin, `Akadálymentes kupa ${theme}`, inHours({ light: 46, dark: 48, garlando: 50, leonhart: 52, tornado: 54, bonzini: 56 }[theme]));
    const made = await call<{ tournament: { id: string } }>(admin, 'POST', `/events/${id}/tournaments`, {
      name: 'Kupa', mode: 'elimination', formation: 'single', playerIds: ['dev-admin', 'dev-bar', 'dev-player', 'dev-user'], tableIds: ['dev-t1'],
    });
    await playing(player, admin, table, 'singles');
    await call(admin, 'POST', `/t/${table.qrToken}/game/join`);
    const found: string[] = [];
    for (const [page, paths] of [
      [guest, ['/', `/l/${SLUG}`, '/login', '/register', '/rules', '/terms', `/e/${id}`]],
      [player, ['/', '/?tab=locations', '/ranking', '/events?ev=mine', `/t/${table.qrToken}`, '/profile', '/profile?tab=settings', '/me/stats', '/feedback', `/l/${SLUG}?tab=intents`, `/e/${id}`]],
      [admin, [`/bar/${SLUG}`, '/admin', '/admin?tab=locations', '/events?ev=new', '/admin?tab=users', '/admin?tab=types', `/admin/l/${SLUG}?tab=tables`, `/admin/l/${SLUG}?tab=hours`, `/admin/l/${SLUG}?tab=setup`, `/l/${SLUG}?tab=manage`, `/admin/l/${SLUG}?tab=log`, `/admin/l/${SLUG}?tab=usage`, `/e/${id}?tab=people`, `/e/${id}/edit`, `/e/${id}/tournament/new`, `/e/${id}/tournament/new?summary`, `/e/${id}/tournament/new?rules`, `/e/${id}?tab=manage`, `/e/${id}/t/${made.tournament.id}?tab=matches`, `/e/${id}/t/${made.tournament.id}?tab=bracket`, `/e/${id}?tab=manage&ask`]],
    ] as const) {
      await page.goto('/#/rules');
      await page.evaluate((x) => localStorage.setItem('play_theme', x), theme);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      for (const path of paths) {
        await open(page, path);
        await wizardOn(page, path);
        // Once more, with a question over it.
        if (path.endsWith('&ask')) {
          await page.getByRole('button', { name: 'Esemény törlése' }).click();
          await expect(page.getByRole('alertdialog')).toBeVisible();
        }
        found.push(...(await axeFinds(page, theme, path)));
      }
    }
    await giveBack(player, admin, table);
    expect(found).toEqual([]);
  });

test('accessible: what opens over the pages, in every look', async ({ as }) => {
  test.slow(); // fifteen windows, six looks each
  const [admin, bar, player, asker] = [await as('admin'), await as('pult'), await as('jatekos'), await as('user')];
  const [played, asked] = [await seedTable(admin, 'dev-t1'), await seedTable(admin, 'dev-t2')];
  await playing(player, admin, played);
  const { token } = (await call<TableRes>(asker, 'POST', `/t/${asked.qrToken}/book`, { minutes: 30, conditionOk: true })).table.mine!.pending!;
  const event = await tournamentEvent(admin, 'Ablakos kupa', inHours(58));
  const cup = await call<{ tournament: { id: string } }>(admin, 'POST', `/events/${event}/tournaments`, {
    name: 'Kupa', mode: 'elimination', formation: 'single', playerIds: ['dev-admin', 'dev-bar', 'dev-player', 'dev-user'], tableIds: ['dev-t1'],
  });

  const found: string[] = [];
  /** What is open on the page now, in every look; then it is closed with Escape. */
  async function look(page: Page, name: string, opened = page.getByRole('dialog')) {
    await expect(opened).toBeVisible();
    for (const theme of THEMES) {
      await page.evaluate(async (x) => {
        document.documentElement.dataset.theme = x;
        await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
      }, theme);
      found.push(...(await axeFinds(page, theme, `${name}, ${theme}`, OVER_THE_PAGE)));
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    }
    await expect(opened).toBeVisible();
    await page.keyboard.press('Escape');
  }

  // The bar's: what is done with a table and with a request.
  await open(bar, `/bar/${SLUG}`);
  await bar.getByRole('button', { name: `További műveletek: ${played.name}`, exact: true }).click();
  await look(bar, 'menu', bar.getByRole('menu'));
  await pick(bar, played.name, 'Asztal zárolása');
  await look(bar, 'locking a table');
  await pick(bar, played.name, /adatai|QR/);
  await look(bar, 'a table’s details');
  await pick(bar, played.name, 'Foglalás lezárása');
  await look(bar, 'a question', bar.getByRole('alertdialog'));
  await bar.getByRole('button', { name: 'Jóváhagyás kóddal' }).click();
  await look(bar, 'approving with the code');
  await bar.getByRole('button', { name: /QR beolvasása/ }).click();
  await look(bar, 'the scanner without a camera');
  await bar.goto(`/?c=${token}`);
  await look(bar, 'approving a scanned request', bar.getByRole('dialog', { name: 'Foglalási kérés' }));
  await bar.goto(`/?c=${token}`);
  await bar.getByRole('dialog').getByRole('button', { name: 'Elutasítom' }).click();
  await look(bar, 'turning down', bar.getByRole('dialog', { name: /^Kérés elutasítása/ }));

  // The organizer's and the admins'.
  await open(admin, `/e/${event}/t/${cup.tournament.id}?tab=bracket`);
  await admin.locator('.bm button').first().click();
  await look(admin, 'a result on the bracket');
  await open(admin, `/e/${event}/t/${cup.tournament.id}?tab=matches`);
  await admin.getByRole('button', { name: /–.*Eredmény beírása$/ }).first().click();
  await look(admin, 'a result in the list', admin.locator('.editor'));
  await open(admin, `/e/${event}`);
  await admin.getByRole('button', { name: 'Megosztás' }).click();
  await look(admin, 'passing on an event');
  await open(admin, '/admin?tab=users');
  // Looked for: with those the other tests signed up, the list may have a second page.
  await admin.locator('input[name=q]').fill('jatekos@example.com');
  await admin.locator('.user-card', { hasText: 'jatekos@example.com' }).getByRole('button', { name: /Szerkesztés/ }).click();
  await look(admin, 'a user');

  // A photo made large. White ones: what is over them has to show there too.
  const photos = `/locations/${LOCATION}/photos`;
  const added: string[] = [];
  for (let i = 0; i < 2; i++) added.push((await call<{ location: { photos: string[] } }>(admin, 'POST', photos, { data: await whitePhoto(admin) })).location.photos.at(-1)!);
  await open(player, `/l/${SLUG}`);
  await player.locator('.gallery-item').last().click();
  // axe does not measure what is over a picture: white signs need a button dark enough by itself (3:1 on white is #949494).
  for (const button of await player.locator('.lightbox button').all()) {
    const shades = await button.evaluate((x) => {
      const [r, g, b, alpha = 1] = getComputedStyle(x).backgroundColor.match(/[\d.]+/g)!.map(Number);
      return [r, g, b].map((c) => c * alpha + 255 * (1 - alpha));
    });
    expect(Math.max(...shades)).toBeLessThan(0x94);
  }
  await look(player, 'a large photo');
  for (const id of added) await call(admin, 'DELETE', `${photos}/${id}`);

  // Said for a moment, and what is said first of all.
  await open(player, '/profile?tab=settings');
  const mails = player.getByLabel('Kérek e-mailt az eseményeimről');
  await player.clock.install();
  await mails.click();
  await look(player, 'the word that it is saved', player.locator('.toast'));
  await mails.click();
  const guest = await as('guest');
  await guest.addInitScript(() => localStorage.removeItem('play_notice'));
  await guest.goto('/#/');
  await look(guest, 'the first visit’s notice', guest.locator('.notice'));

  await call(asker, 'DELETE', `/t/${asked.qrToken}/book`);
  await call(admin, 'DELETE', `/events/${event}/tournaments/${cup.tournament.id}`);
  await giveBack(player, admin, played);
  expect(found).toEqual([]);
});

test('with the letters set half as big again in the browser everything fits on a phone', async ({ as }) => {
  const admin = await as('admin');
  const id = await tournamentEvent(admin, 'Nagybetűs kupa', inHours(52));
  const table = await seedTable(admin, 'dev-t1');
  const cup = await call<{ tournament: { id: string } }>(admin, 'POST', `/events/${id}/tournaments`, {
    name: 'Kupa', mode: 'round_robin', formation: 'single', playerIds: ['dev-admin', 'dev-bar', 'dev-player', 'dev-user'], tableIds: ['dev-t1'],
  });
  const bad: string[] = [];
  await admin.addInitScript(() => document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.fontSize = '150%')));
  await admin.reload();
  expect(await admin.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('24px');
  for (const path of ['/', `/l/${SLUG}`, `/bar/${SLUG}`, `/t/${table.qrToken}`, `/l/${SLUG}?tab=manage`, `/admin/l/${SLUG}?tab=hours`, `/admin/l/${SLUG}?tab=log`, '/admin?tab=users', '/events', `/e/${id}`, `/e/${id}?tab=people`, `/e/${id}/edit`, `/e/${id}/tournament/new?summary`, `/e/${id}/t/${cup.tournament.id}?tab=matches`, `/e/${id}/t/${cup.tournament.id}?tab=table`, '/profile', '/profile?tab=settings', '/me/stats', '/rules']) {
    await open(admin, path);
    await wizardOn(admin, path);
    const found = await admin.evaluate(() => ({
      wide: document.documentElement.scrollWidth - innerWidth,
      cut: [...document.querySelectorAll<HTMLElement>('.nav-bar > *, .btn, .step')].filter((x) => x.offsetWidth && x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent),
    }));
    if (found.wide > 0 || found.cut.length) bad.push(`${path}: ${found.wide} px wider; cut: ${found.cut.join(', ')}`);
  }
  await call(admin, 'DELETE', `/events/${id}/tournaments/${cup.tournament.id}`);
  expect(bad).toEqual([]);
});
