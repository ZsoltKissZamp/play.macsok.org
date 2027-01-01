// What the tournament wizard works out: what it opens with, and the tournament the choices would start.
import { expect, it } from 'vitest';
import { modeById } from '../../shared/engine/modes';
import type { Choices, Draft } from '../../src/ui/pages/tournament/draft';
import { drawnPairs, firstChoices, fitOf, matchesPerRound, modesFor, moved, planOf } from '../../src/ui/pages/tournament/wizard';

type Event = Parameters<typeof firstChoices>[0];
type Person = NonNullable<Event['participants']>[number];

const person = (userId: string, extra: Partial<Person> = {}) => ({ userId, name: userId.toUpperCase(), status: 'registered', checkedIn: true, ...extra }) as Person;
const event = (extra: Partial<Event> = {}): Event => ({ id: 'e', type: 'tournament', name: 'Kupa', teamForm: 'single', tables: [], tournaments: [], participants: ['a', 'b', 'c', 'd'].map((x) => person(x)), ...extra });
const TABLES = [
  { id: 'f1', name: 'F1', sport: 'foosball' as const },
  { id: 'd1', name: 'D1', sport: 'darts' as const },
  { id: 'd2', name: 'D2', sport: 'darts' as const },
];
const SPORTS = ['foosball', 'darts'] as const;
const open = (ev: Event, draft: Draft | null = null) => firstChoices(ev, TABLES, [...SPORTS], draft);

it('opens with who is here, and the tables of the sport there are the most of', () => {
  const ev = event({ participants: [person('a'), person('b', { checkedIn: false }), person('c', { status: 'waitlist' }), person('d', { status: 'invited' })] });
  expect(open(ev)).toMatchObject({ selected: ['a', 'c'], mode: 'swiss', formation: 'single', sport: 'darts', tableIds: ['d1', 'd2'], toss: { mode: 'off' }, perMatch: null, rounds: null });
  // The event's own tables come before the location's.
  expect(open(event({ tables: [TABLES[0]], mode: 'elimination' }))).toMatchObject({ mode: 'elimination', sport: 'foosball', tableIds: ['f1'] });
});

it('the system offered goes by the type of the event, unless the event names one', () => {
  const modes = (['tournament', 'club_night', 'practice', 'league', 'private', 'other'] as const).map((type) => open(event({ type })).mode);
  expect(modes).toEqual(['swiss', 'monster_dyp', 'monster_dyp', 'round_robin', 'swiss', 'swiss']);
  expect(open(event({ type: 'club_night', mode: 'whist' })).mode).toBe('whist');
});

it('doubles: only the pairs that named each other, and are both here', () => {
  const partner = (id: string, partnerId: string, extra: Partial<Person> = {}) => person(id, { partnerId, partnerConfirmed: true, ...extra });
  const ev = event({ teamForm: 'doubles', participants: [partner('a', 'b'), partner('b', 'a'), partner('c', 'd'), partner('d', 'c', { checkedIn: false }), person('x', { partnerId: 'a' })] });
  expect(open(ev)).toMatchObject({ formation: 'fixed_pairs', pairs: [['a', 'b']] });
});

it('goes on from the draft; of what is gone since, only that is left out', () => {
  const draft: Draft = { ...open(event()), selected: ['d', 'a', 'gone'], here: ['a', 'b', 'c', 'd'], sport: 'darts', tableIds: ['d2', 'gone'], name: 'Esti', perMatch: 7, full: true, step: 1 };
  expect(open(event(), draft)).toMatchObject({ selected: ['d', 'a'], sport: 'darts', tableIds: ['d2'], name: 'Esti', perMatch: 7 });
  // Its sport has no table here any more: that of the others, with its own usual rules.
  const billiards = { ...draft, sport: 'billiards' as const, settings: { ...draft.settings, goalsToWin: 99 } };
  const now = open(event(), billiards);
  expect(now).toMatchObject({ sport: 'darts', tableIds: ['d1', 'd2'], name: 'Esti' });
  expect(now.settings.goalsToWin).not.toBe(99);
});

it('the name: the event’s, with the system and a number from the second on, or what was typed in', () => {
  const nameOf = (ev: Event, name = '') => planOf({ ...open(ev), name }, ev, 'Svájci').input.name;
  const one = [{}] as Event['tournaments'];
  expect(nameOf(event())).toBe('Kupa');
  expect(nameOf(event({ tournaments: one }))).toBe('Kupa – Svájci #2');
  expect(nameOf(event({ cup: {} as Event['cup'] }))).toBe('Svájci');
  expect(nameOf(event({ cup: {} as Event['cup'], tournaments: one }))).toBe('Svájci #2');
  expect(nameOf(event({ tournaments: one }), '  Döntő ')).toBe('Döntő');
});

