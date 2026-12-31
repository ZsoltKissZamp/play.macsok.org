// What went wrong is kept without anything that tells who it happened to.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanText, codePlaces, groupProblems, pagePattern } from '../../shared/problems';

describe('an error’s text', () => {
  it('keeps what names the code', () => {
    for (const text of [
      "TypeError: Cannot read properties of undefined (reading 'matches')",
      "TypeError: undefined is not an object (evaluating 'e.data.matches')",
      'RangeError: Maximum call stack size exceeded',
    ])
      expect(cleanText(text)).toBe(text);
  });

  it('loses what it quotes, and what looks like an address, a key or a number', () => {
    expect(cleanText("Duplicate entry 'ana@x.hu' for key 'email'")).toBe("Duplicate entry '…'");
    expect(cleanText("Duplicate entry 'Pat O'Neil' for key")).toBe("Duplicate entry '…' for key");
    expect(cleanText('Unexpected token K, "Kovács "Jani" Pál" is not valid JSON')).toBe('Unexpected token K, "…" is not valid JSON');
    expect(cleanText('550 <ana@x.hu> user unknown')).toBe('550 … user unknown');
    expect(cleanText('Failed to fetch https://play.macsok.org/?t=1MFfekuqlCmZ now')).toBe('Failed to fetch … now');
    expect(cleanText('no table 1MFfekuqlCmZ, call 0740123456')).toBe('no table …, call …');
    expect(cleanText('a\n\nb')).toBe('a b');
    expect(cleanText('x '.repeat(5000)).length).toBeLessThanOrEqual(200);
  });
});

describe('a page’s address', () => {
  it('is only its pattern', () => {
    expect(pagePattern('#/t/1MFfekuqlCmZ')).toBe('/t/:x');
    expect(pagePattern('#/e/some-event/t/abc?invite=secret')).toBe('/e/:x/t/:x');
    expect(pagePattern('#/l/teszt-klub?tab=bar')).toBe('/l/:x');
    expect(pagePattern('#/kovacs/ana@x.hu')).toBe('/:x/:x');
    expect(pagePattern('')).toBe('/');
  });

  it('is known for every page of the app', () => {
    const paths = [...readFileSync('src/app/App.tsx', 'utf8').matchAll(/<Route path="(\/[^"]*)"/g)].map((m) => m[1]);
    expect(paths.length).toBeGreaterThan(30);
    for (const path of paths) expect(pagePattern(path)).toBe(path.replace(/:\w+/g, ':x'));
  });
});

it('of a stack only the places in the code are kept', () => {
  expect(codePlaces('TypeError: Ana\n    at Xe (https://play.macsok.org/assets/index-a1B2.js:1:2345)\n    at https://x/assets/bar-c3.js:7:8')).toBe('index-a1B2.js:1:2345 ← bar-c3.js:7:8');
  expect(codePlaces('nothing here')).toBeUndefined();
});

it('the same problem is one, with its number and its last time', () => {
  const p = { where: 'server' as const, text: 'Error: a', at: 'GET /api/me' };
  const groups = groupProblems([{ ...p, text: 'Error: b', time: 9 }, { ...p, time: 5 }, { ...p, time: 3 }]);
  expect(groups.map((g) => [g.text, g.count, g.lastAt])).toEqual([['Error: a', 2, 5], ['Error: b', 1, 9]]);
});
