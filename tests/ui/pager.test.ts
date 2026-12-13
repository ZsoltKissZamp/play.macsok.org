import { expect, it } from 'vitest';
import { pageIn, pageNumbers, pageOf } from '../../src/ui/components/Pager';

const at = (page: number, size = 5) => ({ page, size, go: () => undefined, resize: () => undefined });

it('a list a page at a time; after the end, the last page', () => {
  const list = Array.from({ length: 12 }, (_, i) => i);
  expect(pageOf(list, at(0))).toEqual([0, 1, 2, 3, 4]);
  expect(pageOf(list, at(2))).toEqual([10, 11]);
  expect(pageOf(list, at(7))).toEqual([10, 11]);
  expect(pageIn(at(3), 0)).toBe(0);
});

it('the page numbers: both ends and the ones around, with the gaps', () => {
  expect(pageNumbers(0, 3)).toEqual([0, 1, 2]);
  expect(pageNumbers(0, 10)).toEqual([0, 1, null, 9]);
  expect(pageNumbers(5, 10)).toEqual([0, null, 4, 5, 6, null, 9]);
  expect(pageNumbers(3, 5)).toEqual([0, 1, 2, 3, 4]);
});
