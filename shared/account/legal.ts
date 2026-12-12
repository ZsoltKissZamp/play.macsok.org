// The legal side: the terms of use and the privacy notice (versions, what they promise), and
// who runs the service. One place, so the pages, the server and the tests say the same.

/** Bump when the terms or the privacy notice change: everyone accepts again. */
export const TERMS_VERSION = 2;
/** Bump when the first-visit notice changes: it shows again. */
export const NOTICE_VERSION = 1;
/** Signing up is from this age (Romania: the age of digital consent). */
export const MIN_AGE = 16;
/** The log (bookings, reports, rules acceptances with their IP) is kept this long, then deleted. */
export const LOG_RETENTION_DAYS = 730;

/**
 * Who runs the service. The club is not registered yet: until it is, the pages say so instead of
 * the legal form, seat, registration number and tax ID. Once registered, fill those in (the law
 * asks for them: Romania, Law 365/2002 on e-commerce; GDPR art. 13) and set `registered`.
 */
export const OPERATOR = {
  name: 'MACSOK – Marosvásárhelyi Csocsó Klub',
  /** Registered as a legal person: the fields below are shown. */
  registered: false,
  /** The app is in its alpha test: mostly friends for now, but anyone is welcome. */
  alpha: true,
  legalForm: '[jogi forma, pl. egyesület / asociație]',
  seat: '[székhely címe]',
  registration: '[nyilvántartási szám]',
  taxId: '[adószám / CUI]',
  email: 'info@macsok.org',
  /**
   * Until the club is registered, a person runs the service and is the data controller (GDPR
   * art. 4(7)); once it is registered, the club is.
   */
  controller: { name: 'Kiss Zsolt', email: 'dzsingis@gmail.com' },
  website: 'https://macsok.org',
  /** Where the server and its database run. */
  hosting: 'berlinhosting.de',
  /** Who sends the emails (verification, password, events). */
  mail: 'berlinhosting.de (macsok.org domain)',
  /** The supervisory authority for complaints. */
  authority: 'ANSPDCP – Autoritatea Națională de Supraveghere a Prelucrării Datelor cu Caracter Personal, www.dataprotection.ro',
  court: 'Marosvásárhely (Târgu Mureș)',
};

/** Whether a field is still a placeholder (shown highlighted, so it is not forgotten). */
export const isPlaceholder = (s: string) => s.startsWith('[') && s.endsWith(']');
