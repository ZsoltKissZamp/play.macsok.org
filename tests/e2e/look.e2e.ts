// The main pages in all 16 languages on a small phone, and what axe finds on them, light and dark.
import AxeBuilder from '@axe-core/playwright';
import { LANGS } from '../../src/i18n';
import type { Page } from '@playwright/test';
import { call, expect, giveBack, inHours, playing, seedTable, SLUG, test, tournamentEvent } from './fixtures';

/** The page is there with its data. Opened anew: nothing of the one before is left. */
async function open(page: Page, path: string) {
  await page.goto('/#/rules');
  await page.goto(`/#${path}`);
  await expect(page.locator('main').locator('h1, h2').first()).toBeVisible();
  await expect(page.locator('main .loading')).toHaveCount(0);
}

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

for (const theme of ['light', 'dark', 'garlando', 'leonhart', 'tornado', 'bonzini'])
  test(`accessible: ${theme}`, async ({ as }) => {
    test.slow();
    // The table makers' looks differ in their colours only.
    const colours = theme !== 'light' && theme !== 'dark';
    const admin = await as('admin');
    const table = await seedTable(admin, 'dev-t3');
    const player = await as('jatekos');
    const guest = await as('guest');
    const id = await tournamentEvent(admin, `Akadálymentes kupa ${theme}`, inHours({ light: 46, dark: 48, garlando: 50, leonhart: 52, tornado: 54, bonzini: 56 }[theme]!));
    const made = await call<{ tournament: { id: string } }>(admin, 'POST', `/events/${id}/tournaments`, {
      name: 'Kupa', mode: 'elimination', formation: 'single', playerIds: ['dev-admin', 'dev-bar', 'dev-player', 'dev-user'], tableIds: ['dev-t1'],
    });
    await playing(player, admin, table, 'singles');
    await call(admin, 'POST', `/t/${table.qrToken}/game/join`);
    const found = new Map<string, string>();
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
        const axe = new AxeBuilder({ page });
        const { violations } = await (colours ? axe.withRules('color-contrast') : axe.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])).analyze();
        for (const v of violations) for (const n of v.nodes) found.set(`${v.id} ${n.target.join(' ')}`, `${path}: ${v.id}: ${n.html.slice(0, 160)} ${n.any[0]?.message.slice(0, 160) ?? ''}`);
      }
    }
    await giveBack(player, admin, table);
    expect([...found.values()]).toEqual([]);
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
