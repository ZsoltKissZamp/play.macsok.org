import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, getMe, serverNow, subscribeMe } from '../../api';
import { useT } from '../../i18n';

export const useMe = () => useSyncExternalStore(subscribeMe, getMe);

/** Whether the screen is like this now (a media query). */
export function useMedia(query: string): boolean {
  const watch = useCallback(
    (on: () => void) => {
      const m = matchMedia(query);
      m.addEventListener('change', on);
      return () => m.removeEventListener('change', on);
    },
    [query],
  );
  return useSyncExternalStore(watch, () => matchMedia(query).matches);
}

/**
 * The name of the page in the browser's tab and history: "Asztal 1 – Teszt Klub – MACSOK Play".
 * What is not known yet is left out; until something is, the title stays. With no parts at all it is
 * the app's name alone (the home page).
 */
export function usePageTitle(...parts: Array<string | false | null | undefined>) {
  const t = useT();
  const known = !parts.length || parts.some(Boolean);
  const title = known ? [...parts, t('app_name')].filter(Boolean).join(' – ') : '';
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
}

/** The server's time, ticking every `ms`. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const id = setInterval(() => setNow(serverNow()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** A server that cannot be reached is asked less and less often, down to once a minute. */
export const pollDelay = (everyMs: number, failures: number) => Math.min(everyMs * 2 ** failures, Math.max(everyMs, 60_000));

/**
 * Loads data and reloads it every `everyMs` while the page is visible. `set` lets an action
 * put a fresher answer in place right away. Data that did not change is the same object (src/api),
 * so nothing is drawn again.
 */
export type Poll<T> = ReturnType<typeof usePoll<T>>;

export function usePoll<T>(load: () => Promise<T>, deps: unknown[], everyMs = 8000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  // Only the last question's answer counts: one that comes late (the page before, or from before an
  // action's own answer) would put old data back.
  const asked = useRef(0);
  const failures = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const next = await loadRef.current();
      failures.current = 0;
      if (mine !== asked.current) return;
      setData(next);
      setError(null);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 500;
      failures.current = status === 0 || status === 429 || status >= 500 ? failures.current + 1 : 0;
      if (mine === asked.current) setError(e instanceof ApiError ? e.key : 'err_server');
    }
  }, []);
  const set = useCallback((next: T | null) => {
    asked.current++;
    setData(next);
    setError(null);
  }, []);
  useEffect(() => {
    setData(null);
    setError(null);
    failures.current = 0;
    void reload();
    if (!everyMs) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over = false;
    const wait = () => {
      clearTimeout(timer); // one at a time
      timer = setTimeout(async () => {
        if (document.visibilityState === 'visible') await reload();
        if (!over) wait();
      }, pollDelay(everyMs, failures.current));
    };
    wait();
    // Looked at again, or connected again: at once.
    const now = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      void reload().then(() => void (over || wait()));
    };
    document.addEventListener('visibilitychange', now);
    window.addEventListener('online', now);
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', now);
      window.removeEventListener('online', now);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, error, reload, set };
}

/** Runs one action at a time, keeping its error. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [params, setParams] = useState<Record<string, string | number> | undefined>();
  const run = useCallback(async <R,>(fn: () => Promise<R>): Promise<R | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.key : 'err_server');
      setParams(e instanceof ApiError ? e.params : undefined);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, params, setError, run };
}
