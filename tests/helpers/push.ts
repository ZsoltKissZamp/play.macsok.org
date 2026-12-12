// A browser that gets notifications, for the tests.
import { createDecipheriv, createECDH, createHmac, randomBytes } from 'node:crypto';
import type { PushMessage, PushRequest } from '../../server/push';

/** The browser's side, for the API's tests: opens what encrypt() closed. */
function open(body: Uint8Array, browser: ReturnType<typeof createECDH>, auth: Buffer): string {
  const x = Buffer.from(body);
  const hmac = (k: Uint8Array, ...d: Uint8Array[]) => d.reduce((h, y) => h.update(y), createHmac('sha256', k)).digest();
  const one = Buffer.from([1]);
  const [salt, theirs, text] = [x.subarray(0, 16), x.subarray(21, 86), x.subarray(86)];
  const ikm = hmac(hmac(auth, browser.computeSecret(theirs)), Buffer.from('WebPush: info\0'), browser.getPublicKey(), theirs, one);
  const prk = hmac(salt, ikm);
  const d = createDecipheriv('aes-128-gcm', hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0'), one).subarray(0, 16), hmac(prk, Buffer.from('Content-Encoding: nonce\0'), one).subarray(0, 12));
  d.setAuthTag(text.subarray(-16));
  return Buffer.concat([d.update(text.subarray(0, -16)), d.final()]).subarray(0, -1).toString();
}

/** The push services of the tests: what was sent to whom, opened with the browser's keys. */
export function pushService() {
  const sent: Array<PushMessage & { to: string; ttl: number }> = [];
  const gone = new Set<string>();
  const browsers = new Map<string, { key: ReturnType<typeof createECDH>; auth: Buffer }>();
  return {
    sent,
    gone,
    transport: async (r: PushRequest) => {
      const [, to] = r.url.match(/\/send\/(.+)$/)!;
      if (gone.has(to)) return 410;
      const b = browsers.get(to)!;
      sent.push({ ...(JSON.parse(open(r.body, b.key, b.auth)) as PushMessage), to, ttl: Number(r.headers.ttl) });
      return 201;
    },
    /** What the browser gives the server when the user turns the notifications on. */
    browser(name: string) {
      const key = createECDH('prime256v1');
      key.generateKeys();
      const auth = randomBytes(16);
      browsers.set(name, { key, auth });
      return { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: key.getPublicKey('base64url'), auth: auth.toString('base64url') } };
    },
  };
}
