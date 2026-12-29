import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEMES } from '../../shared/types';

const css = readFileSync('src/ui/styles/themes.css', 'utf8');

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const looks = [...css.matchAll(/:root\[data-theme="(\w+)"\] \{([^}]*)\}/g)].map(([, name, body]) => ({
  name,
  of: (v: string) => body.match(new RegExp(`--${v}: (#[0-9a-f]{6});`))![1],
}));

describe('looks', () => {
  it('has the colours of every look', () => {
    expect(looks.map((x) => x.name).sort()).toEqual(THEMES.filter((x) => (x as string) !== 'auto' && (x as string) !== 'system').slice().sort());
  });

  // What one fills in is seen by its edge alone: 3:1 (WCAG 1.4.11). So is where the keyboard is.
  it.each(looks)('$name: the edge of a field and the focus can be seen', ({ of }) => {
    for (const on of ['bg', 'card', 'field']) {
      expect(contrast(of('line-strong'), of(on)), `line-strong on ${on}`).toBeGreaterThanOrEqual(3);
      expect(contrast(of('accent'), of(on)), `accent on ${on}`).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(of('side-strong'), of('side'))).toBeGreaterThanOrEqual(3);
  });
});

it('the look before the app is here is the one the app keeps', () => {
  const start = readFileSync('public/look.js', 'utf8');
  const kept = readFileSync('src/app/theme.ts', 'utf8').match(/STORE_KEY = '(\w+)'/)![1];
  expect(start).toContain(`localStorage.getItem('${kept}')`);
  expect(readFileSync('index.html', 'utf8')).toContain('<script src="/look.js"></script>');
});
