import { describe, expect, it } from 'vitest';
import { finishTournament, recordResult } from '../../shared/engine/tournament';
import * as E from '../../shared/events';
import { addedUp, rankingOf } from '../../shared/location/ranking';
import type { PlayEvent } from '../../shared/types';
import { aGame, aLocation, anEvent } from '../helpers/docs';

const T = 1_000_000;
const loc = aLocation('l');
/** An event with a round robin of these; whoever is earlier in `who` beats the others. */
function cup(id: string, who: string, startsAt: number, extra: Partial<PlayEvent> = {}, playAll = true): PlayEvent {
  const ev = anEvent(id, 'l', startsAt, { endsAt: startsAt + 1000, participants: [...who].map((x) => ({ userId: x, name: x, status: 'registered', at: 1 })) });
  const t = E.addTournament(ev, E.parseTournamentInput({ mode: 'round_robin', formation: 'single', playerIds: [...who], tableIds: ['l-t1'], settings: { goalsToWin: 5 }, options: { seeding: 'order' } }, ev, loc), startsAt, () => 0);
  if (playAll) {
    const rank = (m: (typeof t.matches)[number], i: number) => who.indexOf(t.participants.find((p) => p.id === m.sides[i].participantIds[0])!.playerIds[0]);
    for (const m of t.matches) E.changeTournament(ev, t.id, (x) => recordResult(x, m.id, [rank(m, 0) < rank(m, 1) ? { a: 5, b: 0 } : { a: 0, b: 5 }]), startsAt);
    E.changeTournament(ev, t.id, (x) => finishTournament(x, startsAt), startsAt);
  }
  return Object.assign(ev, extra);
}
const show = (...x: Parameters<typeof rankingOf>) => rankingOf(...x).map((r) => `${r.place}. ${r.userId} ${r.won}/${r.played}`);

describe('who wins the most here', () => {
  it('tournament matches and confirmed games together; only those who asked to be on it', () => {
    const events = [cup('one', 'abc', T), cup('two', 'cd', T)];
    const game = aGame('g', ['b', 'a'], T, { sides: [[{ key: 'u:b', userId: 'b', name: 'b' }], [{ key: 'u:a', userId: 'a', name: 'a' }]], status: 'confirmed', winLoss: true });
    // a: 2 of 3, b: 2 of 3 (one a game), c: 1 of 3; d is not asked about, e has not played.
    expect(show(['a', 'b', 'c', 'e'], events, [game])).toEqual(['1. a 2/3', '1. b 2/3', '3. c 1/3']);
  });

  it('several locations added up: wins and matches summed, the places made again', () => {
    const row = (userId: string, won: number, played: number) => ({ userId, won, played, place: 9 });
    const list = addedUp([[row('a', 3, 5), row('b', 2, 2)], [row('b', 1, 3), row('c', 4, 9)], []]);
    expect(list.map((r) => `${r.place}. ${r.userId} ${r.won}/${r.played}`)).toEqual(['1. c 4/9', '2. a 3/5', '2. b 3/5']);
    expect(addedUp([])).toEqual([]);
  });

  it('of the same number of wins, fewer matches go first', () => {
    expect(show(['a', 'c', 'd'], [cup('one', 'abc', T), cup('two', 'cde', T)], [])).toEqual(['1. a 2/2', '2. c 2/4', '3. d 1/2']);
  });

  it('not yet played, drafts, cancelled ones, before the month: left out', () => {
    expect(show(['a'], [cup('x', 'ab', T, {}, false)], [])).toEqual([]);
    expect(show(['a'], [cup('x', 'ab', T, { status: 'draft' }), cup('y', 'ab', T, { status: 'cancelled' })], [])).toEqual([]);
    expect(show(['a'], [cup('x', 'ab', T), cup('y', 'ab', T + 10)], [], T + 5)).toEqual(['1. a 1/1']);
    // Against local players only: no win or loss.
    expect(show(['b'], [], [aGame('g', ['b'], T)])).toEqual([]);
  });
});
