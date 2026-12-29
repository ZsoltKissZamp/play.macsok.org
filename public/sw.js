// The service worker: only shows the notifications (server/push/) and opens the app when one is
// tapped. It keeps no pages or files: the app always comes from the server.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let m = {};
  try {
    m = e.data.json();
  } catch {
    /* empty or not ours: still has to show something */
  }
  e.waitUntil(
    self.registration.showNotification(m.title || 'MACSOK Play', {
      body: m.body || '',
      tag: m.tag,
      renotify: !!m.tag,
      icon: '/icon-192.png',
      data: { url: m.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil(
    (async () => {
      // The app open already goes there; else it opens.
      const [open] = await self.clients.matchAll({ type: 'window' });
      if (open) {
        try {
          await open.focus();
          if (await open.navigate(url.href)) return;
        } catch {
          /* some browsers do not let it: a new window then */
        }
      }
      await self.clients.openWindow(url.href);
    })(),
  );
});
