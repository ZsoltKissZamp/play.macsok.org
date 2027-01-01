import type { Match, MatchSettings, SetScore, Tournament, Winner } from './types';
import { msg, type Msg } from './msg';

export interface ResultCheck {
  ok: boolean;
  winner: Winner | null;
  error?: Msg;
}

/** What a match is played to: in the lower bracket it may be something else. */
export const rulesAt = (t: Pick<Tournament, 'settings'>, m: Pick<Match, 'bracket'>): MatchSettings =>
  m.bracket?.stage === 'losers' && t.settings.lower ? { ...t.settings, ...t.settings.lower } : t.settings;

/** How long a match took, in ms; null where nobody started it, or it is not over. */
export const playedMs = (m: Pick<Match, 'startedAt' | 'endedAt'>): number | null => (m.startedAt && m.endedAt ? m.endedAt - m.startedAt : null);

/** Whether a set can end like this when it has to be won by two: at the target, or exactly two ahead past it. */
export function endsByTwo(s: SetScore, target: number): boolean {
  const high = Math.max(s.a, s.b);
  const low = Math.min(s.a, s.b);
  return high === target ? low <= target - 2 : high > target && high - low === 2;
}

/** Whether the set after these has to be won by two: each of them, or only the one that decides the match. */
export function setByTwo(settings: MatchSettings, before: SetScore[]): boolean {
  if (settings.winBy !== 2 || settings.scoring !== 'goals') return false;
  if (settings.winByIn !== 'last') return true;
  const oneShort = settings.winningSets - 1;
  return before.filter((s) => s.a > s.b).length === oneShort && before.filter((s) => s.b > s.a).length === oneShort;
}

/**
 * Decides the winner of a match from its set scores.
 * In 'quick' scoring a set is just 1:0, 0:1 or (if allowed) 0:0 for a draw.
 */
export function evaluateSets(sets: SetScore[], settings: MatchSettings): ResultCheck {
  if (sets.length === 0) return { ok: false, winner: null, error: msg('err_no_result') };
  let wonA = 0;
  let wonB = 0;
  let drawnSets = 0;
  for (const [i, s] of sets.entries()) {
    if (s.a < 0 || s.b < 0 || !Number.isInteger(s.a) || !Number.isInteger(s.b)) {
      return { ok: false, winner: null, error: msg('err_bad_score') };
    }
    if (setByTwo(settings, sets.slice(0, i)) && !endsByTwo(s, settings.goalsToWin)) {
      const onlyLast = settings.winByIn === 'last' && settings.winningSets > 1;
      return { ok: false, winner: null, error: msg(onlyLast ? 'err_last_set_by_two' : 'err_set_by_two', { n: settings.goalsToWin }) };
    }
    if (s.a > s.b) wonA++;
    else if (s.b > s.a) wonB++;
    else drawnSets++;
  }
  // Only the winner is picked: one "set", whatever the number of sets was set to before.
  const need = settings.scoring === 'quick' ? 1 : settings.winningSets;
  if (wonA >= need && wonA > wonB) return { ok: true, winner: 0 };
  if (wonB >= need && wonB > wonA) return { ok: true, winner: 1 };
  if (settings.allowDraw && need === 1 && sets.length === 1 && drawnSets === 1) {
    return { ok: true, winner: 'draw' };
  }
  if (drawnSets > 0 && !settings.allowDraw) {
    return { ok: false, winner: null, error: msg('err_no_draw') };
  }
  return { ok: false, winner: null, error: msg('err_need_sets', { n: need }) };
}

/** Goals scored by each side over all sets (0 in quick scoring). */
export function goals(match: Match, settings: MatchSettings): [number, number] {
  if (settings.scoring === 'quick') return [0, 0];
  let a = 0;
  let b = 0;
  for (const s of match.sets) {
    a += s.a;
    b += s.b;
  }
  return [a, b];
}

/** The score as text; `words` gives the (translated) words for a bye and a draw. */
export function formatScore(match: Match, settings: MatchSettings, words: { bye: string; draw: string }): string {
  if (match.bye) return words.bye;
  if (match.status !== 'done') return '–';
  if (settings.scoring === 'quick') {
    return match.winner === 'draw' ? words.draw : match.winner === 0 ? '1 : 0' : '0 : 1';
  }
  return match.sets.map((s) => `${s.a}:${s.b}`).join(', ');
}
