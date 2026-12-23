// The coin toss before a match: its winner chooses the table side or the kick-off. The server
// tosses and keeps it, so both players, the organizers and the TV see the same.
import { fail } from '../errors';
import type { Id, MatchToss, PlayEvent } from '../types';
import { reportsOf, sideOf } from './results';
import { openForPlay, tournamentOf } from './tournaments';

export const tossesOf = (ev: PlayEvent, tid: Id) => (ev.matchTosses ?? []).filter((x) => x.tournamentId === tid);
export const tossOf = (ev: PlayEvent, tid: Id, matchId: Id) => tossesOf(ev, tid).find((x) => x.matchId === matchId);

/**
 * Tosses the coin for a match not played yet, with both of its sides known: one of its players,
 * or staff. Once: only staff toss it again (pressed by mistake), and nobody after a result was
 * entered. `coin` gives the side that wins.
 */
export function tossCoin(ev: PlayEvent, tid: Id, matchId: Id, userId: Id, staff: boolean, coin: () => 0 | 1, now: number): MatchToss {
  openForPlay(ev);
  const t = tournamentOf(ev, tid);
  const m = t.matches.find((x) => x.id === matchId) ?? fail('err_no_match');
  if (!staff && sideOf(t, matchId, userId) === null) fail('err_not_your_match', 403);
  const open = t.status === 'running' && m.status === 'pending' && !m.bye && m.sides.every((s) => s.participantIds.length > 0);
  if (!open || reportsOf(ev, tid, matchId).length) fail('err_toss_late');
  if (!staff && tossOf(ev, tid, matchId)) fail('err_toss_done');
  const toss: MatchToss = { tournamentId: tid, matchId, winner: coin(), by: userId, at: now };
  ev.matchTosses = [...(ev.matchTosses ?? []).filter((x) => !(x.tournamentId === tid && x.matchId === matchId)), toss];
  return toss;
}