it('the plan: the players in their order, the pairs still in it, and what is wrong', () => {
  const ev = event();
  const plan = (extra: Partial<Choices>) => planOf({ ...open(ev), ...extra }, ev, 'x');
  expect(plan({ selected: ['c', 'gone', 'a', 'b'] }).players.map((p) => p.name)).toEqual(['C', 'A', 'B']);
  const paired = plan({ selected: ['a', 'b', 'c'], formation: 'fixed_pairs', mode: 'round_robin', pairs: [['a', 'b'], ['c', 'd']] });
  expect(paired.pairs).toEqual([['a', 'b']]);
  expect(paired.pairName(['a', 'b'])).toBe('A / B');
  expect(paired.input.pairs).toEqual([['a', 'b']]);
  // Without fixed pairs they are only remembered.
  expect(plan({ pairs: [['a', 'b']] }).input.pairs).toBeUndefined();
  expect(plan({}).problem).toBeNull();
  expect(plan({ tableIds: [] }).problem?.key).toBe('err_no_table');
});

it('a system that does not have the chosen teams takes its own first ones', () => {
  const ev = event();
  const { formations } = modeById('monster_dyp');
  expect(formations).not.toContain('single');
  expect(planOf({ ...open(ev), mode: 'monster_dyp' }, ev, 'x').formation).toBe(formations[0]);
});

it('which systems so many can play', () => {
  expect(fitOf(modeById('swiss'), 4, 'single')).toMatchObject({ units: 4, tooFew: false, badSize: false });
  expect(fitOf(modeById('swiss'), 0, 'single')).toMatchObject({ tooFew: true, badSize: false });
  expect(fitOf(modeById('swiss'), 7, 'fixed_pairs')).toMatchObject({ units: 3 });
  // Whist has no draw for every number.
  expect([4, 5, 6, 7, 8].map((n) => fitOf(modeById('whist'), n, 'rotating').badSize)).toEqual([4, 5, 6, 7, 8].map((n) => !!modeById('whist').sizeProblem!(n)));
  expect([matchesPerRound(9, 'single'), matchesPerRound(9, 'fixed_pairs'), matchesPerRound(9, 'rotating')]).toEqual([4, 2, 2]);
});

it('fixed positions: four players or two pairs, and only at a foosball table', () => {
  const fixed = modeById('fixed_positions');
  expect(fitOf(fixed, 3, 'rotating')).toMatchObject({ fewest: 4, tooFew: true });
  expect(fitOf(fixed, 4, 'fixed_pairs')).toMatchObject({ units: 2, fewest: 2, tooFew: false });
  expect(modesFor('foosball')).toContain(fixed);
  expect(modesFor('darts')).not.toContain(fixed);
  expect(planOf({ ...open(event()), mode: 'fixed_positions' }, event(), 'x').problem?.key).toBe('err_foosball_only');
});

it('one is moved up or down, but not over the ends', () => {
  const list = ['a', 'b', 'c'];
  expect(moved(list, 1, -1)).toEqual(['b', 'a', 'c']);
  expect(moved(list, 1, 1)).toEqual(['a', 'c', 'b']);
  expect(moved(list, 0, -1)).toBe(list);
  expect(moved(list, 2, 1)).toBe(list);
  expect(list).toEqual(['a', 'b', 'c']);
});

it('the rest is drawn into pairs: everybody once, of an odd number one is left out', () => {
  const pairs = drawnPairs(['a', 'b', 'c', 'd', 'e']);
  expect(pairs).toHaveLength(2);
  expect(new Set(pairs.flat()).size).toBe(4);
  expect(drawnPairs(['a'])).toEqual([]);
});

it('the lower bracket’s rules go along only with a system that has one, and are kept meanwhile', () => {
  const lower = { goalsToWin: 7, winningSets: 1 };
  const first = open(event());
  const choices = { ...first, settings: { ...first.settings, scoring: 'goals' as const, lower } };
  expect(planOf({ ...choices, mode: 'double_elimination' }, event(), 'x').input.settings.lower).toEqual(lower);
  expect(planOf({ ...choices, mode: 'elimination' }, event(), 'x').input.settings.lower).toBeUndefined();
  expect(planOf({ ...choices, mode: 'double_elimination', settings: { ...choices.settings, scoring: 'quick' } }, event(), 'x').input.settings.lower).toBeUndefined();
});
