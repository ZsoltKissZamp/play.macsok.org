// The pages ask again and again: what did not change is not sent again, what did shows by itself,
// and a lost connection is got over.
import { call, expect, LOCATION, SLUG, test } from './fixtures';

const again = () => document.dispatchEvent(new Event('visibilitychange'));

test('a page follows the changes; the same answer is not sent twice', async ({ as }) => {
  const bar = await as('pult');
  const guest = await as('guest');
  const seen: number[] = [];
  guest.on('response', (r) => void (new URL(r.url()).pathname.startsWith('/api/locations/') && seen.push(r.status())));
  await guest.goto(`/#/l/${SLUG}`);
  const alert = guest.locator('main .alert').first();
  await expect(alert).toContainText('nyitva');
  await guest.evaluate(again);
  await expect.poll(() => seen).toEqual([200, 304]);

  await call(bar, 'POST', `/bar/${LOCATION}/open`, { open: false });
  await guest.evaluate(again);
  await expect(alert).toContainText('zárva');
  await call(bar, 'POST', `/bar/${LOCATION}/open`, { open: true });

  // No network: what is on the page stays; when it is back, the page is right at once.
  await guest.context().setOffline(true);
  await guest.evaluate(again);
  const lost = guest.getByText('Nincs kapcsolat a szerverrel');
  await expect(lost).toBeVisible();
  await expect(guest.getByText('A pult zárva van')).toBeVisible();
  await guest.context().setOffline(false);
  await expect(guest.getByText('A pult nyitva van')).toBeVisible();
  await expect(lost).toHaveCount(0);
});
