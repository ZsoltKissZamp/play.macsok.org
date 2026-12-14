// Event days made up at random: several tournaments on common tables, breaks, matches called or
// put off, results taken back. However it goes, nobody plays at two tables, and it comes to an end.
import { describe, expect, it } from 'vitest';
import { canEditMatch, finishTournament, isComplete, recordResult, setTables, startNextRound } from '../../shared/engine/tournament';
import type { ModeId } from '../../shared/engine/types';
import { seededRng } from '../../shared/engine/util';
import { Fail } from '../../shared/errors';
import * as E from '../../shared/events';
import * as Q from '../../shared/events/playQueue';
import type { PlayEvent } from '../../shared/types';
import { aLocation, anEvent } from '../helpers/docs';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 7, 17);
const loc = aLocation('l', { tables: ['t0', 't1', 't2', 't3'].map((id) => ({ id, name: id, qrToken: id, active: true })) });

function day(seed: number) {
  const rng = seededRng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];
  let now = T0;
  const people = [...'abcdefghijkl'];
  const ev: PlayEvent = anEvent('e', 'l', T0, { endsAt: T0 + 600 * MIN, participants: people.map((x) => ({ userId: x, name: x.toUpperCase(), status: 'registered', at: T0 })) });
  const change = (fn: () => void) => {
    const before = Q.tablesNow(ev);
    fn();
    Q.schedule(ev, now, before);
  };
  const modes: ModeId[] = ['round_robin', 'elimination', 'double_elimination', 'swiss'];
  for (let i = 0; i < 3; i++)
    change(() => {
      const playerIds = people.filter(() => rng() < 0.5);
      while (playerIds.length < 3) playerIds.push(people.find((x) => !playerIds.includes(x))!);
      E.addTournament(ev, E.parseTournamentInput({ name: `${i}`, mode: pick(modes), formation: 'single', playerIds, tableIds: ['t0', pick(['t0', 't1', 't2'])], settings: { goalsToWin: 5 } }, ev, loc), now, rng);
    });

  const open = () => ev.tournaments!.filter((t) => t.status === 'running').flatMap((t) => t.matches.map((m) => ({ t, m })));
  const playing = () => open().filter(({ m }) => m.status === 'pending' && m.tableId);
  const check = () => {
    const at = playing();
    const twice = (xs: string[]) => new Set(xs).size !== xs.length;
    if (twice(at.map(({ m }) => m.tableId!))) throw new Error('two matches on a table');
    if (twice(at.flatMap(Q.playersOf))) throw new Error('somebody is at two tables');
    const queue = ev.queue ?? [];
    if (twice(queue)) throw new Error('twice in the queue');
    const waiting = open().filter(({ m }) => m.status === 'pending' && !m.tableId && m.sides.every((s) => s.participantIds.length)).map(({ m }) => m.id);
    if (waiting.length !== queue.length || !waiting.every((id) => queue.includes(id))) throw new Error('a waiting match is not in the queue');
    // A player's own match now is one of theirs that can be played.
    const me = pick(people);
    const mine = E.myMatch(ev, loc, me);
    if (!!mine !== open().some((r) => r.m.status === 'pending' && r.m.sides.every((s) => s.participantIds.length) && Q.playersOf(r).includes(me))) throw new Error('the own match is wrong');
    if (playing().some((r) => Q.playersOf(r).includes(me)) && !mine?.tableName) throw new Error('called, and not told');
  };

  check();
  for (let step = 0; open().length; step++) {
    if (step > 3000) throw new Error('it never ends');
    now += Math.floor(rng() * 6 * MIN);
    try {
      change(() => {
        const what = rng();
        const at = playing();
        if (what < 0.08) return Q.takeBreak(ev, pick(people), pick(Q.BREAK_MINUTES), now, rng() < 0.2);
        if (what < 0.12) return Q.endBreak(ev, pick(people), now);
        if (what < 0.16) return Q.callMatch(ev, pick(ev.queue ?? []) ?? 'x', now);
        if (what < 0.2) return Q.postponeMatch(ev, pick([...(ev.queue ?? []), ...at.map(({ m }) => m.id)]) ?? 'x', now);
        if (what < 0.22) {
          const done = open().filter(({ t, m }) => m.status === 'done' && canEditMatch(t, m));
          const r = pick(done);
          return r && E.clearMatch(ev, r.t.id, r.m.id, now);
        }
        if (what < 0.23) {
          const t = pick(ev.tournaments!.filter((x) => x.status === 'running'));
          return void E.changeTournament(ev, t.id, (x) => setTables(x, ['t0', pick(['t1', 't3'])]), now);
        }
        if (at.length) {
          const { t, m } = pick(at);
          const low = Math.floor(rng() * 5);
          return void E.changeTournament(ev, t.id, (x) => recordResult(x, m.id, [rng() < 0.5 ? { a: 5, b: low } : { a: low, b: 5 }]), now);
        }
        // Nothing to play: a round is over, or a tournament is (or everybody is on a break).
        for (const t of ev.tournaments!) {
          if (t.status !== 'running' || t.matches.some((m) => m.status === 'pending')) continue;
          const over = isComplete(t) || (t.mode === 'swiss' && t.round >= 3);
          E.changeTournament(ev, t.id, (x) => (over ? finishTournament(x, now) : startNextRound(x, rng)), now);
        }
      });
    } catch (e) {
      if (!(e instanceof Fail)) throw e;
    }
    check();
  }
  expect(ev.queue).toBeUndefined();
  expect(ev.breaks).toBeUndefined();
  expect(ev.tournaments!.every((t) => E.podiumOf(t).length >= 3 || t.participants.length < 3)).toBe(true);
}

describe('random event days', () => {
  it('nobody at two tables, the queue complete, all the tournaments to their end', () => {
    for (let seed = 1; seed <= 60; seed++) {
      try {
        day(seed);
      } catch (e) {
        throw new Error(`seed ${seed}: ${(e as Error).message}`, { cause: e });
      }
    }
  }, 30_000);
});
