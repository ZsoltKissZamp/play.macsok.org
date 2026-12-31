// What a login gives away to a stranger, and what a stranger's tries do to the owner of the account.
import { scrypt } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { sameAddress, setup } from './setup';

vi.mock('node:crypto', async (original) => {
  const crypto = await original<typeof import('node:crypto')>();
  return { ...crypto, scrypt: vi.fn(crypto.scrypt) };
});

type Api = ReturnType<typeof setup>;
/** A login from the given network; its status and error. */
async function login(s: Api, from: string, email: string, password: string) {
  const headers = { 'content-type': 'application/json', 'x-forwarded-for': from };
  const r = await s.app.request('/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ email, password }) });
  return { status: r.status, error: ((await r.json()) as { error?: string }).error };
}

it('a refused login does the same work whoever it is for: the time it takes tells nothing', async () => {
  const s = setup();
  for (const name of ['anna', 'gabi', 'dani']) await s.player(name);
  const change = async (name: string, patch: object) => s.storage.updateUser((await s.storage.getUserByEmail(`${name}@x.hu`))!.id, (u) => ({ ...u, ...patch }));
  await change('gabi', { passwordHash: '', googleSub: 'g1' }); // only ever came by Google
  await change('dani', { deletingAt: 1 });

  for (const name of ['anna', 'gabi', 'dani', 'nobody']) {
    vi.mocked(scrypt).mockClear();
    expect(await login(s, '192.0.2.1', `${name}@x.hu`, 'nem ez az')).toEqual({ status: 401, error: 'err_bad_login' });
    expect(vi.mocked(scrypt), name).toHaveBeenCalledTimes(1);
  }
  // Without a password there is none that fits.
  expect((await login(s, '192.0.2.1', 'gabi@x.hu', '')).status).toBe(401);
});

it('a stranger who used up the tries does not lock the owner out', async () => {
  const s = setup();
  await s.player('anna');
  const tries = await Promise.all(Array.from({ length: 25 }, () => login(s, '192.0.2.1', 'anna@x.hu', 'nem ez az')));
  expect(tries.filter((x) => x.status === 429)).toHaveLength(5);
  expect((await login(s, '192.0.2.2', 'anna@x.hu', 'jelszo123')).status).toBe(200);
});

it('an account has one limit, however its address is written and wherever the tries come from', async () => {
  const s = setup();
  await s.player('anna');
  // The limit is looked at, not the password: a hundred real ones would take seconds.
  const real = vi.mocked(scrypt).getMockImplementation()!;
  vi.mocked(scrypt).mockImplementation(((...args: unknown[]) => (args.at(-1) as (e: null, key: Buffer) => void)(null, Buffer.alloc(32))) as typeof scrypt);
  try {
    const codes: number[] = [];
    for (let i = 0; i < 102; i++) codes.push((await s.app.request('/api/auth/login', sameAddress(i, { password: 'nem ez az' }))).status);
    expect(codes).toEqual([...Array(100).fill(401), 429, 429]);
  } finally {
    vi.mocked(scrypt).mockImplementation(real);
  }
});
