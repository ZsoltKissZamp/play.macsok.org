import { describe, expect, it } from 'vitest';
import { eventMailText, mailText } from '../../server/mail';
import { hu } from '../../src/i18n/hu';
import { detectLang, LANGS, loadLang, translate } from '../../src/i18n/index';

const params = (s: string) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();

describe('translations', () => {
  it('every language has every key, non-empty, with the same {params} as Hungarian', async () => {
    for (const l of LANGS) {
      const dict = (await l.load()) as Record<string, string>;
      for (const [key, text] of Object.entries(hu)) {
        const t = dict[key];
        expect(t, `${l.code}.${key}`).toBeTruthy();
        expect(params(t), `${l.code}.${key}`).toEqual(params(text));
      }
    }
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
