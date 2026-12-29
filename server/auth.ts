// Passwords, sessions and email tokens. Sessions are signed cookies (HMAC), not rows:
// bumping a user's sessionVersion logs them out everywhere.
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { Id } from '../shared/types';

const scryptAsync = (pw: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => scrypt(pw, salt, 32, { N: 16384, r: 8, p: 1 }, (e, key) => (e ? reject(e) : resolve(key))));

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64url')}$${(await scryptAsync(pw, salt)).toString('base64url')}`;
}

export async function checkPassword(pw: string, stored: string): Promise<boolean> {
  const [kind, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64url');
  const got = await scryptAsync(pw, Buffer.from(salt, 'base64url'));
  return want.length === got.length && timingSafeEqual(want, got);
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('base64url');
export const newKey = (bytes = 18) => randomBytes(bytes).toString('base64url');

export class Signer {
  constructor(private readonly secret: string) {}

  private mac(payload: string) {
    return createHmac('sha256', this.secret).update(payload).digest('base64url');
  }

  /** `parts` joined with dots, then signed. Parts must not contain dots. */
  sign(...parts: Array<string | number>): string {
    const payload = parts.join('.');
    return `${payload}.${this.mac(payload)}`;
  }

  /** The parts, if the signature is right. */
  verify(token: string | undefined): string[] | null {
    if (!token) return null;
    const i = token.lastIndexOf('.');
    if (i < 0) return null;
    const payload = token.slice(0, i);
    const want = Buffer.from(this.mac(payload));
    const got = Buffer.from(token.slice(i + 1));
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    return payload.split('.');
  }

  // User session cookie: u.<userId>.<sessionVersion>
  session(userId: Id, version: number) {
    return this.sign('u', userId, version);
  }
  readSession(token: string | undefined): { userId: Id; version: number } | null {
    const p = this.verify(token);
    return p && p[0] === 'u' && p.length === 3 ? { userId: p[1], version: Number(p[2]) } : null;
  }

  // Email tokens: <kind>.<userId>.<expires>[.<bound>]. A reset token is bound to the current
  // password hash, so it works once.
  emailToken(kind: 'verify' | 'reset', userId: Id, ttlMs: number, bound = '', now = Date.now()) {
    return this.sign(kind, userId, now + ttlMs, sha256(bound).slice(0, 16));
  }
  readEmailToken(kind: 'verify' | 'reset', token: string, now = Date.now()): { userId: Id; bound: string } | null {
    const p = this.verify(token);
    if (!p || p.length !== 4 || p[0] !== kind || Number(p[2]) < now) return null;
    return { userId: p[1], bound: p[3] };
  }
  boundMatches(bound: string, value: string) {
    return sha256(value).slice(0, 16) === bound;
  }
}

/** A small in-memory limiter: at most `max` hits per key in `windowMs`. Remembers `maxKeys` keys. */
export function rateLimiter(max: number, windowMs: number, maxKeys = 10_000) {
  // In the order of their last hit: the expired ones are at the front.
  const hits = new Map<string, number[]>();

  function makeRoom(now: number) {
    for (const [key, times] of hits) {
      if (times[times.length - 1] > now - windowMs) break;
      hits.delete(key);
    }
    if (hits.size < maxKeys) return;
    // A blocked key goes last: a flood of other keys must not let it try again.
    let oldest: string | undefined;
    for (const [key, times] of hits) {
      oldest ??= key;
      if (times.length >= max) continue;
      oldest = key;
      break;
    }
    if (oldest !== undefined) hits.delete(oldest);
  }

  return (key: string, now = Date.now()): boolean => {
    const recent = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
    if (recent.length >= max) return false;
    recent.push(now);
    hits.delete(key);
    if (hits.size >= maxKeys) makeRoom(now);
    hits.set(key, recent);
    return true;
  };
}
