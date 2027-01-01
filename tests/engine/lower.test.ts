// Double elimination with rules of its own in the lower bracket.
import { describe, expect, it } from 'vitest';
import { estimate, matchMinutes } from '../../shared/engine/estimate';
import { recordResult } from '../../shared/engine/tournament';
import { DEFAULT_OPTIONS, DEFAULT_SETTINGS, type Match, type Tournament } from '../../shared/engine/types';
import * as E from '../../shared/events';
import type { LocationDoc, PlayEvent } from '../../shared/types';

const loc = { id: 'l', name: 'Klub', tables: [{ id: 't1', name: 'T1', active: true }] } as unknown as LocationDoc;
const event = () =>
  ({ id: 'e', locationId: 'l', name: 'Kupa', status: 'published', startsAt: 0, endsAt: 9e9, updatedAt: 0, participants: [...'abcd'].map((x) => ({ userId: x, name: x, status: 'registered', at: 0 })) }) as unknown as PlayEvent;
const parse = (settings: object, mode = 'double_elimination') =>
  E.parseTournamentInput({ mode, formation: 'single', playerIds: [...'abcd'], tableIds: ['t1'], settings, options: { seeding: 'order' } }, event(), loc);
const key = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { key?: string }).key;
  }
  return 'ok';
};
/** Two sets to 5 above, one to 7 below. */
const RULES = { goalsToWin: 5, winningSets: 2, lower: { goalsToWin: 7, winningSets: 1 } };
const ABOVE = [{ a: 5, b: 1 }, { a: 5, b: 2 }];
const BELOW = [{ a: 7, b: 3 }];

describe('the lower bracket’s own rules', () => {
  it('its matches are over after their own sets, the others after theirs, the final too', () => {
    let t: Tournament = E.addTournament(event(), parse(RULES), 0);
    const seen = new Set<string>();
    for (let m: Match | undefined; (m = t.matches.find((x) => x.status === 'pending' && x.sides.every((s) => s.participantIds.length))); ) {
      const { id } = m;
      const below = m.bracket!.stage === 'losers';
      seen.add(m.bracket!.stage);
      if (!below) expect(key(() => recordResult(t, id, BELOW))).toBe('err_need_sets');
      t = recordResult(t, id, below ? BELOW : ABOVE);
    }
    expect([...seen].sort()).toEqual(['final', 'losers', 'winners']);
  });

  it('a player’s own entry is held to them too, and the two ahead counts from the lower bracket’s goals', () => {
    const ev = event();
    const tid = E.addTournament(ev, parse({ ...RULES, winBy: 2 }), 0).id;
    const open = () => E.tournamentOf(ev, tid).matches.find((m) => m.status === 'pending' && m.tableId)!;
    while (open().bracket!.stage !== 'losers') E.reportResult(ev, tid, open().id, { id: 'o', name: 'O' }, ABOVE, true, 0);
    const m = open();
    const who = [...'abcd'].find((x) => E.sideOf(E.tournamentOf(ev, tid), m.id, x) === 0)!;
    const enter = (a: number, b: number) => key(() => E.reportResult(ev, tid, m.id, { id: who, name: who }, [{ a, b }], false, 0));
    expect(enter(5, 1)).toBe('err_set_by_two');
    expect(enter(7, 6)).toBe('err_set_by_two');
    expect(enter(8, 6)).toBe('ok');
  });

  it('only where there is a lower bracket and goals are counted; the same rules are none of its own; nonsense is the main rule', () => {
    expect(parse(RULES).settings.lower).toEqual({ goalsToWin: 7, winningSets: 1 });
    expect(parse(RULES, 'elimination').settings).not.toHaveProperty('lower');
    expect(parse({ ...RULES, scoring: 'quick' }).settings).not.toHaveProperty('lower');
    expect(parse({ ...RULES, lower: { goalsToWin: 5, winningSets: 2 } }).settings).not.toHaveProperty('lower');
    for (const lower of ['x', null, {}, { goalsToWin: 99, winningSets: 'a' }]) expect(parse({ ...RULES, lower }).settings).not.toHaveProperty('lower');
  });

  it('the estimate plays it through, and a match is about as long as the two kinds together', () => {
    const input = (settings: typeof DEFAULT_SETTINGS) => ({ ...parse({}), settings, options: { ...DEFAULT_OPTIONS, seeding: 'order' as const } });
    const same = { ...DEFAULT_SETTINGS, goalsToWin: 5, winningSets: 2 };
    expect(estimate(input({ ...same, lower: RULES.lower }), 1)).toEqual(estimate(input(same), 1));
    const both = matchMinutes({ ...same, lower: RULES.lower });
    expect(both).toBeLessThan(matchMinutes(same));
    expect(both).toBeGreaterThan(matchMinutes({ ...same, ...RULES.lower }));
  });
});
