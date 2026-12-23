// The coin toss before a match: its winner chooses the table side or the kick-off. The server
// tosses and keeps it, so both players, the organizers and the TV see the same.
import { TOSS_DECIDES, TOSS_MODES, type TossRule, type Tournament } from '../engine/types';
import { fail } from '../errors';
import type { Id, MatchToss, PlayEvent } from '../types';
import { reportsOf, sideOf } from './results';
import { openForPlay, tournamentOf } from './tournaments';

/** A tournament's rule; one made before the rule could be set: by button, the winner chooses. */
export const tossRuleOf = (t: Pick<Tournament, 'toss'>): TossRule => t.toss ?? { mode: 'button', decides: 'choice' };

/** The wizard's choice; none given: no toss. */
export function parseTossRule(raw: unknown): TossRule {
  if (raw === undefined || raw === null) return { mode: 'off', decides: 'choice' };
  const b = raw as Record<string, unknown>;
  const mode = TOSS_MODES.find((x) => x === b.mode) ?? fail('err_bad_request');
  const decides = b.decides === undefined ? 'choice' : (TOSS_DECIDES.find((x) => x === b.decides) ?? fail('err_bad_request'));
  return { mode, decides };
}

/** A match that may have its toss: still to be played, both of its sides known, no result entered. */
const tossable = (ev: PlayEvent, t: Tournament, m: Tournament['matches'][number]) =>
  t.status === 'running' && m.status === 'pending' && !m.bye && m.sides.every((s) => s.participantIds.length > 0) && !reportsOf(ev, t.id, m.id).length;

export const tossesOf = (ev: PlayEvent, tid: Id) => (ev.matchTosses ?? []).filter((x) => x.tournamentId === tid);
export const tossOf = (ev: PlayEvent, tid: Id, matchId: Id) => tossesOf(ev, tid).find((x) => x.matchId === matchId);

/**
 * Tosses the coin for a match not played yet, with both of its sides known: one of its players
 * (by button), or staff. Once: only staff toss it again (pressed by mistake), and nobody after a
 * result was entered. Where the server tosses (auto), the players do not. `coin` gives the side that wins.
 */
export function tossCoin(ev: PlayEvent, tid: Id, matchId: Id, userId: Id, staff: boolean, coin: () => 0 | 1, now: number): MatchToss {
  openForPlay(ev);
  const t = tournamentOf(ev, tid);
  const m = t.matches.find((x) => x.id === matchId) ?? fail('err_no_match');
  if (!staff && sideOf(t, matchId, userId) === null) fail('err_not_your_match', 403);
  const rule = tossRuleOf(t);
  if (rule.mode === 'off') fail('err_toss_off');
  if (!tossable(ev, t, m)) fail('err_toss_late');
  if (!staff && tossOf(ev, tid, matchId)) fail('err_toss_done');
  if (!staff && rule.mode === 'auto') fail('err_toss_late'); // the server tosses as it gets its table
  const toss: MatchToss = { tournamentId: tid, matchId, winner: coin(), by: userId, at: now };
  ev.matchTosses = [...(ev.matchTosses ?? []).filter((x) => !(x.tournamentId === tid && x.matchId === matchId)), toss];
  return toss;
}

/** Where the server tosses (auto): every match that got its table and has no toss yet gets one. How many. */
export function autoToss(ev: PlayEvent, coin: () => 0 | 1, now: number): number {
  let n = 0;
  for (const t of ev.tournaments ?? []) {
    if (tossRuleOf(t).mode !== 'auto') continue;
    for (const m of t.matches) {
      if (!m.tableId || !tossable(ev, t, m) || tossOf(ev, t.id, m.id)) continue;
      ev.matchTosses = [...(ev.matchTosses ?? []), { tournamentId: t.id, matchId: m.id, winner: coin(), by: 'system', at: now }];
      n++;
    }
  }
  return n;
}
