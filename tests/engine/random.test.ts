// Whole tournaments with made-up results, in every mode and size: whatever happens, they go on to
// an end, nobody plays themselves, and everybody has a place. The same ones every time (seeded).
import { describe, expect, it } from 'vitest';
import { bracketPlaces, modeById, MODES } from '../../shared/engine/modes';
import { WHIST_SIZES } from '../../shared/engine/modes/whist';
import { swissPairs } from '../../shared/engine/pairing';
import { aliveIds, computeStandings } from '../../shared/engine/standings';
import { canEditMatch, clearResult, createTournament, finishTournament, isComplete, recordResult, setTables, startNextRound } from '../../shared/engine/tournament';
import { DEFAULT_OPTIONS, DEFAULT_SETTINGS, type Formation, type Match, type ModeId, type ModeOptions, type Tournament } from '../../shared/engine/types';
import { pairKey, type Rng, seededRng } from '../../shared/engine/util';

const people = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, level: ([null, 'A', 'B'] as const)[i % 3], position: 'any' as const, archived: false, createdAt: 0 }));
const pick = <T,>(rng: Rng, xs: T[]): T => xs[Math.floor(rng() * xs.length)];

function start(mode: ModeId, formation: Formation, units: number, rng: Rng, options: Partial<ModeOptions> = {}) {
  const pairs = formation === 'fixed_pairs' || formation === 'draw_pairs';
  const players = people(pairs ? units * 2 : units);
  return createTournament(
    {
      name: 'Kupa', eventId: 'e', mode, formation, players, tableIds: Array.from({ length: 1 + Math.floor(rng() * 5) }, (_, i) => `t${i}`),
      ...(formation === 'fixed_pairs' ? { pairs: Array.from({ length: units }, (_, i): [string, string] => [players[2 * i].id, players[2 * i + 1].id]) } : {}),
      settings: { ...DEFAULT_SETTINGS, goalsToWin: 5, allowDraw: rng() < 0.5 },
      options: { ...DEFAULT_OPTIONS, ...options },
    },
    rng,
  );
}

const score = (t: Tournament, rng: Rng) => {
  if (t.settings.allowDraw && rng() < 0.2) return [{ a: 4, b: 4 }];
  const low = Math.floor(rng() * 5);
  return [rng() < 0.5 ? { a: 5, b: low } : { a: low, b: 5 }];
};
const playersIn = (m: Match) => m.sides.flatMap((s) => s.participantIds);
const onTable = (t: Tournament) => t.matches.filter((m) => m.tableId && m.status === 'pending');

/** What is true of every tournament at every moment. */
function check(t: Tournament) {
  const ids = new Set(t.participants.map((p) => p.id));
  for (const m of t.matches) {
    const who = playersIn(m);
    if (new Set(who).size !== who.length) throw new Error(`someone plays themselves: ${JSON.stringify(m)}`);
    if (!who.every((id) => ids.has(id))) throw new Error('a stranger plays');
    if (m.status === 'done' && !m.bye && m.winner === null) throw new Error('done without a result');
    if (m.status === 'pending' && m.winner !== null) throw new Error('a result before it was played');
  }
  const now = onTable(t);
  if (new Set(now.map((m) => m.tableId)).size !== now.length) throw new Error('two matches on a table');
  const busy = now.flatMap(playersIn);
  if (new Set(busy).size !== busy.length) throw new Error('someone is at two tables');
  if (!now.every((m) => t.tableIds.includes(m.tableId!))) throw new Error('on a table that is not theirs');
  // Nobody is twice in a round of a mode that goes round by round.
  if (modeById(t.mode).roundByRound)
    for (let r = 1; r <= t.round; r++) {
      const all = t.matches.filter((m) => m.round === r).flatMap(playersIn);
      if (new Set(all).size !== all.length) throw new Error(`someone is twice in round ${r}`);
    }
}

/** A new round has everybody in it (who is not out yet), at a table or resting. */
function checkRound(t: Tournament) {
  const there = new Set(t.matches.filter((m) => m.round === t.round).flatMap(playersIn));
  const should = t.mode === 'last_one_standing' ? aliveIds(t) : t.participants.map((p) => p.id);
  if (there.size !== should.length || !should.every((id) => there.has(id))) throw new Error(`someone is left out of round ${t.round}`);
  if (t.mode === 'last_one_standing') return; // who rested may be out since
  const rests = t.participants.map((p) => t.matches.filter((m) => m.bye && playersIn(m).includes(p.id)).length);
  if (Math.max(...rests) - Math.min(...rests) > 1) throw new Error('someone rests twice before the others once');
}

/** Plays it to its end (or so many rounds), correcting a result now and then. */
function playOut(t: Tournament, rng: Rng, rounds: number): Tournament {
  check(t);
  if (modeById(t.mode).roundByRound) checkRound(t);
  let fixes = 0;
  for (let step = 0; ; step++) {
    if (step > 20_000) throw new Error('it never ends');
    const now = onTable(t);
    const correct = fixes < 8 && rng() < 0.05;
    const done = correct ? t.matches.filter((m) => m.status === 'done' && canEditMatch(t, m)) : [];
    if (done.length) {
      fixes++;
      const m = pick(rng, done);
      t = rng() < 0.5 ? clearResult(t, m.id) : recordResult(t, m.id, score(t, rng));
    } else if (fixes < 8 && rng() < 0.01) {
      fixes++;
      t = setTables(t, [pick(rng, ['t0', 't7', 't8'])]);
    } else if (now.length) {
      t = recordResult(t, pick(rng, now).id, score(t, rng));
    } else if (t.matches.some((m) => m.status === 'pending' && playersIn(m).length > 0 && m.sides.every((s) => s.participantIds.length))) {
      throw new Error('a match waits although every table is free');
    } else if (isComplete(t) || (!modeById(t.mode).naturalEnd && t.round >= rounds)) {
      return finishTournament(t, 1);
    } else {
      t = startNextRound(t, rng);
      checkRound(t);
    }
    // The long ones are looked at now and then: each look goes through every match.
    if (t.matches.length < 200 || step % 20 === 0) check(t);
  }
}

