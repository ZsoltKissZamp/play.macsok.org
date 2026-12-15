import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { eventMailText, mailText } from '../../server/mail';
import { hu } from '../../src/i18n/hu';
import { detectLang, LANGS, loadLang, loadStaffTexts, translate } from '../../src/i18n/index';
import { hu as huStaff } from '../../src/i18n/staff/hu';

const params = (s: string) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();

describe('translations', () => {
  it('every language has every key, non-empty, with the same {params} as Hungarian', async () => {
    for (const l of LANGS) {
      for (const [part, source] of [['load', hu], ['staff', huStaff]] as const) {
        const dict = (await l[part]()) as Record<string, string>;
        expect(Object.keys(dict).sort(), `${l.code} ${part}`).toEqual(Object.keys(source).sort());
        for (const [key, text] of Object.entries(source)) {
          const t = dict[key];
          expect(t, `${l.code}.${key}`).toBeTruthy();
          expect(params(t), `${l.code}.${key}`).toEqual(params(text));
        }
      }
    }
    expect(Object.keys(huStaff).filter((k) => k in hu)).toEqual([]);
  });

  it('the staff’s texts come with their pages, in the language in use and in the one switched to', async () => {
    await loadLang('it');
    expect(translate('it', 'bar_open_btn')).toBe('bar_open_btn');
    await loadStaffTexts(); // in the language in use (here: the browser's, or English)
    await loadLang('it');
    expect(translate('it', 'bar_open_btn')).not.toBe('bar_open_btn');
    expect(translate('it', 'ev_title')).not.toBe('ev_title');
  });

  it('the staff’s texts: no page a player downloads uses one; those only the staff’s pages use are there', () => {
    const { player, staff } = sources();
    expect(staff.size, 'the staff’s pages').toBeGreaterThan(5);
    const usedIn = (files: Iterable<string>) => {
      const text = [...files].map((f) => readFileSync(f, 'utf8')).join('\n');
      // A key built from a start (`feat_${f}`): any key with that start.
      const starts = [...text.matchAll(/`([a-z][a-zA-Z0-9_]*)\$\{/g)].map((m) => m[1]);
      return (key: string) => new RegExp(`['"\`]${key}['"\`]`).test(text) || starts.some((x) => key.startsWith(x));
    };
    const byPlayer = usedIn(player);
    const byStaff = usedIn(staff);
    expect(Object.keys(huStaff).filter(byPlayer), 'in staff/, but a player’s page uses it').toEqual([]);
    expect(Object.keys(hu).filter((k) => !byPlayer(k) && byStaff(k)), 'only the staff’s pages use it: to staff/').toEqual([]);
  });

  it('a language shows only once downloaded', async () => {
    expect(translate('es', 'ev_count_of', { n: 3, max: 8 })).toBe('ev_count_of');
    await loadLang('es');
    expect(translate('es', 'ev_count_of', { n: 3, max: 8 })).toBe('3/8 apuntados');
  });

  it('language codes are unique and the browser language is picked up', () => {
    expect(new Set(LANGS.map((l) => l.code)).size).toBe(LANGS.length);
    expect(detectLang(['pt-BR', 'en'])).toBe('pt');
    expect(detectLang(['sv-SE', 'it-IT'])).toBe('it');
    expect(detectLang(['sr-Latn-RS', 'en'])).toBe('sr');
    expect(detectLang(['uk'])).toBe('uk');
    expect(detectLang(['hr-HR'])).toBe('hr');
    expect(detectLang(['sl-SI'])).toBe('sl');
    expect(detectLang(['hu-HU', 'en'])).toBe('hu');
    // None of ours: English.
    expect(detectLang(['ja-JP'])).toBe('en');
    expect(detectLang([])).toBe('en');
  });

  it('every language has its own emails', () => {
    for (const { code } of LANGS) {
      const m = mailText(code, 'verify', 'Ana', 'https://x/v');
      expect(m.text).toContain('Ana');
      expect(m.text).toContain('https://x/v');
      if (code !== 'hu') expect(m.subject).not.toBe(mailText('hu', 'verify', 'Ana', 'x').subject);
      const e = eventMailText(code, 'invite', { name: 'Ana', event: 'Kupa', startsAt: 0, where: 'Bar', link: 'https://x/e', by: 'Bob' }, 'UTC');
      expect(e.text).toContain('Bob');
      expect(e.text).not.toMatch(/\{\w+\}/);
    }
  });
});

/**
 * The source files: those a player downloads (what src/main.tsx imports, and on, except through
 * staffPages; and the server's and shared/, whose keys a page gets in its data), and the rest of
 * src/, the staff's pages'.
 */
function sources() {
  const root = resolve(__dirname, '../..');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((x) => {
      const p = join(dir, x);
      return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(x) ? [p] : [];
    });
  const find = (from: string, spec: string) => {
    if (!spec.startsWith('.')) return null;
    const base = resolve(dirname(from), spec);
    return [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')].find((p) => existsSync(p) && statSync(p).isFile()) ?? null;
  };
  const player = new Set<string>();
  const walk = (file: string) => {
    if (player.has(file) || file.includes(`${join('src', 'i18n')}`)) return;
    player.add(file);
    const code = readFileSync(file, 'utf8').replace(/staffPages\(\(\) => import\('[^']+'\)\)/g, '');
    const specs = [
      ...[...code.matchAll(/^(?:import|export)\s+(?!type\s)[^;]*?from\s+'([^']+)'/gm)].map((m) => m[1]),
      ...[...code.matchAll(/^import\s+'([^']+)'/gm)].map((m) => m[1]),
      ...[...code.matchAll(/import\('([^']+)'\)/g)].map((m) => m[1]),
    ];
    for (const s of specs) {
      const f = find(file, s);
      if (f && /\.tsx?$/.test(f)) walk(f);
    }
  };
  walk(join(root, 'src/main.tsx'));
  for (const f of [...files(join(root, 'server')), ...files(join(root, 'shared'))]) player.add(f);
  const staff = new Set(files(join(root, 'src')).filter((f) => !player.has(f) && !relative(root, f).startsWith(join('src', 'i18n'))));
  return { player, staff };
}
