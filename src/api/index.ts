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

/** The last answers by path: asked again, the server only says when nothing changed ("304"). */
const answers = new Map<string, { tag: string; json: unknown }>();
const KEEP_ANSWERS = 30;

/** The questions so far, and the one whose answer about the user is shown. */
let questions = 0;
let meAsked = 0;

/** Asking for what has not changed gives the very same object: a page that has it need not draw again. */
export async function api<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const had = method === 'GET' ? answers.get(path) : undefined;
  const asked = ++questions;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(had ? { 'if-none-match': had.tag } : {}) },
      credentials: 'same-origin',
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    throw new ApiError('err_network', 0);
  }
  let json: unknown = null;
  if (had && res.status === 304) json = had.json;
  else
    try {
      json = await res.json();
    } catch {
      /* not JSON */
    }
  if (!res.ok && res.status !== 304) {
    const e = json as { error?: string; params?: Record<string, string | number> } | null;
    throw new ApiError(e?.error ?? 'err_server', res.status, e?.params);
  }
  const now = Number(res.headers.get('server-now')) || (json as { serverNow?: unknown } | null)?.serverNow;
  if (typeof now === 'number') noteServerTime(now);
  const tag = res.headers.get('etag');
  if (method === 'GET' && tag && res.status === 200) {
    answers.delete(path);
    answers.set(path, { tag, json });
    if (answers.size > KEEP_ANSWERS) answers.delete(answers.keys().next().value!);
  }
  // Every successful answer about the user refreshes the shared state.
  // One asked for before the last one arrived would put an older state back (it is asked for often).
  if (json && typeof json === 'object' && 'barOf' in json && 'serverNow' in json && (method !== 'GET' || asked > meAsked)) {
    meAsked = method === 'GET' ? asked : questions;
    setMe(json as MeRes);
  }
  // The lists of locations tell their names in the address: the links are written with those.
  if (Array.isArray(json)) for (const x of json) if (x && typeof x.slug === 'string' && typeof x.id === 'string') rememberLocation(x.id, x.slug);
  return json as T;
}

// ---------------------------------------------------------------- the logged-in user

let me: MeRes | null = null;
let skew = 0; // server clock minus ours
const listeners = new Set<() => void>();

export function setMe(m: MeRes) {
  if (m === me) return;
  me = m;
  adoptTheme(m.user?.theme);
  listeners.forEach((f) => f());
}
export const getMe = () => me;
export const subscribeMe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));
export const refreshMe = () => api<MeRes>('GET', '/me');

/** Every answer carries the server's time; countdowns use it, not the phone's clock. */
function noteServerTime(serverNow: number) {
  skew = serverNow - Date.now();
}
export const serverNow = () => Date.now() + skew;
