// What went wrong in the app, as it is kept and mailed to the admins: without anything that tells
// who it happened to (names, emails, QR codes, invitation keys).

/** One kept problem. */
export interface Problem {
  where: 'browser' | 'server';
  /** The error's own words, cleaned. */
  text: string;
  /** The page's or the endpoint's pattern ("/t/:x"), or what the server was doing. */
  at: string;
  /** Places in the built code: "index-a1b2.js:1:2345". */
  code?: string;
  /** The release that ran on the server. */
  version?: string;
}

const MAX_TEXT = 200;
const MAX_PLACES = 3;

/**
 * An error's text without data: a message may quote what it choked on ("Duplicate entry 'ana@x.hu'").
 * Only the code that "reading 'x'" or Safari's "evaluating 'a.x'" names stays, as that is ours.
 */
export function cleanText(text: string): string {
  return text
    .slice(0, 2000)
    .replace(/\s+/g, ' ')
    .replace(/\b[a-z]+:\/\/\S+/gi, '…')
    .replace(/["“„].*["”“]/g, '"…"')
    .replace(/`.*`/g, '`…`')
    // From the first quote to the last: a name may have an apostrophe in it.
    .replace(/(?<!\b(?:reading|setting|evaluating) )'(?!\)).*'/g, "'…'")
    .replace(/\S+@\S+/g, '…')
    // Keys, ids, numbers of any length that could be a phone or a code.
    .replace(/(?=[\w-]*\d)[\w-]{8,}/g, '…')
    .replace(/\d{4,}/g, '…')
    .trim()
    .slice(0, MAX_TEXT);
}

/** The words of the pages' addresses (src/app/App.tsx); anything else in an address is somebody's or something's. */
const PAGE_WORDS = new Set(
  ('l t e c bar photos events past ranking my-events poster tv edit tournament new login register forgot reset verify rules terms privacy ' +
    'profile feedback admin me stats manage new-location users qr').split(' '),
);

/** "#/e/abc/t/def?x=1" → "/e/:x/t/:x" */
export function pagePattern(address: string): string {
  const path = address.slice(0, 300).replace(/^#/, '').split('?')[0];
  const words = path.split('/').filter(Boolean).slice(0, 8);
  return `/${words.map((w) => (PAGE_WORDS.has(w) ? w : ':x')).join('/')}`;
}

/** Where in the built code it happened, from an error's stack; the rest of the stack is left out. */
export function codePlaces(stack: string): string | undefined {
  const places = [...stack.slice(0, 4000).matchAll(/([\w.-]{1,60}\.(?:js|cjs|mjs|ts|tsx)):(\d{1,7}):(\d{1,7})/g)].map((m) => m[0]);
  return places.slice(0, MAX_PLACES).join(' ← ') || undefined;
}

export interface ProblemGroup extends Problem {
  count: number;
  lastAt: number;
}

/** The same problem once, with how often it came; the most frequent first. `list`: newest first. */
export function groupProblems(list: Array<Problem & { time: number }>): ProblemGroup[] {
  const groups = new Map<string, ProblemGroup>();
  for (const { time, ...p } of list) {
    const key = JSON.stringify([p.where, p.text, p.at, p.version]);
    const had = groups.get(key);
    if (had) had.count++;
    else groups.set(key, { ...p, count: 1, lastAt: time });
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
}
