// The forms' drafts in the browser: how long they are kept, and what is not one.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { draftStore, dropOldDrafts } from '../../src/ui/lib/draftStore';

const DAY = 24 * 60 * 60_000;
/** As the browser's: what it keeps are its own properties. */
class Kept {
  [key: string]: unknown;
}
Object.defineProperties(Kept.prototype, {
  getItem: { value(this: Kept, k: string) { return this[k] ?? null; } },
  setItem: { value(this: Kept, k: string, v: string) { this[k] = v; } },
  removeItem: { value(this: Kept, k: string) { delete this[k]; } },
});
let kept: Kept;
beforeEach(() => vi.stubGlobal('localStorage', (kept = new Kept())));
afterEach(() => void vi.unstubAllGlobals());

const events = (version = 1) => draftStore<{ name: string }>('play_event_', version);

it('is read back by its own key until its time is up, then it is gone', () => {
  events().save('a', { name: 'Kupa' }, 5000);
  expect(events().read('a', 5000 + 7 * DAY - 1)).toEqual({ name: 'Kupa' });
  expect(events().read('b', 5000)).toBeNull();
  expect(events().read('a', 5000 + 7 * DAY)).toBeNull();
  expect(Object.keys(kept)).toEqual([]);
});

it('one of an earlier shape is not read', () => {
  events(1).save('a', { name: 'Kupa' }, 5000);
  expect(events(2).read('a', 5001)).toBeNull();
  expect(Object.keys(kept)).toEqual([]);
});

it('the old ones go as the app starts, though nobody opens their form; nothing else does', () => {
  events().save('old', { name: 'Kupa' }, 0);
  events().save('new', { name: 'Kupa' }, 3 * DAY);
  draftStore('play_wizard_', 1).save('old', {}, 6 * DAY);
  kept.play_lang = 'hu';
  dropOldDrafts(7 * DAY);
  expect(Object.keys(kept)).toEqual(['play_event_new', 'play_lang']);
});

it('a browser that keeps nothing does no harm', () => {
  const refuse = () => {
    throw new Error('denied');
  };
  vi.stubGlobal('localStorage', new Proxy({}, { get: () => refuse, ownKeys: refuse }));
  events().save('a', { name: 'Kupa' });
  events().drop('a');
  dropOldDrafts();
  expect(events().read('a')).toBeNull();
});
