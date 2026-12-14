import { describe, expect, it } from 'vitest';
import { countSources, parseSourceToken, sourceToken, toSignupSource } from '../../shared/account/source';

describe('sign-up source (PLAN.md 17.)', () => {
  it('a link becomes a short token; never the invite key', () => {
    expect(sourceToken('?t=abc_D-9')).toBe('t:abc_D-9');
    expect(sourceToken('?e=ev1')).toBe('e:ev1');
    expect(sourceToken('?e=ev1&i=s3cret')).toBe('e:ev1:i');
    expect(sourceToken('?c=tok')).toBe('c');
    expect(sourceToken('')).toBe('d');
    expect(sourceToken('?utm=x')).toBe('d');
    expect(sourceToken('?t=<x>')).toBe('d');
    expect(sourceToken('?verify=x')).toBeNull();
    expect(sourceToken('?reset=x')).toBeNull();
  });

  it('only real tokens are taken', () => {
    expect(parseSourceToken('t:abc')).toEqual({ kind: 'table', qr: 'abc' });
    expect(parseSourceToken('e:ev1:i')).toEqual({ kind: 'event', eventId: 'ev1', invite: true });
    expect(parseSourceToken('e:ev1')).toEqual({ kind: 'event', eventId: 'ev1', invite: false });
    expect(parseSourceToken('c')).toEqual({ kind: 'code' });
    expect(parseSourceToken('d')).toEqual({ kind: 'direct' });
    for (const bad of [undefined, 3, '', 'x', 't:', 't:a:b', 'e:ev:x', 'e:a:i:z', 't:a b', 'x'.repeat(101)]) expect(parseSourceToken(bad)).toBeNull();
    expect(toSignupSource({ kind: 'table', qr: 'q' }, { locationId: 'L', tableId: 'T' }, 5)).toEqual({ kind: 'table', locationId: 'L', tableId: 'T', at: 5 });
    expect(toSignupSource({ kind: 'event', eventId: 'e', invite: true }, {}, 5)).toEqual({ kind: 'event', invite: true, at: 5 });
  });

  it('an event found, with or without an invitation', () => {
    expect(toSignupSource({ kind: 'event', eventId: 'e', invite: false }, { eventId: 'e', locationId: 'L' }, 5)).toEqual({ kind: 'event', eventId: 'e', locationId: 'L', at: 5 });
    expect([sourceToken('?e=ev'), sourceToken('?e=ev&i=k'), sourceToken('?e=a b')]).toEqual(['e:ev', 'e:ev:i', 'd']);
  });

  it('counted by kind and location', () => {
    const r = countSources(
      [
        { createdAt: 10, source: { kind: 'table', locationId: 'A', at: 10 } },
        { createdAt: 20, source: { kind: 'event', locationId: 'A', at: 20 } },
        { createdAt: 30, source: { kind: 'table', locationId: 'B', at: 30 } },
        { createdAt: 40 },
        { createdAt: 1 },
      ],
      5,
    );
    expect(r.total).toBe(4);
    expect(r.kinds).toEqual([
      { kind: 'table', n: 2 },
      { kind: 'event', n: 1 },
      { kind: 'code', n: 0 },
      { kind: 'direct', n: 0 },
      { kind: 'unknown', n: 1 },
    ]);
    expect(r.locations).toEqual([
      { locationId: 'A', n: 2 },
      { locationId: 'B', n: 1 },
    ]);
  });
});
