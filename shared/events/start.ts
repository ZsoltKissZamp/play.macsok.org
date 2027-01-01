// The start of a match: from then on its clock runs, and its players may enter the result.
import { fail } from '../errors';
import type { Id, PlayEvent } from '../types';
import { reportsOf, sideOf } from './results';
import { changeTournament, openForPlay, tournamentOf } from './tournaments';

/**
 * One of its players, or staff, starts a match that has its table. Pressed by both sides, the first one
 * counts. `again`: staff start the clock anew (pressed by mistake, or played again).
 */
export function startMatch(ev: PlayEvent, tid: Id, matchId: Id, userId: Id, staff: boolean, again: boolean, now: number) {
  openForPlay(ev);
  const t = tournamentOf(ev, tid);
  const m = t.matches.find((x) => x.id === matchId) ?? fail('err_no_match');
  if (!staff && sideOf(t, matchId, userId) === null) fail('err_not_your_match', 403);
  if (t.status !== 'running' || m.status !== 'pending' || reportsOf(ev, tid, matchId).length) fail('err_locked');
  if (!m.tableId) fail('err_match_no_table');
  if (m.startedAt && !(staff && again)) return;
  changeTournament(ev, tid, (x) => ({ ...x, matches: x.matches.map((y) => (y.id === matchId ? { ...y, startedAt: now, endedAt: undefined } : y)) }), now);
}
