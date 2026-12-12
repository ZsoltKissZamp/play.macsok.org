import { describe, expect, it } from 'vitest';
import { Fail } from '../../shared/errors';
import * as O from '../../shared/location/official';
import { DEFAULT_SETTINGS, OWN_MAX_TABLES, type LocationDoc } from '../../shared/types';

const T0 = Date.UTC(2026, 11, 10, 12, 0);
const DAY = 24 * 60 * 60_000;

function errKey(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof Fail) return e.key;
    throw e;
  }
  return undefined;
}

function own(extra: Partial<LocationDoc> = {}): LocationDoc {
  return {
    id: 'loc',
    name: 'Garázs',
    address: 'Fő utca 1.',
    createdAt: T0,
    settings: { ...DEFAULT_SETTINGS },
    public: false,
    barOpen: false,
    barChangedAt: T0,
    tables: [{ id: 't1', name: '#1', qrToken: 'q1', active: true }],
    bookings: [],
    queue: [],
    intents: [],
    createdBy: 'u1',
    official: { state: 'none' },
    ...extra,
  };
}

describe('own locations', () => {
  it('a location without the field (an admin made it) is official', () => {
    const d = own({ createdBy: undefined, official: undefined });
    expect(O.isOfficial(d)).toBe(true);
    expect(O.isOfficial(own())).toBe(false);
  });

  it('one per user; deleting your own frees the place, an admin deleting it does not', () => {
    const d = own();
    expect(O.canCreateOwn([d], 'u1')).toBe(false);
    expect(O.canCreateOwn([d], 'u2')).toBe(true);
    expect(O.canCreateOwn([{ ...d, deletedAt: T0, deletedBy: 'u1' }], 'u1')).toBe(true);
    expect(O.canCreateOwn([{ ...d, deletedAt: T0, deletedBy: 'admin' }], 'u1')).toBe(false);
    expect(O.canCreateOwn([{ ...d, official: { state: 'approved' } }], 'u1')).toBe(false);
  });

  it('not official: at most OWN_MAX_TABLES tables, never public', () => {
    const d = own({ tables: Array.from({ length: OWN_MAX_TABLES }, (_, i) => ({ id: `t${i}`, name: `#${i}`, qrToken: `q${i}`, active: true })) });
    expect(errKey(() => O.checkTableRoom(d))).toBe('err_too_many_tables');
    expect(errKey(() => O.checkMayBePublic(d, true))).toBe('err_not_official');
    expect(O.checkMayBePublic(d, false)).toBeUndefined();
    d.official = { state: 'approved' };
    expect(O.checkTableRoom(d)).toBeUndefined();
    expect(O.checkMayBePublic(d, true)).toBeUndefined();
  });

  it('asking: needs a name, an address and an active table', () => {
    expect(errKey(() => O.requestOfficial(own({ address: ' ' }), 'u1', undefined, T0))).toBe('err_official_incomplete');
    expect(errKey(() => O.requestOfficial(own({ tables: [] }), 'u1', undefined, T0))).toBe('err_official_incomplete');
    const d = own();
    O.requestOfficial(d, 'u1', 'Pali garázsa', T0);
    expect(d.official).toEqual({ state: 'pending', note: 'Pali garázsa', requestedAt: T0, requestedBy: 'u1' });
    expect(errKey(() => O.requestOfficial(d, 'u1', undefined, T0))).toBe('err_official_state');
    // An admin's location needs no request.
    expect(errKey(() => O.requestOfficial(own({ official: undefined }), 'u1', undefined, T0))).toBe('err_official_state');
  });

  it('rejected with a reason; asked again a day later', () => {
    const d = own();
    O.requestOfficial(d, 'u1', undefined, T0);
    expect(errKey(() => O.decideOfficial(d, 'reject', 'adm', undefined, T0))).toBe('err_reason_required');
    O.decideOfficial(d, 'reject', 'adm', 'Nincs cím', T0);
    expect(d.official).toMatchObject({ state: 'rejected', reason: 'Nincs cím', decidedBy: 'adm' });
    expect(errKey(() => O.requestOfficial(d, 'u1', undefined, T0 + DAY - 1))).toBe('err_official_wait');
    O.requestOfficial(d, 'u1', undefined, T0 + DAY);
    expect(d.official).toMatchObject({ state: 'pending', reason: 'Nincs cím' });
  });

  it('approved (public when asked), then revoked: not public, not official', () => {
    const d = own();
    O.requestOfficial(d, 'u1', undefined, T0);
    O.decideOfficial(d, 'approve', 'adm', undefined, T0, true);
    expect(d).toMatchObject({ public: true, official: { state: 'approved', decidedBy: 'adm' } });
    expect(errKey(() => O.decideOfficial(d, 'approve', 'adm', undefined, T0))).toBe('err_official_state');
    expect(errKey(() => O.decideOfficial(d, 'reject', 'adm', 'x', T0))).toBe('err_official_state');
    expect(errKey(() => O.decideOfficial(d, 'revoke', 'adm', undefined, T0))).toBe('err_reason_required');
    O.decideOfficial(d, 'revoke', 'adm', 'Bezárt', T0);
    expect(d).toMatchObject({ public: false, official: { state: 'none', reason: 'Bezárt' } });
    // An admin may approve without a request too.
    O.decideOfficial(d, 'approve', 'adm', undefined, T0);
    expect(O.isOfficial(d)).toBe(true);
    expect(d.official?.reason).toBeUndefined();
  });

  it('a renamed official own location is shown to the admins until they have seen it', () => {
    const d = own({ official: { state: 'approved' } });
    O.noteOfficialChange(d, T0);
    expect(d.official?.changedAt).toBe(T0);
    O.decideOfficial(d, 'ack', 'adm', undefined, T0);
    expect(d.official?.changedAt).toBeUndefined();
    // Not for an admin's location, nor one not yet official.
    const a = own({ createdBy: undefined, official: undefined });
    O.noteOfficialChange(a, T0);
    expect(a.official).toBeUndefined();
    const n = own();
    O.noteOfficialChange(n, T0);
    expect(n.official?.changedAt).toBeUndefined();
  });

  it('texts: trimmed, empty is none, too long refused', () => {
    expect(O.officialText('  hi ')).toBe('hi');
    expect(O.officialText('   ')).toBeUndefined();
    expect(O.officialText(undefined)).toBeUndefined();
    expect(errKey(() => O.officialText('x'.repeat(501)))).toBe('err_bad_request');
    expect(errKey(() => O.officialText(5))).toBe('err_bad_request');
  });
});
