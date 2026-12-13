// Translations. Hungarian (hu.ts) is the source: its keys are the Key type, and every other
// language must define all of them (the compiler checks). Values may contain {param}s.
// Each language is its own chunk: the browser downloads only the one in use (main.tsx loads
// it before the first render; setLang loads the new one before switching).
import { useSyncExternalStore } from 'react';
import type { ErrKey } from '../../shared/errors';
import type { Key } from './hu';

export type { Key } from './hu';
export type Lang = 'hu' | 'ro' | 'en' | 'de' | 'es' | 'fr' | 'it' | 'pt' | 'nl' | 'pl' | 'cs' | 'sk' | 'hr' | 'sr' | 'sl' | 'uk';
export type Params = Record<string, string | number>;

// Every error the server can send has a text.
const _errorsTranslated: ErrKey extends Key ? true : never = true;
void _errorsTranslated;

type Dict = Record<Key, string>;

export const LANGS: Array<{ code: Lang; label: string; locale: string; load: () => Promise<Dict> }> = [
  { code: 'hu', label: 'Magyar', locale: 'hu-HU', load: () => import('./hu').then((m) => m.hu) },
  { code: 'ro', label: 'Română', locale: 'ro-RO', load: () => import('./ro').then((m) => m.ro) },
  { code: 'en', label: 'English', locale: 'en-GB', load: () => import('./en').then((m) => m.en) },
  { code: 'de', label: 'Deutsch', locale: 'de-DE', load: () => import('./de').then((m) => m.de) },
  { code: 'es', label: 'Español', locale: 'es-ES', load: () => import('./es').then((m) => m.es) },
  { code: 'fr', label: 'Français', locale: 'fr-FR', load: () => import('./fr').then((m) => m.fr) },
  { code: 'it', label: 'Italiano', locale: 'it-IT', load: () => import('./it').then((m) => m.it) },
  { code: 'pt', label: 'Português', locale: 'pt-PT', load: () => import('./pt').then((m) => m.pt) },
  { code: 'nl', label: 'Nederlands', locale: 'nl-NL', load: () => import('./nl').then((m) => m.nl) },
  { code: 'pl', label: 'Polski', locale: 'pl-PL', load: () => import('./pl').then((m) => m.pl) },
  { code: 'cs', label: 'Čeština', locale: 'cs-CZ', load: () => import('./cs').then((m) => m.cs) },
  { code: 'sk', label: 'Slovenčina', locale: 'sk-SK', load: () => import('./sk').then((m) => m.sk) },
  { code: 'hr', label: 'Hrvatski', locale: 'hr-HR', load: () => import('./hr').then((m) => m.hr) },
  { code: 'sr', label: 'Srpski', locale: 'sr-Latn-RS', load: () => import('./sr').then((m) => m.sr) },
  { code: 'sl', label: 'Slovenščina', locale: 'sl-SI', load: () => import('./sl').then((m) => m.sl) },
  { code: 'uk', label: 'Українська', locale: 'uk-UA', load: () => import('./uk').then((m) => m.uk) },
];

/** The dictionaries downloaded so far. */
const dicts: Partial<Record<Lang, Dict>> = {};

/** Downloads a language (once). */
export async function loadLang(lang: Lang): Promise<void> {
  if (!dicts[lang]) dicts[lang] = await LANGS.find((l) => l.code === lang)!.load();
}

const STORE_KEY = 'play-lang';

/** The browser's first preferred language we have; English when we have none of them. */
export function detectLang(prefs: readonly string[] = typeof navigator === 'undefined' ? [] : navigator.languages ?? []): Lang {
  for (const p of prefs) {
    const base = p.split('-')[0].toLowerCase();
    const l = LANGS.find((x) => x.code === base);
    if (l) return l.code;
  }
  return 'en';
}

let current: Lang = (() => {
  const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORE_KEY);
  return LANGS.some((l) => l.code === saved) ? (saved as Lang) : detectLang();
})();
const listeners = new Set<() => void>();

/** Switches language once its dictionary is downloaded. */
export async function setLang(lang: Lang): Promise<void> {
  await loadLang(lang);
  current = lang;
  localStorage.setItem(STORE_KEY, lang);
  document.documentElement.lang = lang;
  listeners.forEach((f) => f());
}
export const getLang = () => current;

export function translate(lang: Lang, key: Key | string, params?: Params): string {
  // Until a dictionary arrives (or if it could not be downloaded) the key itself shows.
  const dict = (dicts[lang] ?? dicts[current] ?? {}) as Record<string, string>;
  let s = dict[key] ?? key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    () => current,
  );
}

export type T = ((key: Key, params?: Params) => string) & { lang: Lang; locale: string };

export function useT(): T {
  const lang = useLang();
  const t = ((key: Key, params?: Params) => translate(lang, key, params)) as T;
  t.lang = lang;
  t.locale = LANGS.find((l) => l.code === lang)!.locale;
  return t;
}
