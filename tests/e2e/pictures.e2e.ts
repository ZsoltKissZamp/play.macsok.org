// Pictures: made smaller in the browser, sent, and shown where they belong.
import type { Page } from '@playwright/test';
import { call, expect, LOCATION, SLUG, test } from './fixtures';

/** A picture as a phone would have it, drawn in the page. */
async function picture(page: Page, width: number, height: number) {
  const data = await page.evaluate(
    ([w, h]) => {
      const c = document.createElement('canvas');
      [c.width, c.height] = [w, h];
      const ctx = c.getContext('2d')!;
      for (let i = 0; i < 400; i++) {
        ctx.fillStyle = `hsl(${(i * 47) % 360} 70% 50%)`;
        ctx.fillRect((i * 97) % w, (i * 61) % h, w / 8, h / 8);
      }
      return c.toDataURL('image/jpeg', 0.9).split(',')[1];
    },
    [width, height],
  );
  return { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(data, 'base64') };
}

const widthOf = (page: Page, selector: string) =>
  expect.poll(() => page.locator(selector).first().evaluate((x: HTMLImageElement) => x.naturalWidth));

test('a location’s photo: the list loads its small version', async ({ as }) => {
  const bar = await as('pult');
  await bar.goto(`/#/bar/${SLUG}?tab=photos`);
  await bar.locator('input[name=photo]').first().setInputFiles(await picture(bar, 2400, 1600));
  await expect(bar.locator('.photo-grid img')).toHaveCount(1);

  const player = await as('jatekos');
  await player.goto('/#/?tab=locations');
  await player.locator('img.cover').first().scrollIntoViewIfNeeded();
  await widthOf(player, 'img.cover').toBe(800);
  // Opened on the location's page, it is the full one.
  await player.goto(`/#/l/${SLUG}`);
  await widthOf(player, '.gallery-item img').toBe(800);
  await player.locator('.gallery-item').first().click();
  await widthOf(player, '.lightbox img').toBe(1600);
});

test('a large photo stays open while the bar’s part of the page arrives', async ({ as }) => {
  const bar = await as('pult');
  await bar.goto('/');
  const data = (await picture(bar, 800, 600)).buffer.toString('base64');
  for (const tableId of [undefined, 'dev-t1']) await call(bar, 'POST', `/locations/${LOCATION}/photos`, { data, small: data, tableId });

  // Its code comes late, then what goes on at the tables.
  const gate = () => {
    let open = () => {};
    return { opened: new Promise<void>((r) => (open = r)), open: () => open() };
  };
  const [code, tables] = [gate(), gate()];
  await bar.route(/\/assets\/staff-[^/]+\.js$/, async (r) => (await code.opened, r.continue()));
  await bar.route(`**/api/bar/${LOCATION}`, async (r) => (await tables.opened, r.continue()));
  await bar.goto(`/#/l/${SLUG}`);
  await bar.locator('.gallery-item').first().click();
  await expect(bar.locator('.lightbox')).toBeVisible();
  code.open();
  await expect(bar.locator('.tab-panel')).not.toHaveCount(0);
  await expect(bar.locator('.lightbox')).toBeVisible();
  await bar.locator('.lightbox-close').click();
  await expect(bar.locator('.lightbox')).toHaveCount(0);

  // A table's photo, on the card that the bar's own one takes the place of.
  await bar.locator('.tab-panel:visible .gallery-item').first().click();
  await expect(bar.locator('.lightbox')).toBeVisible();
  tables.open();
  await expect(bar.locator('.bar-table').first()).toBeAttached();
  await expect(bar.locator('.lightbox')).toBeVisible();
  // It goes with the page.
  await bar.evaluate(() => (location.hash = '#/rules'));
  await expect(bar.locator('.lightbox')).toHaveCount(0);
});

test('a photo from before gets its small version when the bar opens the page', async ({ as }) => {
  const bar = await as('pult');
  await bar.goto('/');
  const data = (await picture(bar, 1600, 1200)).buffer.toString('base64');
  const path = `/locations/${LOCATION}/photos`;
  const noSmall = async () => (await call<{ noSmall: string[] }>(bar, 'GET', path)).noSmall.length;
  await call(bar, 'POST', path, { data });
  expect(await noSmall()).toBe(1);
  await bar.goto(`/#/bar/${SLUG}?tab=photos`);
  await expect.poll(noSmall).toBe(0);
});

test('a fault reported with a photo reaches the bar', async ({ as }) => {
  const admin = await as('admin');
  const { location } = await call<{ location: { tables: Array<{ id: string; qrToken: string }> } }>(admin, 'GET', `/admin/locations/${LOCATION}`);
  const player = await as('jatekos');
  await player.goto(`/#/t/${location.tables.find((x) => x.id === 'dev-t2')!.qrToken}`);
  await player.getByRole('button', { name: /Hibát jelzek/ }).click();
  await player.locator('textarea[name=note]').fill('Eltört egy rúd');
  await player.locator('input[name=photo]').setInputFiles(await picture(player, 1200, 1600));
  await expect(player.locator('.fb-thumb img')).toBeVisible();
  await player.getByRole('button', { name: 'Küldés' }).click();
  await expect(player.locator('main')).toContainText('továbbítottuk a pultnak');

  const bar = await as('pult');
  await bar.goto(`/#/bar/${SLUG}?tab=reports`);
  await expect(bar.locator('.tab-panel:visible .list')).toContainText('Eltört egy rúd');
  await bar.locator('.tab-panel:visible .gallery-item').first().click();
  await widthOf(bar, '.lightbox img').toBe(1200);
});
