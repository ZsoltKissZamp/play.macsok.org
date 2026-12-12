import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, getMe, serverNow, subscribeMe } from '../../api';

export const useMe = () => useSyncExternalStore(subscribeMe, getMe);

/** The server's time, ticking every `ms`. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const id = setInterval(() => setNow(serverNow()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/**
 * Loads data and reloads it every `everyMs` while the page is visible. `set` lets an action
 * put a fresher answer in place right away.
 */
export type Poll<T> = ReturnType<typeof usePoll<T>>;

export function usePoll<T>(load: () => Promise<T>, deps: unknown[], everyMs = 8000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const reload = useCallback(async () => {
    try {
      setData(await loadRef.current());
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.key : 'err_server');
    }
  }, []);
  useEffect(() => {
    setData(null);
    setError(null);
    void reload();
    if (!everyMs) return;
    const id = setInterval(() => document.visibilityState === 'visible' && void reload(), everyMs);
    const onVis = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, error, reload, set: setData };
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
