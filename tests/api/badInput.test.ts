// Broken requests: whatever comes, the answer is a message the app has a text for, never a 500.
import { describe, expect, it, vi } from 'vitest';
import { ERR_KEYS } from '../../shared/errors';
import { ENDPOINTS, requestOf } from './endpoints';
import { type World, world } from './world';

const LONG = 'x'.repeat(5000);
/** In place of a field: every other kind of value, and the ones numbers go wrong with. */
const BAD: unknown[] = [null, true, 0, -1, 1.5, 1e300, '', ' ', 'x', LONG, '__proto__', [], [null], [[]], ['x', 1], {}, { a: null }];
/** In place of the whole body. */
const BODIES: unknown[] = [null, true, 5, 'x', [], [null], {}];
/** In an address, in place of an id. */
const IDS = ['x', '__proto__', 'constructor', '%00', '%F0%9F%8F%93', "'%20OR%201=1", LONG.slice(0, 300)];

/** A request with every field, and every field in those, changed to something else. */
function* broken(body: unknown): Generator<unknown> {
  if (!body || typeof body !== 'object') return;
  for (const k of Object.keys(body)) {
    const put = (v: unknown) => Object.assign(Array.isArray(body) ? [...body] : { ...body }, { [k]: v });
    for (const v of BAD) yield put(v);
    for (const inner of broken((body as Record<string, unknown>)[k])) yield put(inner);
  }
}

describe('API: broken requests', () => {
  for (const name of Object.keys(ENDPOINTS).filter((n) => !n.endsWith('/api/health')))
    it(name, async () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const wrong: string[] = [];
      const check = async (w: World, what: unknown, method: string, path: string, body?: unknown, raw?: string) => {
        const res = await w.as('admin', method, path, body, raw);
        const known = res.status < 400 || (ERR_KEYS as readonly string[]).includes(res.error ?? '');
        if (res.status >= 500 || !known) wrong.push(`${res.status} ${res.error} for ${String(JSON.stringify(what)).slice(0, 200)} ${String(errors.mock.lastCall?.[0]).slice(0, 200)}`);
      };
      const { method, path, body } = await requestOf(name, await world('admin'));

      if (body !== undefined) {
        const bodies = [...BODIES, ...broken(body)];
        for (const b of bodies) {
          const w = await world('admin');
          const r = await requestOf(name, w);
          await check(w, b, r.method, r.path, b);
        }
        for (const raw of ['', '{', 'x=1', '\u0000']) await check(await world('admin'), raw, method, path, undefined, raw);
      }
      // Ids that are none, one at a time and all at once.
      const [plain, query] = path.split('?');
      const parts = plain.split('/');
      const route = name.split(' ')[1].split('/');
      const at = route.flatMap((r, i) => (r.startsWith(':') ? [i] : []));
      for (const id of IDS)
        for (const set of [...at.map((i) => [i]), at])
          await check(await world('admin'), { id, set }, method, parts.map((p, i) => (set.includes(i) ? id : p)).join('/') + (query ? `?${query}` : ''), body);
      // And what comes after the question mark.
      for (const k of new URLSearchParams(query).keys())
        for (const v of ['', 'x', '-1', '1e400', 'NaN', '__proto__', '%00', LONG.slice(0, 300)]) await check(await world('admin'), { [k]: v }, method, `${plain}?${k}=${v}`);
      errors.mockRestore();
      expect(wrong).toEqual([]);
      // Longer than usual: the registration hashes a password for each of its many requests.
    }, 20_000);
});
