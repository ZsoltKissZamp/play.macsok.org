// Where a new user first came from (PLAN.md 17): a table's QR code, an event's link, a booking's
// code, or none (they simply opened the app). The browser keeps the first one as a short token;
// it goes with the sign-up, and the server turns it into ids. Never the whole link: an event's
// invite key is a secret, only that there was one is kept.
import type { Id, SignupSource } from '../types';

export const SOURCE_KINDS = ['table', 'event', 'code', 'direct'] as const;

const ID = /^[A-Za-z0-9_-]{1,80}$/;

/** The token of an address's query (`?t=`, `?e=[&i=]`, `?c=`; nothing: direct); null for the
 * links that come after signing up (verify, reset), which say nothing about where one came from. */
export function sourceToken(search: string): string | null {
  const q = new URLSearchParams(search);
  const t = q.get('t');
  if (t) return ID.test(t) ? `t:${t}` : 'd';
  const e = q.get('e');
  if (e) return ID.test(e) ? `e:${e}${q.get('i') ? ':i' : ''}` : 'd';
  if (q.get('c')) return 'c';
  if (q.get('verify') || q.get('reset')) return null;
  return 'd';
}

export type ParsedSource = { kind: 'table'; qr: string } | { kind: 'event'; eventId: Id; invite: boolean } | { kind: 'code' } | { kind: 'direct' };

/** A token as the client sent it; null if it is not one (then nothing is stored). */
export function parseSourceToken(x: unknown): ParsedSource | null {
  if (typeof x !== 'string' || x.length > 100) return null;
  if (x === 'd') return { kind: 'direct' };
  if (x === 'c') return { kind: 'code' };
  const [k, id, flag, ...rest] = x.split(':');
  if (!id || !ID.test(id) || rest.length) return null;
  if (k === 't' && flag === undefined) return { kind: 'table', qr: id };
  if (k === 'e' && (flag === undefined || flag === 'i')) return { kind: 'event', eventId: id, invite: flag === 'i' };
  return null;
}

/** What is stored, once the ids are found (a table or event that is gone: only the kind). */
export function toSignupSource(
  p: ParsedSource,
  found: { locationId?: Id; tableId?: Id; eventId?: Id },
  at: number,
): SignupSource {
  const s: SignupSource = { kind: p.kind, at };
  if (found.locationId) s.locationId = found.locationId;
  if (p.kind === 'table' && found.tableId) s.tableId = found.tableId;
  if (p.kind === 'event') {
    if (found.eventId) s.eventId = found.eventId;
    if (p.invite) s.invite = true;
  }
  return s;
}

export interface SourceCount {
  kind: SignupSource['kind'] | 'unknown';
  n: number;
}

/** Sign-ups by source, and by location (for the table and event ones), since `from`. */
export function countSources(users: Array<{ createdAt: number; source?: SignupSource }>, from = 0) {
  const kinds = new Map<SourceCount['kind'], number>();
  const locations = new Map<Id, number>();
  let total = 0;
  for (const u of users) {
    if (u.createdAt < from) continue;
    total++;
    const k = u.source?.kind ?? 'unknown';
    kinds.set(k, (kinds.get(k) ?? 0) + 1);
    if (u.source?.locationId) locations.set(u.source.locationId, (locations.get(u.source.locationId) ?? 0) + 1);
  }
  return {
    total,
    kinds: [...SOURCE_KINDS, 'unknown' as const].map((kind) => ({ kind, n: kinds.get(kind) ?? 0 })),
    locations: [...locations].map(([locationId, n]) => ({ locationId, n })).sort((a, b) => b.n - a.n),
  };
}
