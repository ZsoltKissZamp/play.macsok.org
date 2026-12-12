// Web push: a message encrypted for one browser (RFC 8291, aes128gcm of RFC 8188) and sent to its
// push service with a signed introduction (VAPID, RFC 8292). Only node:crypto is used.
import { createCipheriv, createECDH, createHmac, createPrivateKey, type ECDH, hkdfSync, randomBytes, sign } from 'node:crypto';
import type { PushDevice } from '../../shared/types';

export interface PushMessage {
  title: string;
  body: string;
  /** Where a tap leads: a path on this site. */
  url: string;
  /** A newer message with the same tag takes the older one's place. */
  tag: string;
}

export interface PushRequest {
  url: string;
  headers: Record<string, string>;
  body: Uint8Array;
}

/** Sends the request to the push service; returns the answer's status. */
export type PushTransport = (r: PushRequest) => Promise<number>;

const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const unb64 = (s: string) => Buffer.from(s, 'base64url');

/**
 * The push services of the browsers. The address comes from the browser, so from anyone: the
 * server only ever calls these, never an address inside the hosting or someone else's site.
 */
const SERVICES = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)+push\.services\.mozilla\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)$/;

export function isPushEndpoint(s: string): boolean {
  if (s.length > 1000) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && SERVICES.test(u.hostname);
  } catch {
    return false;
  }
}

/** The browser's keys: a point on the curve and 16 random bytes. */
export function arePushKeys(p256dh: string, auth: string): boolean {
  if (p256dh.length > 100 || auth.length > 40 || unb64(auth).length !== 16 || unb64(p256dh).length !== 65) return false;
  try {
    const e = createECDH('prime256v1');
    e.generateKeys();
    e.computeSecret(unb64(p256dh));
    return true;
  } catch {
    return false;
  }
}

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

/**
 * The server's own pair, made from its secret: the same after every restart, with nothing to
 * set up. When the secret changes, the browsers sign up again by themselves (src/app/push.ts).
 */
export function vapidKeys(secret: string): VapidKeys {
  for (let i = 0; ; i++) {
    const e = createECDH('prime256v1');
    try {
      const d = Buffer.from(hkdfSync('sha256', secret, 'macsok-play', `vapid ${i}`, 32));
      e.setPrivateKey(d);
      return { publicKey: b64(e.getPublicKey()), privateKey: b64(d) };
    } catch {
      /* not a number on the curve (one in four billion): the next one */
    }
  }
}

/** The Authorization header: who sends (the site's address), to which service, for how long. */
export function vapidHeader(endpoint: string, subject: string, keys: VapidKeys, now: number): string {
  const part = (x: unknown) => b64(Buffer.from(JSON.stringify(x)));
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const pub = unb64(keys.publicKey);
  const key = createPrivateKey({
    format: 'jwk',
    key: { kty: 'EC', crv: 'P-256', d: keys.privateKey, x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) },
  });
  return `vapid t=${head}.${b64(sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }))}, k=${keys.publicKey}`;
}

/** Encrypts for one browser: neither the push service nor anyone on the way can read it. */
export function encrypt(text: string, to: { p256dh: string; auth: string }, own: ECDH = newPair(), salt: Buffer = randomBytes(16)): Uint8Array {
  const theirs = unb64(to.p256dh);
  const ours = own.getPublicKey();
  const hmac = (key: Uint8Array, ...data: Uint8Array[]) => {
    const h = createHmac('sha256', key);
    data.forEach((d) => h.update(d));
    return h.digest();
  };
  const one = Buffer.from([1]);
  const ikm = hmac(hmac(unb64(to.auth), own.computeSecret(theirs)), Buffer.from('WebPush: info\0'), theirs, ours, one);
  const prk = hmac(salt, ikm);
  const key = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0'), one).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0'), one).subarray(0, 12);
  const c = createCipheriv('aes-128-gcm', key, nonce);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  // One record: the text, then 2 (the last record).
  return Buffer.concat([salt, size, Buffer.from([ours.length]), ours, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}

function newPair(): ECDH {
  const e = createECDH('prime256v1');
  e.generateKeys();
  return e;
}

/** `ttl`: for how many seconds the message is worth delivering to a phone that is off. */
export function pushRequest(to: PushDevice, m: PushMessage, ttl: number, subject: string, keys: VapidKeys, now: number): PushRequest {
  return {
    url: to.endpoint,
    headers: {
      authorization: vapidHeader(to.endpoint, subject, keys, now),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: String(Math.max(0, Math.round(ttl))),
      urgency: 'high',
    },
    body: encrypt(JSON.stringify(m), to),
  };
}

export const fetchTransport: PushTransport = async (r) => {
  const res = await fetch(r.url, { method: 'POST', headers: r.headers, body: Buffer.from(r.body), redirect: 'manual', signal: AbortSignal.timeout(10_000) });
  await res.body?.cancel();
  return res.status;
};
