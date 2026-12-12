import { describe, expect, it } from 'vitest';
import { Fail } from '../../shared/errors';
import { applyTableInfo, parseTableInfo, sportCounts, sportOf } from '../../shared/location/tableInfo';
import type { Table } from '../../shared/types';

const errKey = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Fail) return e.key;
    throw e;
  }
};
const table = (extra: Partial<Table> = {}): Table => ({ id: 't', name: '#1', qrToken: 'q', active: true, ...extra });

describe('table details', () => {
  it('a table without a sport is a foosball table', () => {
    expect(sportOf(table())).toBe('foosball');
    expect(sportOf(table({ sport: 'teqball' }))).toBe('teqball');
  });

  it('parses the given fields, refuses bad ones', () => {
    expect(parseTableInfo({})).toEqual({});
    expect(
      parseTableInfo({ sport: 'foosball', model: ' Garlando Pro Champion ', equipment: [{ name: 'Garlando Pro labda', count: 2 }, { name: 'Garlando New labda', count: 1 }] }),
    ).toEqual({ sport: 'foosball', model: 'Garlando Pro Champion', equipment: [{ name: 'Garlando Pro labda', count: 2 }, { name: 'Garlando New labda', count: 1 }] });
    expect(parseTableInfo({ model: '  ', note: '' })).toEqual({ model: null, note: null });
    expect(errKey(() => parseTableInfo({ sport: 'chess' }))).toBe('err_bad_request');
    expect(errKey(() => parseTableInfo({ model: 'x'.repeat(81) }))).toBe('err_bad_request');
    expect(errKey(() => parseTableInfo({ equipment: [{ name: 'labda', count: 0 }] }))).toBe('err_bad_request');
    expect(errKey(() => parseTableInfo({ equipment: [{ name: ' ', count: 1 }] }))).toBe('err_bad_request');
    expect(errKey(() => parseTableInfo({ equipment: Array.from({ length: 11 }, () => ({ name: 'a', count: 1 })) }))).toBe('err_bad_request');
  });

  it('writes the details; empty clears them', () => {
    const t = table();
    applyTableInfo(t, parseTableInfo({ sport: 'foosball', model: 'Bonzini', note: 'Kint', equipment: [{ name: 'labda', count: 6 }] }));
    expect(t).toMatchObject({ sport: 'foosball', model: 'Bonzini', note: 'Kint', equipment: [{ name: 'labda', count: 6 }] });
    applyTableInfo(t, parseTableInfo({ model: '', note: '', equipment: [] }));
    expect(t).toEqual(table({ sport: 'foosball' }));
  });

  it('counts the active tables by sport', () => {
    expect(sportCounts([table(), table(), table({ sport: 'teqball' }), table({ sport: 'darts', active: false })])).toEqual([
      { sport: 'foosball', count: 2 },
      { sport: 'teqball', count: 1 },
    ]);
  });
});
