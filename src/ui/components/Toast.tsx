// A short word on what has just been done ("Saved."), where the page itself does not show it. It goes
// away by itself, so nothing is said here that has to be read: an error stays in its place.
import { useEffect, useSyncExternalStore } from 'react';

const SHOWN_MS = 4000;
let now: { text: string; n: number } | null = null;
let watcher: (() => void) | undefined;
const show = (next: typeof now) => {
  now = next;
  watcher?.();
};

export const toast = (text: string) => show({ text, n: (now?.n ?? 0) + 1 });

/** Once in the app. Its place is always there: a screen reader reads out only what appears in it. */
export function Toasts() {
  const it = useSyncExternalStore(
    (on) => {
      watcher = on;
      return () => (watcher = undefined);
    },
    () => now,
  );
  useEffect(() => {
    if (!it) return;
    const timer = setTimeout(() => show(null), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [it]);
  return (
    <div className="toasts no-print" role="status">
      {it && (
        <p key={it.n} className="toast">
          {it.text}
        </p>
      )}
    </div>
  );
}
