// What a login gives away to a stranger, and what a stranger's tries do to the owner of the account.
import { scrypt } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { sameAddress, setup, TERMS } from './setup';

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

/** The limits are looked at, not the passwords: a hundred real ones would take seconds. Any password is right meanwhile. */
async function withQuickPasswords(work: () => Promise<void>) {
  const real = vi.mocked(scrypt).getMockImplementation()!;
  vi.mocked(scrypt).mockImplementation(((...args: unknown[]) => (args.at(-1) as (e: null, key: Buffer) => void)(null, Buffer.alloc(32))) as typeof scrypt);
  try {
    await work();
  } finally {
    vi.mocked(scrypt).mockImplementation(real);
  }
}

it('an account has one limit, however its address is written and wherever the tries come from', async () => {
  const s = setup();
  await s.player('anna');
  await withQuickPasswords(async () => {
    const codes: number[] = [];
    for (let i = 0; i < 102; i++) codes.push((await s.app.request('/api/auth/login', sameAddress(i, { password: 'nem ez az' }))).status);
    expect(codes).toEqual([...Array(100).fill(401), 429, 429]);
  });
});

const register = async (s: Api, from: string, i: number) => {
  const headers = { 'content-type': 'application/json', 'x-forwarded-for': from };
  const body = JSON.stringify({ name: `Játékos ${i}`, email: `p${i}@x.hu`, password: 'jelszo123', ...TERMS });
  return (await s.app.request('/api/auth/register', { method: 'POST', headers, body })).status;
};
const MIN = 60_000;

it('a tournament’s players sign up and log in on the bar’s wifi, all from one address', async () => {
  const s = setup();
  await withQuickPasswords(async () => {
    const codes: number[] = [];
    for (let i = 0; i < 64; i++) codes.push(await register(s, '192.0.2.1', i));
    for (let i = 0; i < 64; i++) codes.push((await login(s, '192.0.2.1', `p${i}@x.hu`, 'jelszo123')).status);
    expect(codes).toEqual(Array(128).fill(200));
  });
});

it('one address can neither try passwords nor make accounts without end', async () => {
  const s = setup();
  await withQuickPasswords(async () => {
    const tries: number[] = [];
    for (let i = 0; i < 101; i++) tries.push((await login(s, '192.0.2.1', `nobody${i}@x.hu`, 'jelszo123')).status);
    expect(tries).toEqual([...Array(100).fill(401), 429]);

    // A hundred in ten minutes, but only three hundred in a day.
    let made = 0;
    for (let round = 0; round < 5; round++) {
      let inRound = 0;
      while ((await register(s, '192.0.2.1', made)) === 200) (made++, inRound++);
      expect(inRound).toBe(round < 3 ? 100 : 0);
      s.tick(11 * MIN);
    }
    expect(await register(s, '192.0.2.2', made)).toBe(200);
    s.tick(24 * 60 * MIN);
    expect(await register(s, '192.0.2.1', made + 1)).toBe(200);
  });
});