/** Places 1, 2, 3… with the shared ones counted. */
function placesOk(places: number[]) {
  const sorted = [...places].sort((a, b) => a - b);
  sorted.forEach((p, i) => {
    if (p !== (i && sorted[i - 1] === p ? sorted[i - 1] : i + 1)) throw new Error(`places with a gap: ${sorted.join(' ')}`);
  });
}

const SIZES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 24, 31, 32, 33, 48, 63, 64];

describe('random tournaments: they end, nobody plays themselves, everybody has a place', () => {
  for (const mode of MODES)
    for (const formation of mode.formations)
      it(`${mode.id}, ${formation}`, () => {
        const sizes = mode.id === 'whist' ? WHIST_SIZES : SIZES.filter((n) => n >= mode.minParticipants);
        for (const n of sizes) {
          const rng = seededRng(n * 1000 + MODES.indexOf(mode));
          const options = { seeding: pick(rng, ['order', 'random'] as const), thirdPlace: rng() < 0.5, doubleRound: n < 10 && rng() < 0.5, groups: n >= 8 ? 1 + Math.floor(rng() * 4) : 1, lives: 1 + Math.floor(rng() * 3) };
          const what = `${mode.id} ${formation} ${n} ${JSON.stringify(options)}`;
          try {
            const t = playOut(start(mode.id, formation, n, rng, options), rng, 5);
            expect(t.participants).toHaveLength(n);
            if (mode.bracket) {
              const places = bracketPlaces(t);
              expect(places.size).toBe(n);
              placesOk([...places.values()]);
              expect([...places.values()].filter((p) => p === 1)).toHaveLength(1);
            } else {
              const rows = computeStandings(t);
              expect(rows).toHaveLength(n);
              for (const g of new Set(rows.map((r) => r.group))) placesOk(rows.filter((r) => r.group === g).map((r) => r.rank));
              // What one side won the other lost.
              const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0);
              expect(sum((r) => r.goalsFor)).toBe(sum((r) => r.goalsAgainst));
              expect(sum((r) => r.won)).toBe(sum((r) => r.lost));
            }
            if (mode.id === 'last_one_standing') expect(aliveIds(t)).toHaveLength(1);
          } catch (e) {
            throw new Error(`${what}: ${(e as Error).message}`, { cause: e });
          }
        }
      }, 30_000);
});

describe('who meets whom', () => {
  it('swiss: nobody twice while there is another way, and the rest goes round', () => {
    const seen: string[] = [];
    for (const [n, rounds] of [[4, 3], [6, 3], [8, 5], [9, 5], [16, 8], [20, 9], [31, 9], [32, 9], [64, 9]])
      for (let seed = 1; seed <= 3; seed++) {
        const rng = seededRng(seed * 100 + n);
        let t = start('swiss', 'single', n, rng);
        for (let r = 1; r <= rounds; r++) {
          for (let now = onTable(t); now.length; now = onTable(t)) t = recordResult(t, now[0].id, score(t, rng));
          if (r < rounds) t = startNextRound(t, rng);
        }
        const met = t.matches.filter((m) => !m.bye).map((m) => pairKey(...(playersIn(m) as [string, string])));
        if (new Set(met).size !== met.length) seen.push(`${n} players, seed ${seed}: ${met.length - new Set(met).size} rematches in ${rounds} rounds`);
        const rests = t.matches.filter((m) => m.bye).flatMap(playersIn);
        expect(new Set(rests).size).toBe(rests.length);
      }
    expect(seen).toEqual([]);
  });

  it('swiss: everybody met already: they play again rather than not at all', () => {
    expect(swissPairs(['a', 'b'], new Set([pairKey('a', 'b')]))).toEqual([['a', 'b']]);
  });

  it('rounds: the schedule of a round robin, and again from its start', () => {
    const rng = seededRng(4);
    let t = start('rounds', 'single', 4, rng);
    for (let r = 1; r <= 6; r++) {
      for (let now = onTable(t); now.length; now = onTable(t)) t = recordResult(t, now[0].id, score(t, rng));
      if (r < 6) t = startNextRound(t, rng);
    }
    const count = new Map<string, number>();
    for (const m of t.matches) count.set(pairKey(...(playersIn(m) as [string, string])), (count.get(pairKey(...(playersIn(m) as [string, string]))) ?? 0) + 1);
    expect([...count.values()]).toEqual([2, 2, 2, 2, 2, 2]);
  });

  it('a pair is two people, and nobody is in two pairs', () => {
    const make = (pairs: Array<[string, string]>) => () =>
      createTournament({ name: 'x', eventId: 'e', mode: 'round_robin', formation: 'fixed_pairs', players: people(4), pairs, tableIds: ['t'], settings: DEFAULT_SETTINGS, options: DEFAULT_OPTIONS }, seededRng(1));
    expect(make([['p1', 'p2'], ['p3', 'p4']])).not.toThrow();
    expect(make([['p1', 'p2'], ['p3', 'p4'], ['p1', 'p3']])).toThrow('err_all_paired');
    expect(make([['p1', 'p1'], ['p2', 'p3'], ['p4', 'p4']])).toThrow('err_all_paired');
  });
});
