// Notifications: turned on and off on the profile, and what the service worker does with one.
// The browser's push service is not called: its subscription is made up in the page.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** A browser that has a push service. */
async function withPush(page: Page) {
  await page.addInitScript(() => {
    // The headless browser always says no.
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    Notification.requestPermission = async () => 'granted';
    const KEY = 'test_push';
    const sub = (key: ArrayBuffer) => ({
      endpoint: 'https://fcm.googleapis.com/fcm/send/e2e',
      options: { applicationServerKey: key },
      toJSON: () => ({
        endpoint: 'https://fcm.googleapis.com/fcm/send/e2e',
        keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
      }),
      unsubscribe: async () => (localStorage.removeItem(KEY), true),
    });
    const read = () => {
      const k = localStorage.getItem(KEY);
      return k ? sub(Uint8Array.from(JSON.parse(k) as number[]).buffer) : null;
    };
    Object.assign(PushManager.prototype, {
      getSubscription: async () => read(),
      subscribe: async (o: { applicationServerKey: Uint8Array }) => {
        localStorage.setItem(KEY, JSON.stringify([...o.applicationServerKey]));
        return read();
      },
    });
  });
}

test('notifications are turned on and off on the profile, and off at logging out', async ({ as }) => {
  const page = await as('user');
  await withPush(page);
  await page.goto('/#/profile?tab=settings');
  const on = page.getByRole('button', { name: 'Bekapcsolás ezen az eszközön' });
  const off = page.getByRole('button', { name: 'Kikapcsolás ezen az eszközön' });
  const told = page.waitForRequest((r) => r.url().endsWith('/api/me/push') && r.method() === 'POST');
  await on.click();
  expect((await (await told).response())!.status()).toBe(200);
  await expect(off).toBeVisible();
  await page.reload();
  await expect(off).toBeVisible();
  await off.click();
  await expect(on).toBeVisible();

  await on.click();
  await expect(off).toBeVisible();
  const gone = page.waitForRequest((r) => r.url().endsWith('/api/me/push') && r.method() === 'DELETE');
  await page.getByRole('button', { name: 'Kilépés' }).click();
  expect((await (await gone).response())!.status()).toBe(200);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('play_push'))).toBeNull();
});

test('the service worker shows the notification, and a tap goes to its page', async ({ as }) => {
  const page = await as('user');
  const started = page.context().waitForEvent('serviceworker');
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });
  const worker = await started;
  // The events as the browser would send them; what the worker does with them is written down.
  const done = await worker.evaluate(async () => {
    const sw = globalThis as unknown as {
      registration: { showNotification: unknown };
      clients: { matchAll: unknown };
      dispatchEvent: (e: Event) => void;
    };
    const out: unknown[] = [];
    sw.registration.showNotification = async (title: string, o: { body: string; data: { url: string } }) => void out.push([title, o.body, o.data.url]);
    sw.clients.matchAll = async () => [{ focus: async () => void out.push('focus'), navigate: async (url: string) => (out.push(new URL(url).hash), true) }];
    const fire = async (type: string, extra: object) => {
      let work: Promise<unknown> | undefined;
      sw.dispatchEvent(Object.assign(new Event(type), extra, { waitUntil: (p: Promise<unknown>) => (work = p) }));
      await work;
    };
    await fire('push', { data: { json: () => ({ title: 'Te jössz: A1', body: 'Felszabadult', url: '/#/rules', tag: 't' }) } });
    await fire('push', { data: null });
    await fire('notificationclick', { notification: { close: () => out.push('close'), data: { url: '/#/rules' } } });
    await fire('notificationclick', { notification: { close: () => out.push('close'), data: { url: 'https://evil.test/' } } });
    return out;
  });
  expect(done).toEqual([['Te jössz: A1', 'Felszabadult', '/#/rules'], ['MACSOK Play', '', '/'], 'close', 'focus', '#/rules', 'close']);
});
