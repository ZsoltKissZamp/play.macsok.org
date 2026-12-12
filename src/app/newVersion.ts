// After an update the files of the earlier version are gone from the server: a page still open
// from before cannot load the parts it has not used yet. Then it loads again, in the new version.
const KEY = 'play-reloaded-for';
const mainScript = (doc: Document) => doc.querySelector('script[type="module"][src]')?.getAttribute('src') ?? null;

export function reloadOnNewVersion() {
  // Vite's event: a part of the app could not be loaded.
  window.addEventListener('vite:preloadError', () => {
    void (async () => {
      const html = await fetch('/', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : ''));
      const now = mainScript(new DOMParser().parseFromString(html, 'text/html'));
      // Offline, or the same version: the page says it failed. Once for each version.
      if (!now || now === mainScript(document) || sessionStorage.getItem(KEY) === now) return;
      sessionStorage.setItem(KEY, now);
      location.reload();
    })().catch(() => undefined);
  });
}
