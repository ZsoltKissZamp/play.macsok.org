// Going to another page: it starts at its top, and its heading gets the focus, so a screen reader
// says where one is. Going back, the page is where it was left. (Another tab of the same page is not
// another page.)
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { useT } from '../i18n';

/** How long a page may take to come before it is left as it is. */
const PATIENCE = 6000;

/** Runs `ready` on every change of the page until it says it is done, or the user does something. */
function whenThere(ready: () => boolean): () => void {
  if (ready()) return () => undefined;
  const seen = new MutationObserver(() => ready() && stop());
  const acts = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
  const timer = setTimeout(() => stop(), PATIENCE);
  function stop() {
    seen.disconnect();
    clearTimeout(timer);
    for (const a of acts) window.removeEventListener(a, stop);
  }
  seen.observe(document.querySelector('main')!, { childList: true, subtree: true });
  for (const a of acts) window.addEventListener(a, stop, { passive: true });
  return stop;
}

function focusHeading(): boolean {
  const main = document.querySelector('main');
  const h1 = main?.querySelector<HTMLElement>('h1');
  if (!h1) return false;
  // A field, or a window, has it already.
  if (document.activeElement !== document.body && (main!.contains(document.activeElement) || document.querySelector('dialog[open]'))) return true;
  h1.tabIndex = -1;
  h1.focus({ preventScroll: true });
  return true;
}

export function usePageStart() {
  const { pathname, key } = useLocation();
  const how = useNavigationType();
  const last = useRef(pathname);
  const at = useRef(key);
  const name = useT()('app_name');
  // The title of the page before does not stay on this one; its own comes after it (usePageTitle).
  useLayoutEffect(() => {
    document.title = name;
  }, [pathname, name]);
  // Where every page of this visit was left, by its place in the history.
  const left = useRef(new Map<string, number>());

  useEffect(() => {
    const note = () => void left.current.set(at.current, window.scrollY);
    window.addEventListener('scroll', note, { passive: true });
    return () => window.removeEventListener('scroll', note);
  }, []);

  useEffect(() => {
    at.current = key;
    if (last.current === pathname) {
      if (how !== 'POP') left.current.set(key, window.scrollY);
      return;
    }
    last.current = pathname;
    if (how !== 'POP') {
      window.scrollTo(0, 0);
      return whenThere(focusHeading);
    }
    const y = left.current.get(key) ?? 0;
    return whenThere(() => {
      if (document.documentElement.scrollHeight - window.innerHeight < y) return false;
      window.scrollTo(0, y);
      return true;
    });
  }, [pathname, key, how]);
}
