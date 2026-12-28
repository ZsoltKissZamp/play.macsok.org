// Where somebody who has not confirmed their email was going: the link in the email opens the app
// anew, and leads them back there. Only in this browser, for a day.
const KEY = 'play_after_verify';
const KEEP_MS = 24 * 60 * 60_000;

export interface Return {
  path: string;
  /** The page's name (the table's), when known. */
  name?: string;
}

/** Only paths inside the app. */
export const insidePath = (path: unknown): path is string => typeof path === 'string' && /^\/(?![/\\])/.test(path);

export function keepReturn(r: Return) {
  if (!insidePath(r.path) || r.path === '/') return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...r, at: Date.now() }));
  } catch {
    /* no storage: the link leads to the locations */
  }
}

export function readReturn(now = Date.now()): Return | null {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? 'null') as (Return & { at?: number }) | null;
    if (!r || !insidePath(r.path) || typeof r.at !== 'number' || now - r.at > KEEP_MS) return null;
    return { path: r.path, ...(typeof r.name === 'string' && r.name ? { name: r.name } : {}) };
  } catch {
    return null;
  }
}

export function forgetReturn() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* no storage */
  }
}
