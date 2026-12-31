// Translations. Hungarian (hu.ts) is the source: its keys are the Key type, and every other
// language must define all of them (the compiler checks). Values may contain {param}s.
// Each language is its own chunk: the browser downloads only the one in use (main.tsx loads
// it before the first render; setLang loads the new one before switching). The staff's pages' texts
// (staff/) are a chunk of their own too, downloaded with those pages (loadStaffTexts).
import { useSyncExternalStore } from 'react';
import type { ErrKey } from '../../shared/errors';
import { LANG_CODES, type Lang } from '../../shared/langs';
import type { BaseKey, Key } from './hu';

export type { BaseKey, Key } from './hu';
export type { Lang } from '../../shared/langs';
export type Params = Record<string, string | number>;

// Every error the server can send has a text, on every page.
const _errorsTranslated: ErrKey extends BaseKey ? true : never = true;
void _errorsTranslated;

type Dict = Record<Key, string>;

/** `load`: the texts all pages use; `staff`: those of the staff's pages. */
type LangInfo = { label: string; locale: string; load: () => Promise<Partial<Dict>>; staff: () => Promise<Partial<Dict>> };
/** Every language of shared/langs must be here (the compiler checks). */
const INFO: Record<Lang, LangInfo> = {
  hu: { label: 'Magyar', locale: 'hu-HU', load: () => import('./hu').then((m) => m.hu), staff: () => import('./staff/hu').then((m) => m.hu) },
  ro: { label: 'Română', locale: 'ro-RO', load: () => import('./ro').then((m) => m.ro), staff: () => import('./staff/ro').then((m) => m.ro) },
  en: { label: 'English', locale: 'en-GB', load: () => import('./en').then((m) => m.en), staff: () => import('./staff/en').then((m) => m.en) },
  de: { label: 'Deutsch', locale: 'de-DE', load: () => import('./de').then((m) => m.de), staff: () => import('./staff/de').then((m) => m.de) },
  es: { label: 'Español', locale: 'es-ES', load: () => import('./es').then((m) => m.es), staff: () => import('./staff/es').then((m) => m.es) },
  fr: { label: 'Français', locale: 'fr-FR', load: () => import('./fr').then((m) => m.fr), staff: () => import('./staff/fr').then((m) => m.fr) },
  it: { label: 'Italiano', locale: 'it-IT', load: () => import('./it').then((m) => m.it), staff: () => import('./staff/it').then((m) => m.it) },
  pt: { label: 'Português', locale: 'pt-PT', load: () => import('./pt').then((m) => m.pt), staff: () => import('./staff/pt').then((m) => m.pt) },
  nl: { label: 'Nederlands', locale: 'nl-NL', load: () => import('./nl').then((m) => m.nl), staff: () => import('./staff/nl').then((m) => m.nl) },
  pl: { label: 'Polski', locale: 'pl-PL', load: () => import('./pl').then((m) => m.pl), staff: () => import('./staff/pl').then((m) => m.pl) },
  cs: { label: 'Čeština', locale: 'cs-CZ', load: () => import('./cs').then((m) => m.cs), staff: () => import('./staff/cs').then((m) => m.cs) },
  sk: { label: 'Slovenčina', locale: 'sk-SK', load: () => import('./sk').then((m) => m.sk), staff: () => import('./staff/sk').then((m) => m.sk) },
  hr: { label: 'Hrvatski', locale: 'hr-HR', load: () => import('./hr').then((m) => m.hr), staff: () => import('./staff/hr').then((m) => m.hr) },
  sr: { label: 'Srpski', locale: 'sr-Latn-RS', load: () => import('./sr').then((m) => m.sr), staff: () => import('./staff/sr').then((m) => m.sr) },
  sl: { label: 'Slovenščina', locale: 'sl-SI', load: () => import('./sl').then((m) => m.sl), staff: () => import('./staff/sl').then((m) => m.sl) },
  uk: { label: 'Українська', locale: 'uk-UA', load: () => import('./uk').then((m) => m.uk), staff: () => import('./staff/uk').then((m) => m.uk) },
};
export const LANGS: Array<LangInfo & { code: Lang }> = LANG_CODES.map((code) => ({ code, ...INFO[code] }));

/** The dictionaries downloaded so far: the parts that have come, together. */
const dicts: Partial<Record<Lang, Partial<Dict>>> = {};
const loaded = new Map<string, Promise<void>>();
/** The staff's pages were opened: a language switched to brings their texts too. */
let staffWanted = false;

/** Downloads a part of a language (once). */
function loadPart(lang: Lang, part: 'load' | 'staff'): Promise<void> {
  const id = `${lang}:${part}`;
  let p = loaded.get(id);
  if (!p) {
    p = LANGS.find((l) => l.code === lang)!
      [part]()
      .then((d) => void (dicts[lang] = { ...dicts[lang], ...d }))
      .catch((e: unknown) => {
        loaded.delete(id); // tried again next time
        throw e;
      });
    loaded.set(id, p);
  }
  return p;
}

/** Downloads a language (once): its staff's texts too, once those pages were opened. */
export async function loadLang(lang: Lang): Promise<void> {
  await Promise.all([loadPart(lang, 'load'), staffWanted && loadPart(lang, 'staff')]);
}

/** Downloads the staff's pages' texts in the language in use (lazyPages.ts, with those pages). */
export async function loadStaffTexts(): Promise<void> {
  staffWanted = true;
  await loadPart(current, 'staff');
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

/** A word's forms after a number, `{n|player|players}`: as many as the language has, in the order of `formsOf`. */
const FORMS = /\{(\w+)\|([^}]+)\}/g;

/** The kinds of numbers a language tells apart, in the order they come: 1, a few, many. These five find them all in ours. */
export const formsOf = (rules: Intl.PluralRules): string[] => [...new Set([1, 2, 3, 5, 20].map((n) => rules.select(n)))];

function wordFor(lang: Lang, n: number, forms: string[]): string {
  const rules = new Intl.PluralRules(INFO[lang].locale);
  const i = formsOf(rules).indexOf(rules.select(n));
  // A kind that is not among them (a million in Spanish): as the biggest ones.
  return forms[i] ?? forms[forms.length - 1];
}

export function translate(lang: Lang, key: Key | string, params?: Params): string {
  // Until a dictionary arrives (or if it could not be downloaded) the key itself shows.
  const dict = (dicts[lang] ?? dicts[current] ?? {}) as Record<string, string>;
  let s = dict[key] ?? key;
  if (params) {
    s = s.replace(FORMS, (all, k: string, forms: string) => (k in params ? wordFor(lang, Number(params[k]), forms.split('|')) : all));
    for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
  }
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

/** An error's text by its key. One this version does not know (the server is newer than the open page) gets the general one. */
export function errorText(t: T, error: string, params?: Params): string {
  const text = t(error as Key, params);
  return text === error ? t('err_server') : text;
}
