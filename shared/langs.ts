// The app's languages: the pages (src/i18n), the emails and the notifications (server/mail, server/push).
// A new language is added here first; the compiler then asks for its texts everywhere.
export const LANG_CODES = ['hu', 'ro', 'en', 'de', 'es', 'fr', 'it', 'pt', 'nl', 'pl', 'cs', 'sk', 'hr', 'sr', 'sl', 'uk'] as const;
export type Lang = (typeof LANG_CODES)[number];
export const isLang = (x: unknown): x is Lang => LANG_CODES.includes(x as Lang);
