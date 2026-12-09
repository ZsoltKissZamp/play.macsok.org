// Translations. Hungarian (hu.ts) is the source: its keys are the Key type, and every other
// language must define all of them (the compiler checks). Values may contain {param}s.
import { useSyncExternalStore } from 'react';
import type { ErrKey } from '../../shared/errors';
import { cs } from './cs';
import { de } from './de';
import { en } from './en';
import { es } from './es';
import { fr } from './fr';
import { hu, type Key } from './hu';
import { it } from './it';
import { nl } from './nl';
import { pl } from './pl';
import { pt } from './pt';
import { ro } from './ro';
import { sk } from './sk';

export type { Key } from './hu';
export type Lang = 'hu' | 'ro' | 'en' | 'de' | 'es' | 'fr' | 'it' | 'pt' | 'nl' | 'pl' | 'cs' | 'sk';
export type Params = Record<string, string | number>;

// Every error the server can send has a text.
const _errorsTranslated: ErrKey extends Key ? true : never = true;
void _errorsTranslated;

export const LANGS: Array<{ code: Lang; label: string; locale: string; dict: Record<Key, string> }> = [
  { code: 'hu', label: 'Magyar', locale: 'hu-HU', dict: hu },
  { code: 'ro', label: 'Română', locale: 'ro-RO', dict: ro },
  { code: 'en', label: 'English', locale: 'en-GB', dict: en },
  { code: 'de', label: 'Deutsch', locale: 'de-DE', dict: de },
  { code: 'es', label: 'Español', locale: 'es-ES', dict: es },
  { code: 'fr', label: 'Français', locale: 'fr-FR', dict: fr },
  { code: 'it', label: 'Italiano', locale: 'it-IT', dict: it },
  { code: 'pt', label: 'Português', locale: 'pt-PT', dict: pt },
  { code: 'nl', label: 'Nederlands', locale: 'nl-NL', dict: nl },
  { code: 'pl', label: 'Polski', locale: 'pl-PL', dict: pl },
  { code: 'cs', label: 'Čeština', locale: 'cs-CZ', dict: cs },
  { code: 'sk', label: 'Slovenčina', locale: 'sk-SK', dict: sk },
];

const STORE_KEY = 'play-lang';

export function detectLang(prefs: readonly string[] = typeof navigator === 'undefined' ? [] : navigator.languages ?? []): Lang {
  for (const p of prefs) {
    const base = p.split('-')[0].toLowerCase();
    const l = LANGS.find((x) => x.code === base);
    if (l) return l.code;
  }
  return 'hu';
}

let current: Lang = (() => {
  const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORE_KEY);
  return LANGS.some((l) => l.code === saved) ? (saved as Lang) : detectLang();
})();
const listeners = new Set<() => void>();

export function setLang(lang: Lang) {
  current = lang;
  localStorage.setItem(STORE_KEY, lang);
  document.documentElement.lang = lang;
  listeners.forEach((f) => f());
}
export const getLang = () => current;

export function translate(lang: Lang, key: Key | string, params?: Params): string {
  const dict = LANGS.find((l) => l.code === lang)!.dict;
  let s = (dict as Record<string, string>)[key] ?? (hu as Record<string, string>)[key] ?? key;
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
