import { createECDH, createPublicKey, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { arePushKeys, encrypt, isPushEndpoint, PUSH_TEXTS, vapidHeader, vapidKeys } from '../../server/push';

const b = (s: string) => Buffer.from(s, 'base64url');

describe('web push', () => {
  it('encrypts as the example in RFC 8291 (Appendix A)', () => {
    const own = createECDH('prime256v1');
    own.setPrivateKey(b('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'));
    const out = encrypt(
      'When I grow up, I want to be a watermelon',
      { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
      own,
      b('DGv6ra1nlYgDCS1FRnbzlw'),
    );
    expect(Buffer.from(out).toString('base64url')).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('signs its introduction with a key made from the secret, the same every time', () => {
    const keys = vapidKeys('titok-titok-titok');
    expect(vapidKeys('titok-titok-titok')).toEqual(keys);
    expect(vapidKeys('masik-masik-masik').publicKey).not.toBe(keys.publicKey);
    const h = vapidHeader('https://fcm.googleapis.com/fcm/send/x', 'https://play.test', keys, 1_000_000_000);
    const [, head, claims, sig] = h.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=/)!;
    expect(JSON.parse(b(claims).toString())).toEqual({ aud: 'https://fcm.googleapis.com', exp: 1_000_000 + 43_200, sub: 'https://play.test' });
    const pub = b(keys.publicKey);
    const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, b(sig))).toBe(true);
  });

  it('calls only the browsers’ push services', () => {
    for (const ok of [
      'https://fcm.googleapis.com/fcm/send/abc:def',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/abc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
    ])
      expect(isPushEndpoint(ok), ok).toBe(true);
    for (const bad of [
      'http://fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'https://fcm.googleapis.com.evil.test/x',
      'https://evilpush.apple.com/x',
      'https://localhost/x',
      'https://127.0.0.1/x',
      'https://x@web.push.apple.com/x',
      'nem cím',
    ])
      expect(isPushEndpoint(bad), bad).toBe(false);
    expect(arePushKeys('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg')).toBe(true);
    expect(arePushKeys(Buffer.alloc(65, 4).toString('base64url'), 'BTBZMqHH6r4Tts7J_aSIgg')).toBe(false);
  });

  it('has its texts in every language, with the same parameters', () => {
    const params = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const [l, texts] of Object.entries(PUSH_TEXTS))
      for (const kind of ['offer', 'ending', 'ending_gear', 'match', 'on'] as const)
        for (const i of [0, 1]) expect(params(texts[kind][i]), `${l}.${kind}`).toEqual(params(PUSH_TEXTS.hu[kind][i]));
  });
});
