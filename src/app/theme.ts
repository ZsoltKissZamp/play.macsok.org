// The look: kept in the browser (so it is there before anything loads, logged in or not) and,
// for logged-in users, in their account (so every device of theirs follows it). "system"
// follows the phone's light or dark setting, also when it changes.
import { THEMES, type Theme } from '../../shared/types';

const STORE_KEY = 'play_theme';
/** The colour of the browser's bar per look (the header's colour). */
const BAR: Record<Exclude<Theme, 'system'>, string> = {
  light: '#17201c',
  dark: '#0b0f0d',
  garlando: '#123f8c',
  leonhart: '#050806',
  tornado: '#0a0a0a',
  bonzini: '#1e3f8a',
};

const dark = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-color-scheme: dark)');

export function getTheme(): Theme {
  const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORE_KEY);
  return THEMES.includes(saved as Theme) ? (saved as Theme) : 'system';
}

/** The look actually shown: "system" is light or dark. */
const resolve = (t: Theme): Exclude<Theme, 'system'> => (t === 'system' ? (dark?.matches ? 'dark' : 'light') : t);

function show(t: Theme) {
  const r = resolve(t);
  document.documentElement.dataset.theme = r;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[r]);
}

/** Shows a look and remembers it in this browser. */
export function setTheme(t: Theme) {
  localStorage.setItem(STORE_KEY, t);
  show(t);
}

/** At start: the remembered look, and "system" follows the phone from then on. */
export function initTheme() {
  show(getTheme());
  dark?.addEventListener('change', () => getTheme() === 'system' && show('system'));
}

/** After login: the account's look wins over this browser's. */
export function adoptTheme(t: Theme | undefined) {
  if (t && t !== getTheme()) setTheme(t);
}
