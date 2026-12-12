import { describe, expect, it } from 'vitest';
import { docCache } from '../../server/docCache';

describe('docCache', () => {
  it('reads only what changed, in the order asked, and keeps a limited number', async () => {
    const db = new Map([['a', { rev: 1, n: 1 }], ['b', { rev: 1, n: 2 }], ['c', { rev: 1, n: 3 }]]);
    const reads: string[][] = [];
    const cache = docCache<{ n: number }>(async (ids) => {
      reads.push(ids);
      return ids.flatMap((id) => (db.has(id) ? [{ id, rev: db.get(id)!.rev, doc: { n: db.get(id)!.n } }] : []));
    }, 3);
    const rows = () => [...db].map(([id, x]) => ({ id, rev: x.rev }));
    expect(await cache.get(rows())).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
    expect((await cache.get(rows().reverse())).map((x) => x.n)).toEqual([3, 2, 1]);
    expect(reads).toEqual([['a', 'b', 'c']]);
    db.set('b', { rev: 2, n: 20 });
    const list = await cache.get(rows());
    expect(list.map((x) => x.n)).toEqual([1, 20, 3]);
    expect(reads.at(-1)).toEqual(['b']);
    expect(() => (list[0].n = 5)).toThrow(); // shared: read only
    // Deleted between the two queries.
    expect(await cache.get([...rows(), { id: 'gone', rev: 1 }])).toHaveLength(3);
    db.set('d', { rev: 1, n: 4 });
    expect(await cache.get(rows())).toHaveLength(4); // all of them, though only 3 are kept
    reads.length = 0;
    await cache.get([{ id: 'd', rev: 1 }]);
    expect(reads).toEqual([]);
  });
});
