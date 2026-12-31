import { describe, expect, it } from 'vitest';
import { findLocation, freeSlug, setSlug, slugClashes, slugify } from '../../shared/location/slug';
import type { LocationDoc } from '../../shared/types';

describe('names in the address', () => {
  it('from a name', () => {
    expect(slugify('Csocsó Klub – Pécs!')).toBe('csocso-klub-pecs');
    expect(slugify('Őrült Űrhajó')).toBe('orult-urhajo');
    expect(slugify('Łódź Straße')).toBe('lodz-strasse');
    expect(slugify('Клуб')).toBe('hely');
    expect(slugify('a'.repeat(59) + ' b')).toBe('a'.repeat(59));
  });
  it('one each; a former one stays with its location', () => {
    const a = { id: 'a', name: 'Klub', slug: 'klub' } as LocationDoc;
    const b = { id: 'b', name: 'Klub', slug: freeSlug('Klub', [a]) } as LocationDoc;
    expect(b.slug).toBe('klub-2');
    setSlug(a, freeSlug('Új hely', [a, b], 'a'));
    expect(a).toMatchObject({ slug: 'uj-hely', oldSlugs: ['klub'] });
    expect(freeSlug('Klub', [a, b])).toBe('klub-3');
    for (const k of ['a', 'uj-hely', 'klub']) expect(findLocation([a, b], k)?.id).toBe('a');
    setSlug(a, freeSlug('Klub', [a, b], 'a'));
    expect(a).toMatchObject({ slug: 'klub', oldSlugs: ['uj-hely'] });
    expect(findLocation([a, b], 'nincs')).toBeUndefined();
  });
});

it('of those with the same address the oldest keeps it, the others get free ones', () => {
  const at = (id: string, createdAt: number, slug?: string, oldSlugs?: string[]) => ({ id, name: 'Klub', createdAt, slug, oldSlugs });
  expect(slugClashes([at('a', 1, 'klub'), at('b', 2, 'klub-2'), at('c', 3)])).toEqual([]);
  expect(slugClashes([at('d', 5, 'klub'), at('c', 5, 'klub'), at('b', 2, 'uj', ['klub-3']), at('a', 1, 'klub'), at('e', 9, 'klub-2')])).toEqual([
    { id: 'c', from: 'klub', to: 'klub-4' },
    { id: 'd', from: 'klub', to: 'klub-5' },
  ]);
});
