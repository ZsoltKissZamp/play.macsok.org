// The legal side: the terms of use and the privacy notice (versions, what they promise), and
// who runs the service. One place, so the pages, the server and the tests say the same.

/** Bump when the terms or the privacy notice change: everyone accepts again. */
export const TERMS_VERSION = 1;
/** Bump when the first-visit notice changes: it shows again. */
export const NOTICE_VERSION = 1;
/** Signing up is from this age (Romania: the age of digital consent). */
export const MIN_AGE = 16;
/** The log (bookings, reports, rules acceptances with their IP) is kept this long, then deleted. */
export const LOG_RETENTION_DAYS = 730;

/**
 * Who runs the service. ⚠ The fields in [brackets] must be filled in before the pages go out:
 * the law asks for them (Romania: Law 365/2002 on e-commerce; GDPR art. 13).
 */
export const OPERATOR = {
  name: 'MACSOK – Marosvásárhelyi Csocsó Klub',
  legalForm: '[jogi forma, pl. egyesület / asociație]',
  seat: '[székhely címe]',
  registration: '[nyilvántartási szám]',
  taxId: '[adószám / CUI]',
  email: '[kapcsolati e-mail]',
  website: 'https://macsok.org',
  /** Where the server and its database run. */
  hosting: '[tárhelyszolgáltató neve, országa]',
  /** Who sends the emails (verification, password, events). */
  mail: '[e-mail küldő szolgáltató neve]',
  /** The supervisory authority for complaints. */
  authority: 'ANSPDCP – Autoritatea Națională de Supraveghere a Prelucrării Datelor cu Caracter Personal, www.dataprotection.ro',
  court: 'Marosvásárhely (Târgu Mureș)',
};

/** Whether a field is still a placeholder (shown highlighted, so it is not forgotten). */
export const isPlaceholder = (s: string) => s.startsWith('[') && s.endsWith(']');
