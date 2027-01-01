// Times, lengths and a tournament's rules in words; no text is missing in any language.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import type { MatchSettings } from '../../shared/engine/types';
import { LOCK_REASONS, type Sport } from '../../shared/types';
import { LANGS, loadLang, translate, type Lang, type Params, type T } from '../../src/i18n';
import { fmtDuration, fmtHours, fmtLeft, fmtLength, lockKey, stateKey } from '../../src/ui/lib/format';
import { formationLabel, modeDesc, modeLabel } from '../../src/ui/tournament/labels';
import { settingsSummary, sideName } from '../../src/ui/tournament/words';

const tOf = (lang: Lang): T => Object.assign((k: string, p?: Params) => translate(lang, k, p), { lang, locale: LANGS.find((l) => l.code === lang)!.locale }) as T;
beforeAll(async () => void (await Promise.all(LANGS.map((l) => loadLang(l.code)))));
const hu = () => tOf('hu');
const rules: MatchSettings = { scoring: 'goals', goalsToWin: 10, winningSets: 1, winBy: 1, allowDraw: false } as MatchSettings;

it('time left, to the second, never below zero', () => {
  expect([754_000, 3_723_000, 0, -5000, 59_600].map(fmtLeft)).toEqual(['12:34', '1:02:03', '0:00', '0:00', '1:00']);
});

it('lengths and durations', () => {
  const t = hu();
  expect([30, 60, 90, 120].map((m) => fmtLength(t, m))).toEqual([t('min', { n: 30 }), t('hour'), t('hour_half'), t('hours_2')]);
  expect(fmtDuration(t, 101)).toBe('1 óra 40 perc');
  expect(fmtDuration(t, 120)).toBe('2 óra');
  expect(fmtDuration(t, 1)).toBe('5 perc');
  expect(fmtHours(t, 210)).toContain('3,5');
  expect(fmtHours(t, 6010)).toContain('100');
});

it('the rules of a match in a line', () => {
  const t = hu();
  const sum = (s: Partial<MatchSettings>, sport: Sport = 'foosball') => settingsSummary(t, { ...rules, ...s }, sport);
  expect(sum({})).toBe(t('tn_sum_goals', { n: 10 }));
  expect(sum({ winBy: 2, winningSets: 3, allowDraw: true }).split(', ')).toHaveLength(4);
  expect(sum({ winBy: 2, winByIn: 'last', winningSets: 2 })).toContain(t('tn_sum_by_two_last'));
  expect(sum({ winBy: 2, winByIn: 'last' })).toContain(t('tn_sum_by_two'));
  expect(sum({ goalsToWin: 5, winningSets: 2, lower: { goalsToWin: 7, winningSets: 1 } })).toBe('5 gólig, 2 nyert szett; alsó ágon: 7 gólig');
  expect(sum({ scoring: 'quick', winBy: 2, winningSets: 3 })).toBe(t('tn_sum_quick'));
});

it('a side’s names; one that is gone is a question mark', () => {
  const tn = { participants: [{ id: 'a', name: 'Anna' }] } as never;
  expect(sideName(tn, { participantIds: ['a', 'b'] } as never)).toBe('Anna & ?');
});

it('what the keys are put together from has a text in every language', () => {
  for (const { code } of LANGS) {
    const t = tOf(code);
    const texts = [
      ...['free', 'busy', 'locked', 'pending', 'offered', 'closed'].map((s) => t(stateKey(s))),
      ...LOCK_REASONS.map((r) => t(lockKey(r))),
      ...(['elimination', 'double_elimination', 'round_robin'] as const).flatMap((m) => [modeLabel(t, m), modeDesc(t, m)]),
      ...(['single', 'fixed_pairs', 'draw_pairs', 'rotating'] as const).map((f) => formationLabel(t, f)),
    ];
    for (const x of texts) expect(x, code).not.toMatch(/^[a-z]+_[a-z_]+$/);
  }
});

it('the browser’s own windows are not used: the app asks itself (Ask.tsx)', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
  const used = files.filter((f) => /(^|[^\w.'`/])(window\.)?(confirm|prompt|alert)\((?!\))/m.test(readFileSync(join('src', f), 'utf8')));
  expect(used).toEqual([]);
});

it('icons are drawn (Icon.tsx), not emojis, which are different on every phone; the sports and the house rules have theirs', () => {
  const own = /sports\.tsx|Rules\.tsx|QrStickers\.tsx/;
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !own.test(f));
  const found = files.flatMap((f) =>
    readFileSync(join('src', f), 'utf8')
      .split('\n')
      // The way in the iPhone's menus ("Share → Add to Home Screen"), and the comments.
      .filter((l) => !/^\s*(\/\/|\/?\*)|push_install/.test(l) && /[\u2190-\u21ff\u22ef\u2300-\u23ff\u25a0-\u27bf\u2b00-\u2bff\u{1f000}-\u{1faff}]/u.test(l.replace(/\/\/ .*$/, '')))
      .map((l) => `${f}: ${l.trim()}`),
  );
  expect(found).toEqual([]);
});
