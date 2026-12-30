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

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/** So long an answer is waited for (ms). A change gets more: giving it up leaves open whether it was made. */
const READ_LIMIT = 15_000;
const CHANGE_LIMIT = 30_000;
/** And what is sent with it, pictures above all, gets the time a slow upload takes (200 kbit/s). */
const UPLOAD_BYTES_PER_MS = 25;

/** Told when a change got no answer: whether it was made can only be seen by asking again. */
const unsure = new Set<() => void>();
export const onUnsure = (f: () => void) => (unsure.add(f), () => void unsure.delete(f));

/** What is not JSON is null. */
function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** One question and its whole answer, within the time limit. An answer that is not JSON is null. */
async function request(method: Method, path: string, headers: Record<string, string>, body?: string): Promise<{ res: Response; json: unknown }> {
  const limit = method === 'GET' ? READ_LIMIT : CHANGE_LIMIT + (body?.length ?? 0) / UPLOAD_BYTES_PER_MS;
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), limit);
  let res: Response | undefined;
  try {
    res = await fetch(`/api${path}`, { method, headers, credentials: 'same-origin', body, signal: giveUp.signal });
    // Not res.json(): by its error one cannot tell in every browser what is not JSON ("304" has nothing in it) from what broke off halfway.
    const text = await res.text();
    return { res, json: parsed(text) };
  } catch {
    const reached = !!res || giveUp.signal.aborted;
    if (method === 'GET' || !reached) throw new ApiError('err_network', 0);
    void refreshMe().catch(() => undefined);
    unsure.forEach((f) => f());
    throw new ApiError('err_no_answer', 0);
  } finally {
    clearTimeout(timer);
  }
}

/** Asking for what has not changed gives the very same object: a page that has it need not draw again. */
export async function api<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const had = method === 'GET' ? answers.get(path) : undefined;
  const asked = ++questions;
  const headers = { 'content-type': 'application/json', ...(had ? { 'if-none-match': had.tag } : {}) };
  const answer = await request(method, path, headers, method === 'GET' ? undefined : JSON.stringify(body ?? {}));
  const { res } = answer;
  const json = had && res.status === 304 ? had.json : answer.json;
  if (!res.ok && res.status !== 304) {
    const e = json as { error?: string; params?: Record<string, string | number> } | null;
    // The session ended meanwhile (a new password on another phone): the page is to offer the login, not wait for the next look.
    if (e?.error === 'err_login_required' && me?.user) void refreshMe().catch(() => undefined);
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
