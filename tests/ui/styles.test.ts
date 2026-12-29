// The styles' sizes come from the tokens (themes.css): a new letter size, corner or gap is not made up on the way.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const FILES = ['base', 'pages', 'parts', 'tournament'];
/** Up to 3 px is a hair's breadth, from 40 px room left on a page: those are said where they are. */
const spacing = (v: string) => [...v.matchAll(/(?<![\w.-])-?(\d*\.?\d+)px/g)].every((m) => Number(m[1]) <= 3 || Number(m[1]) >= 40);
const RULES: Array<[RegExp, (v: string) => boolean]> = [
  // em: in proportion to the text around it.
  [/^font-size$/, (v) => /^(var\(--fs-\w+\)|[\d.]+em|clamp\(.*rem.*\)|min\(var\(--fs-\w+\), [\d.]+vw\))$/.test(v)],
  [/^border-radius$/, (v) => /^((var\(--radius[\w-]*\)|0|50%|[\d.]+em) ?)+$/.test(v)],
  [/^((padding|margin)(-\w+)?|(row-|column-)?gap)$/, spacing],
];

it('letters, corners and gaps are of the common sizes', () => {
  const raw: string[] = [];
  for (const f of FILES) {
    const css = readFileSync(`src/ui/styles/${f}.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, selector, body] of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      // On paper they are as big as they have to be.
      if (/\.(sticker|poster)/.test(selector)) continue;
      for (const [, name, value] of body.matchAll(/([\w-]+):\s*([^;]+)/g))
        for (const [which, ok] of RULES) if (which.test(name) && !ok(value.trim())) raw.push(`${f}.css ${selector.trim()}: ${name}: ${value.trim()}`);
    }
  }
  expect(raw).toEqual([]);
});

it('every token used is there', () => {
  const themes = readFileSync('src/ui/styles/themes.css', 'utf8');
  const defined = new Set([...themes.matchAll(/(--[\w-]+):/g)].map((m) => m[1]).concat('--nav'));
  const used = [...FILES, 'screen'].flatMap((f) => [...readFileSync(`src/ui/styles/${f}.css`, 'utf8').matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]));
  expect([...new Set(used)].filter((x) => !defined.has(x))).toEqual([]);
});

it('buttons, chips, choices and switches come from controls.tsx, and each is drawn once', () => {
  const pages = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.endsWith('controls.tsx'));
  const own = pages.filter((f) => /className=[^>]*["'` ](btn|btn-[a-z]+|chip|seg|switch)["'` ]|role="switch"/.test(readFileSync(join('src', f), 'utf8')));
  expect(own).toEqual([]);
  const css = FILES.map((f) => readFileSync(`src/ui/styles/${f}.css`, 'utf8')).join('\n');
  for (const c of ['btn', 'chip', 'chip.on', 'seg', 'switch', 'toast']) expect(css.match(new RegExp(`^\\.${c.replace('.', '\\.')} \\{`, 'gm')), c).toHaveLength(1);
});
