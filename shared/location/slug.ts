// A location's address is made of its name: /l/teszt-klub instead of its id. The ids stay what
// everything is stored under, and work in an address too.
import type { Id, LocationDoc } from '../types';

const LETTERS: Record<string, string> = { ł: 'l', ß: 'ss', đ: 'd', ð: 'd', ø: 'o', æ: 'ae', œ: 'oe', ı: 'i', þ: 'th' };

/** "Csocsó Klub – Pécs" → "csocso-klub-pecs". A name with nothing to use from: "hely". */
export const slugify = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[łßđðøæœıþ]/g, (x) => LETTERS[x])
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '') || 'hely';

type Named = Pick<LocationDoc, 'id' | 'name' | 'slug' | 'oldSlugs'>;

/** A free one for this name: the second "Klub" is klub-2. The former ones of others stay theirs. */
export function freeSlug(name: string, all: Named[], self?: Id): string {
  const taken = new Set(all.filter((d) => d.id !== self).flatMap((d) => [d.id, ...(d.slug ? [d.slug] : []), ...(d.oldSlugs ?? [])]));
  const base = slugify(name);
  let s = base;
  for (let n = 2; taken.has(s); n++) s = `${base}-${n}`;
  return s;
}

/** The new one after a rename; links with the former one go on working. */
export function setSlug(doc: LocationDoc, slug: string): void {
  if (doc.slug === slug) return;
  const old = [...(doc.oldSlugs ?? []), ...(doc.slug ? [doc.slug] : [])].filter((x) => x !== slug);
  doc.slug = slug;
  if (old.length) doc.oldSlugs = [...new Set(old)];
  else delete doc.oldSlugs;
}

/** By id, by its address, or by a former one. */
export const findLocation = <T extends Named>(all: T[], key: string): T | undefined =>
  all.find((d) => d.id === key) ?? all.find((d) => d.slug === key) ?? all.find((d) => d.oldSlugs?.includes(key));
