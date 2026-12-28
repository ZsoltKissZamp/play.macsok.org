// The tournament wizard's draft: who plays when it is gone on with, and how long it is kept.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type Draft, dropDraft, playersNow, readDraft, saveDraft } from '../../src/ui/pages/tournament/draft';

const store = new Map<string, string>();
beforeEach(() =>
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) }),
);
afterEach(() => (vi.unstubAllGlobals(), store.clear()));

const draft = { selected: ['a', 'b', 'x'], here: ['a', 'b', 'c'] } as Draft;

it('the players: without who left, with who has come since; one taken out or added by hand stays so', () => {
  const listed = ['a', 'b', 'c', 'd', 'x'];
  expect(playersNow(draft, listed, ['a', 'b', 'c'])).toEqual(['a', 'b', 'x']);
  expect(playersNow(draft, listed, ['b', 'c', 'd'])).toEqual(['b', 'x', 'd']);
  expect(playersNow(draft, ['a', 'b', 'c'], ['a', 'b', 'c', 'x'])).toEqual(['a', 'b', 'x']);
});

it('kept for a day, for its own event; what is not a draft is none', () => {
  saveDraft('e1', draft, 1000);
  expect(readDraft('e1', 2000)).toEqual(draft);
  expect(readDraft('e2', 2000)).toBeNull();
  expect(readDraft('e1', 1000 + 25 * 3_600_000)).toBeNull();
  expect(store.size).toBe(0);
  store.set('play_wizard_e1', '{');
  expect(readDraft('e1')).toBeNull();
  dropDraft('e1');
  expect(store.size).toBe(0);
});
