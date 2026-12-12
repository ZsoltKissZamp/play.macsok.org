// Talking to the server. Errors come back as translation keys.
import type { MeRes } from '../../shared/api';
import { rememberLocation } from './slugs';
import { adoptTheme } from '../app/theme';

export class ApiError extends Error {
  constructor(
    public readonly key: string,
    public readonly status: number,
    /** Filled into the text (engine messages: {n}…). */
    public readonly params?: Record<string, string | number>,
  ) {
    super(key);
  }
}

export async function api<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    throw new ApiError('err_network', 0);
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const e = json as { error?: string; params?: Record<string, string | number> } | null;
    throw new ApiError(e?.error ?? 'err_server', res.status, e?.params);
  }
  // Every successful answer about the user refreshes the shared state.
  if (json && typeof json === 'object' && 'barOf' in json && 'serverNow' in json) setMe(json as MeRes);
  // The lists of locations tell their names in the address: the links are written with those.
  if (Array.isArray(json)) for (const x of json) if (x && typeof x.slug === 'string' && typeof x.id === 'string') rememberLocation(x.id, x.slug);
  return json as T;
}

// ---------------------------------------------------------------- the logged-in user

let me: MeRes | null = null;
let skew = 0; // server clock minus ours
const listeners = new Set<() => void>();

export function setMe(m: MeRes) {
  me = m;
  adoptTheme(m.user?.theme);
  noteServerTime(m.serverNow);
  listeners.forEach((f) => f());
}
export const getMe = () => me;
export const subscribeMe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));
export const refreshMe = () => api<MeRes>('GET', '/me');

/** Every answer carries the server's time; countdowns use it, not the phone's clock. */
export function noteServerTime(serverNow: number) {
  skew = serverNow - Date.now();
}
export const serverNow = () => Date.now() + skew;
