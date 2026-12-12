import { describe, expect, it } from 'vitest';
import { Fail } from '../../shared/errors';
import { catalogLabels, catalogs, checkNewType, parseTypeInput, typeLabel } from '../../shared/location/tableTypes';
import type { Sport, TableType } from '../../shared/types';

const errKey = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Fail) return e.key;
    throw e;
  }
};
const entry = (brand: string, model: string, status: TableType['status'], sport?: Sport): TableType => ({
  id: `${brand}${model}`,
  brand,
  model,
  status,
  createdAt: 1,
  ...(sport ? { sport } : {}),
});

describe('table types', () => {
  it('per sport: the built-in brands and the approved entries, sorted, once each', () => {
    expect(catalogLabels([], 'foosball')).toEqual(['Bonzini', 'Garlando', 'Leonhart', 'Tornado']);
    // One well-known brand for every other sport.
    const all = catalogs([]);
    expect(all).toMatchObject({ table_tennis: ['Butterfly'], teqball: ['Teqball'], billiards: ['Brunswick'], darts: ['Winmau'], air_hockey: ['Dynamo'], other: [] });
    const own = [entry('Garlando', 'Pro Champion', 'approved'), entry('Ullrich', 'Sport', 'pending'), entry('Bonzini', '', 'approved'), entry('Stiga', '', 'approved', 'table_tennis')];
    expect(catalogLabels(own, 'foosball')).toEqual(['Bonzini', 'Garlando', 'Garlando Pro Champion', 'Leonhart', 'Tornado']);
    expect(catalogLabels(own, 'table_tennis')).toEqual(['Butterfly', 'Stiga']);
  });

  it('a request: sport, brand and model tidied; no second one of the same in that sport', () => {
    expect(parseTypeInput({ brand: '  Garlando ', model: ' Pro   Champion ' })).toEqual({ sport: 'foosball', brand: 'Garlando', model: 'Pro Champion', note: undefined });
    expect(parseTypeInput({ sport: 'darts', brand: 'Unicorn' })).toMatchObject({ sport: 'darts', brand: 'Unicorn' });
    expect(typeLabel({ brand: 'Garlando', model: '' })).toBe('Garlando');
    expect(errKey(() => parseTypeInput({ brand: 'G' }))).toBe('err_bad_request');
    expect(errKey(() => parseTypeInput({ sport: 'chess', brand: 'Garlando' }))).toBe('err_bad_request');
    expect(errKey(() => parseTypeInput({ brand: 'Garlando', model: 5 }))).toBe('err_bad_request');
    expect(errKey(() => checkNewType('foosball', 'garlando', []))).toBe('err_type_exists');
    // The same brand for another sport is a new type.
    expect(checkNewType('table_tennis', 'Garlando', [])).toBeUndefined();
    expect(errKey(() => checkNewType('foosball', 'Ullrich Sport', [entry('Ullrich', 'Sport', 'pending')]))).toBe('err_type_exists');
    expect(checkNewType('foosball', 'Ullrich Sport', [entry('Ullrich', 'Sport', 'rejected')])).toBeUndefined();
  });
});
