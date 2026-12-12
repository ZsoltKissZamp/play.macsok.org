// The app's links from outside (QR stickers, emails, posters) come as query parameters on the
// root, so they work whatever the web server does with paths; inside, the app uses hash routes.
// Used at start (the address the phone opened) and by the in-app scanner (a scanned link).

/** The app's route for such a link's query (?t=, ?c=, ?e=[&i=], ?verify=, ?reset=), if it is one. */
export function routeOf(search: string): string | null {
  const q = new URLSearchParams(search);
  const v = (k: string) => encodeURIComponent(q.get(k)!);
  if (q.get('t')) return `/t/${v('t')}`;
  if (q.get('c')) return `/c/${v('c')}`;
  if (q.get('e')) return `/e/${v('e')}${q.get('i') ? `?i=${v('i')}` : ''}`;
  if (q.get('verify')) return `/verify?token=${v('verify')}`;
  if (q.get('reset')) return `/reset?token=${v('reset')}`;
  return null;
}

/**
 * A scanned QR code's route: only the app's own links (this site), and only what a player
 * scans (tables, events, a booking's code). Anything else is not ours: null.
 */
export function scannedRoute(text: string, origin = location.origin): string | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  const q = new URLSearchParams(url.search);
  if (!q.get('t') && !q.get('e') && !q.get('c')) return null;
  return routeOf(url.search);
}
