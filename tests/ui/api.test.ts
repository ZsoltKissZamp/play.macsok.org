// The browser's side of the API: what did not change is the same object, and the server's clock.
import { afterEach, expect, it, vi } from 'vitest';
import { api, ApiError, getMe, onUnsure, serverNow } from '../../src/api';
import { errorText, loadLang, translate, type T } from '../../src/i18n';
import { pollDelay } from '../../src/ui/lib/hooks';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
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

it('an answer that is not JSON is not a lost connection, in Safari either', async () => {
  // Safari's error for an empty body is no SyntaxError, only called one.
  vi.spyOn(Response.prototype, 'json').mockImplementation(async function (this: Response) {
    const text = await this.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new DOMException('The string did not match the expected pattern.', 'SyntaxError');
    }
  });
  const fetched = vi.fn();
  fetched.mockResolvedValueOnce(answer({ n: 1 }, { etag: 'W/"s"' }));
  fetched.mockResolvedValueOnce(answer(null, { etag: 'W/"s"' }, 304));
  fetched.mockResolvedValueOnce(new Response('<h1>Bad gateway</h1>', { status: 502 }));
  vi.stubGlobal('fetch', fetched);
  const first = await api('GET', '/safari');
  expect(first).toEqual({ n: 1 });
  expect(await api('GET', '/safari')).toBe(first);
  await expect(api('GET', '/safari')).rejects.toMatchObject({ key: 'err_server', status: 502 });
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

/** A server that never answers; `asked`: what it was asked. */
function silent() {
  vi.useFakeTimers();
  const asked: string[] = [];
  vi.stubGlobal('fetch', (path: string, init: RequestInit) => {
    asked.push(`${init.method} ${path}`);
    return new Promise((_, no) => init.signal!.addEventListener('abort', () => no(init.signal!.reason)));
  });
  /** The error's key, or that it still waits after so many seconds. */
  const after = async (seconds: number, call: Promise<unknown>) => {
    let is = 'waits';
    call.catch((e: ApiError) => (is = e.key));
    await vi.advanceTimersByTimeAsync(seconds * 1000);
    return is;
  };
  return { asked, after };
}

it('a question without an answer is given up; a change waits longer, and longer still with a picture', async () => {
  const { after } = silent();
  expect(await after(14, api('GET', '/x'))).toBe('waits');
  expect(await after(16, api('GET', '/x'))).toBe('err_network');
  expect(await after(29, api('POST', '/x', {}))).toBe('waits');
  expect(await after(31, api('POST', '/x', {}))).toBe('err_no_answer');
  const picture = { data: 'x'.repeat(1_000_000) };
  expect(await after(65, api('POST', '/x', picture))).toBe('waits');
  expect(await after(75, api('POST', '/x', picture))).toBe('err_no_answer');
});

it('a change that got no answer may have been made: what is shown is asked again', async () => {
  const { asked, after } = silent();
  const told = vi.fn();
  const off = onUnsure(told);
  await after(16, api('GET', '/x'));
  expect(told).not.toHaveBeenCalled();
  await after(31, api('PATCH', '/x', {}));
  expect(told).toHaveBeenCalledOnce();
  expect(asked).toEqual(['GET /api/x', 'PATCH /api/x', 'GET /api/me']);
  off();
});

it('an answer broken off halfway is not a success with nothing in it', async () => {
  const broken = () => new Response(new ReadableStream({ start: (c) => c.error(new TypeError('connection lost')) }), { status: 200 });
  vi.stubGlobal('fetch', async () => broken());
  await expect(api('GET', '/x')).rejects.toMatchObject({ key: 'err_network' });
  await expect(api('POST', '/x')).rejects.toMatchObject({ key: 'err_no_answer' });
  // Never sent: nothing to look after.
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
  await expect(api('POST', '/x')).rejects.toMatchObject({ key: 'err_network' });
});

it('an error this version does not know has a text too', async () => {
  await loadLang('hu');
  const t = ((key: string, params) => translate('hu', key, params)) as T;
  expect(errorText(t, 'err_from_tomorrow')).toBe('Szerverhiba. Próbáld újra később.');
  expect(errorText(t, 'err_network')).toBe('Nincs kapcsolat a szerverrel.');
});
