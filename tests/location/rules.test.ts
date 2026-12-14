// The rest of a location's rules: what the official approval, the address and the tables refuse.
import { describe, expect, it } from 'vitest';
import { Fail } from '../../shared/errors';
import { clock, parseExceptions } from '../../shared/location/hours';
import * as O from '../../shared/location/official';
import { setSlug } from '../../shared/location/slug';
import { sportOf } from '../../shared/location/tableInfo';
import { parseTypeInput } from '../../shared/location/tableTypes';
import { aLocation } from '../helpers/docs';

const key = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Fail) return e.key;
    throw e;
  }
};
const T = 1_000_000_000;

describe('a location', () => {
  it('the official approval is withdrawn only from one that has it', () => {
    const d = aLocation('l', { official: { state: 'pending' } });
    expect(key(() => O.decideOfficial(d, 'revoke', 'adm', 'ok', T))).toBe('err_official_state');
    // Seen, at one that was never asked about: nothing to do.
    const old = aLocation('l');
    O.decideOfficial(old, 'ack', 'adm', undefined, T);
    expect(old.official).toBeUndefined();
  });

  it('asked again a day after the refusal; one refused before its time was kept: at once', () => {
    const d = (official: object) => aLocation('l', { address: 'Fő tér 1.', official: { state: 'rejected', ...official } });
    expect(key(() => O.requestOfficial(d({ decidedAt: T }), 'a', undefined, T + O.REQUEST_AGAIN_AFTER - 1))).toBe('err_official_wait');
    expect(key(() => O.requestOfficial(d({ decidedAt: T }), 'a', undefined, T + O.REQUEST_AGAIN_AFTER))).toBeUndefined();
    expect(key(() => O.requestOfficial(d({}), 'a', undefined, T))).toBeUndefined();
  });

  it('its address: the same one changes nothing, the first one leaves nothing behind', () => {
    const d = aLocation('l');
    setSlug(d, 'klub');
    expect(d).toMatchObject({ slug: 'klub' });
    expect(d).not.toHaveProperty('oldSlugs');
    setSlug(d, 'uj');
    setSlug(d, 'uj');
    expect(d.oldSlugs).toEqual(['klub']);
  });

  it('a table type whose full name is too long', () => {
    expect(key(() => parseTypeInput({ brand: 'b'.repeat(40), model: 'm'.repeat(40) }))).toBe('err_bad_request');
    expect(key(() => parseTypeInput({ brand: 'b'.repeat(39), model: 'm'.repeat(40) }))).toBeUndefined();
    expect(sportOf({})).toBe('foosball');
  });

  it('days off in order: by the first day, then the shorter one', () => {
    const x = (from: string, to: string) => ({ from, to, hours: null });
    const list = [x('2026-12-31', '2026-12-31'), x('2026-12-24', '2026-12-31'), x('2026-12-24', '2026-12-24')];
    expect(parseExceptions(list, '2026-12-01')).toEqual([list[2], list[1], list[0]]);
    expect([0, 65, 1439].map(clock)).toEqual(['00:00', '01:05', '23:59']);
  });
});
