// The browser's side of the API: what did not change is the same object, and the server's clock.
import { afterEach, expect, it, vi } from 'vitest';
import { api, ApiError, getMe, serverNow } from '../../src/api';
import { pollDelay } from '../../src/ui/lib/hooks';

afterEach(() => vi.unstubAllGlobals());
const answer = (body: unknown, headers: Record<string, string>, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers });

it('asks with the tag of the answer it has; "not changed" gives the same object and the new time', async () => {
  const at = Date.now() + 5_000_000;
  const fetched = vi.fn();
  fetched.mockResolvedValueOnce(answer({ n: 1, serverNow: at }, { etag: 'W/"a"', 'server-now': String(at) }));
  fetched.mockResolvedValueOnce(answer(null, { etag: 'W/"a"', 'server-now': String(at + 60_000) }, 304));
  fetched.mockResolvedValueOnce(answer({ n: 2, serverNow: at }, { etag: 'W/"b"' }));
  fetched.mockResolvedValueOnce(answer({ error: 'err_not_found' }, {}, 404));
  vi.stubGlobal('fetch', fetched);
  const first = await api('GET', '/x');
  expect(Math.abs(serverNow() - at)).toBeLessThan(2000);
  expect(await api('GET', '/x')).toBe(first);
  expect(Math.abs(serverNow() - at - 60_000)).toBeLessThan(2000);
  expect(await api('GET', '/x')).toMatchObject({ n: 2 });
  expect(fetched.mock.calls.map((c) => c[1].headers['if-none-match'])).toEqual([undefined, 'W/"a"', 'W/"a"']);
  await expect(api('GET', '/x')).rejects.toBeInstanceOf(ApiError);
});

it('a server that cannot be reached is asked less often, down to a minute; slower polls stay as they are', () => {
  expect([0, 1, 2, 3, 4, 5, 9].map((n) => pollDelay(3000, n))).toEqual([3000, 6000, 12_000, 24_000, 48_000, 60_000, 60_000]);
  expect(pollDelay(120_000, 3)).toBe(120_000);
});

it('an answer about the user that was asked for before the last one arrived does not put the older state back', async () => {
  const about = (name: string) => answer({ barOf: [], serverNow: 1, user: { name } }, {});
  const waiting: Array<(r: Response) => void> = [];
  vi.stubGlobal('fetch', () => new Promise<Response>((ok) => waiting.push(ok)));
  const shown = () => getMe()?.user?.name;
  const slow = api('GET', '/me');
  const fresh = api('GET', '/me');
  waiting[1](about('new'));
  await fresh;
  waiting[0](about('old'));
  await slow;
  expect(shown()).toBe('new');
  // What an action answers always counts, and what was asked for before it does not.
  const action = api('POST', '/me');
  const during = api('GET', '/me');
  waiting[2](about('changed'));
  await action;
  waiting[3](about('new'));
  await during;
  expect(shown()).toBe('changed');
});
