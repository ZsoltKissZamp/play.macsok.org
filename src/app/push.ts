// Notifications on this device (web push): asked for with a button, never by themselves.
import { api, ApiError } from '../api';
import { canAddToHomeScreen, thisDevice } from './install';

/** Whose notifications this browser gets: somebody else logging in here must not get them. */
const KEY = 'play_push';

export type PushState = 'on' | 'off' | 'denied' | 'install' | 'none';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function owner(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function setOwner(id: string | null) {
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
}

const current = async () => (await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription()) ?? null;

/** 'install': on an iPhone it works only from the home screen. */
export async function pushState(userId: string): Promise<PushState> {
  if (!supported()) return canAddToHomeScreen(thisDevice()) ? 'install' : 'none';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && owner() === userId && (await current()) ? 'on' : 'off';
}

const bytes = (b64url: string) => Uint8Array.from(atob(b64url.replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0));
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

/** This browser's subscription, with the server's key as it is now, told to the server. */
async function subscribe(userId: string) {
  const key = bytes((await api<{ key: string }>('GET', '/push/key')).key);
  await navigator.serviceWorker.register('/sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  let sub = await pushManager.getSubscription();
  // Another user's, or made with an old key: a new one, the old address goes dead.
  if (sub && (owner() !== userId || !same(sub.options.applicationServerKey, key))) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = sub.toJSON();
  await api('POST', '/me/push', { endpoint, keys });
  setOwner(userId);
}

/** From a button: the browser asks for the permission (Safari only does so right at the tap). */
export async function enablePush(userId: string): Promise<PushState> {
  if ((await Notification.requestPermission()) === 'granted')
    await subscribe(userId).catch((e) => {
      throw e instanceof ApiError ? e : new ApiError('err_push', 0);
    });
  return pushState(userId);
}

/** Off on this device; also before logging out. */
export async function disablePush() {
  if (!supported() || !owner()) return;
  setOwner(null);
  const sub = await current();
  if (!sub) return;
  await api('DELETE', '/me/push', { endpoint: sub.endpoint }).catch(() => undefined);
  await sub.unsubscribe();
}

/**
 * At start: whoever turned it on here still gets them (the browser or the server may have
 * forgotten the subscription); somebody else in the same browser does not.
 */
export async function keepPush(userId: string) {
  const of = owner();
  if (!of || !supported() || Notification.permission !== 'granted') return;
  if (of === userId) return subscribe(userId);
  setOwner(null);
  await (await current())?.unsubscribe();
}
