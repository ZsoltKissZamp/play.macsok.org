// The QR scanner, with a camera that sees what the test shows it: the player's, and the bar's.
import type { TableRes } from '../../shared/api';
import { call, expect, fakeCamera, giveBack, seedTable, showQr, SLUG, test } from './fixtures';

test('a table’s code read on the home page; somebody else’s code is said to be that', async ({ as, baseURL }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t1');
  const page = await as('user');
  await fakeCamera(page);
  await page.goto('/#/');
  const scan = page.getByRole('button', { name: /QR-kód beolvasása/ });
  const dialog = page.getByRole('dialog');
  await scan.click();
  await expect(dialog).toContainText('Tartsd a kamera elé az asztal QR-kódját');
  await showQr(page, 'https://example.com/?t=valami');
  await expect(dialog.locator('.alert-danger')).toContainText('Ez nem egy MACSOK Play QR-kód.');
  await dialog.getByRole('button', { name: 'Bezár' }).click();
  await expect(dialog).toHaveCount(0);
  await showQr(page, '');
  await scan.click();
  await expect(dialog.locator('.alert-danger')).toHaveCount(0);
  await showQr(page, `${baseURL}/?t=${table.qrToken}`);
  await expect(page.locator('main h1')).toHaveText(table.name);
  await expect(dialog).toHaveCount(0);
});

test('the bar reads the player’s code and approves; a used one is refused', async ({ as, baseURL }) => {
  const admin = await as('admin');
  const table = await seedTable(admin, 'dev-t1');
  const player = await as('jatekos');
  const { token } = (await call<TableRes>(player, 'POST', `/t/${table.qrToken}/book`, { minutes: 30, conditionOk: true })).table.mine!.pending!;
  const bar = await as('pult');
  await fakeCamera(bar);
  await bar.goto(`/#/bar/${SLUG}`);
  const dialog = bar.getByRole('dialog');
  const scan = bar.getByRole('button', { name: /QR beolvasása/ });
  await scan.click();
  await showQr(bar, `${baseURL}/?t=${table.qrToken}`);
  await expect(dialog).toContainText('Ez nem foglalási QR-kód.');
  await showQr(bar, `${baseURL}/?c=${token}`);
  await expect(dialog).toContainText('Játékos');
  await showQr(bar, '');
  await dialog.getByRole('button', { name: /Jóváhagyom/ }).click();
  await expect(dialog).toHaveCount(0);
  await giveBack(player, admin, table);
  await scan.click();
  await showQr(bar, `${baseURL}/?c=${token}`);
  await expect(dialog.locator('.alert-danger')).toHaveText('Érvénytelen vagy már felhasznált kód.');
});

test('where the browser itself reads codes, that is used', async ({ as }) => {
  const page = await as('guest');
  await fakeCamera(page);
  await page.addInitScript(() => {
    class Detector {
      static getSupportedFormats = async () => ['qr_code'];
      detect = async () => [{ rawValue: `${location.origin}/?e=nincs-ilyen` }];
    }
    Object.assign(window, { BarcodeDetector: Detector });
  });
  await page.goto('/#/');
  await page.getByRole('button', { name: /QR-kód beolvasása/ }).click();
  await expect(page).toHaveURL(/#\/e\/nincs-ilyen$/);
});

test('the reader’s own code cannot be downloaded: it is said, and it reads as soon as it can be', async ({ as, baseURL }) => {
  const table = await seedTable(await as('admin'), 'dev-t1');
  const page = await as('user');
  await fakeCamera(page);
  await page.route(/\/assets\/jsQR-/, (r) => r.abort());
  await page.goto('/#/');
  await page.getByRole('button', { name: /QR-kód beolvasása/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.alert-danger')).toHaveText('Nincs kapcsolat a szerverrel.');
  await showQr(page, `${baseURL}/?t=${table.qrToken}`);
  await page.unroute(/\/assets\/jsQR-/);
  await expect(page.locator('main h1')).toHaveText(table.name);
  await expect(dialog).toHaveCount(0);
});
