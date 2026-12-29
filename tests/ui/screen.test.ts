// The bracket on a TV, cut into pages that can be read from afar.
import { describe, expect, it } from 'vitest';
import { canEditMatch, createTournament, recordResult } from '../../shared/engine/tournament';
import { DEFAULT_SETTINGS, type ModeId, type Tournament } from '../../shared/engine/types';
import type { T } from '../../src/i18n';
import { bracketPages } from '../../src/ui/tournament';

const t = ((key: string) => key) as unknown as T;

function random(seed: number) {
  let x = seed;
  return () => (x = (x * 16807) % 2147483647) / 2147483647;
}

const start = (mode: ModeId, n: number, rng: () => number): Tournament =>
  createTournament(
    {
      name: 'x',
      eventId: 'e',
      mode,
      formation: 'single',
      players: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, level: null, position: 'any' as const, archived: false, createdAt: 0 })),
      tableIds: ['a', 'b', 'c', 'd'],
      settings: DEFAULT_SETTINGS,
      options: { seeding: 'order', groups: 1, doubleRound: false, thirdPlace: true, lives: 3 },
    },
    rng,
  );

describe('the pages of a bracket on a TV', () => {
  it('a small one is a single page, whole', () => {
    const tn = start('elimination', 8, random(1));
    const pages = bracketPages(tn, t);
    expect(pages).toHaveLength(1);
    expect(pages[0].flatMap((s) => s.cols.flatMap((c) => c.matches))).toHaveLength(tn.matches.length);
  });

  it('a round of sixteen matches is in two halves, no match in both', () => {
    const pages = bracketPages(start('elimination', 32, random(1)), t);
    expect(pages).toHaveLength(2);
    const first = pages.map((p) => p[0].cols[0].matches.map((m) => m.id));
    expect(first.map((x) => x.length)).toEqual([8, 8]);
    expect(new Set(first.flat()).size).toBe(16);
  });

  it.each(['elimination', 'double_elimination'] as const)('%s: never more than fits, and every match on a table is there', (mode) => {
    for (let n = 4; n <= 40; n += 3) {
      const rng = random(n);
      let tn = start(mode, n, rng);
      for (;;) {
        const shown = bracketPages(tn, t);
        const on = `${n} players, ${tn.matches.filter((m) => m.status === 'done').length} played`;
        expect(shown.length, on).toBeGreaterThan(0);
        for (const c of shown.flat().flatMap((s) => s.cols)) expect(c.matches.length, on).toBeLessThanOrEqual(8);
        const ids = new Set(shown.flat().flatMap((s) => s.cols.flatMap((c) => c.matches.map((m) => m.id))));
        const playing = tn.matches.filter((m) => m.status !== 'done' && m.tableId);
        for (const m of playing) expect(ids.has(m.id), on).toBe(true);
        const open = playing.filter((m) => canEditMatch(tn, m));
        if (!open.length) break;
        const m = open[Math.floor(rng() * open.length)];
        tn = recordResult(tn, m.id, [rng() > 0.5 ? { a: 7, b: 3 } : { a: 2, b: 7 }]);
      }
    }
  });
});
