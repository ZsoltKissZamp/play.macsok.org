// The limiter's memory is bounded: what it forgets when it is full, and what it must not.
import { describe, expect, it } from 'vitest';
import { rateLimiter } from '../../server/auth';

const WINDOW = 1000;

describe('the limiter', () => {
  it('lets a key through so many times in a window, then again as its hits get old', () => {
    const allow = rateLimiter(2, WINDOW);
    expect([allow('a', 0), allow('a', 500), allow('a', 999)]).toEqual([true, true, false]);
    expect(allow('b', 999)).toBe(true);
    expect([allow('a', 1000), allow('a', 1001)]).toEqual([true, false]);
  });

  it('a blocked key stays blocked, however many others come', () => {
    const allow = rateLimiter(3, WINDOW);
    for (let i = 0; i < 3; i++) allow('blocked', 0);
    for (let i = 0; i < 25_000; i++) allow(`other ${i}`, 1);
    expect(allow('blocked', 2)).toBe(false);
  });

  it('full: the one not heard of for the longest is forgotten, the others are not', () => {
    const allow = rateLimiter(2, WINDOW, 3);
    for (const key of ['a', 'b', 'c']) allow(key, 0);
    allow('d', 1); // "a" goes
    expect([allow('b', 2), allow('b', 2)]).toEqual([true, false]);
    expect([allow('a', 3), allow('a', 3), allow('a', 3)]).toEqual([true, true, false]);
  });

  it('full of expired keys: those go, not the ones that still count', () => {
    const allow = rateLimiter(2, WINDOW, 3);
    allow('old', 0);
    allow('old', 0);
    allow('older', 0);
    allow('counts', 900);
    allow('new', 1100);
    allow('newer', 1100);
    expect([allow('counts', 1101), allow('counts', 1101)]).toEqual([true, false]);
  });

  it('full of blocked keys: the oldest gives way, and the new one is counted', () => {
    const allow = rateLimiter(1, WINDOW, 2);
    allow('a', 0);
    allow('b', 1);
    expect([allow('c', 2), allow('c', 3)]).toEqual([true, false]);
    expect(allow('b', 3)).toBe(false);
    expect(allow('a', 3)).toBe(true);
  });
});
