// Who wins the most at a location: decided tournament matches and confirmed games, as in the
// players' own summaries. Only those who asked to be on it.
import { matchOutcome } from '../account/stats';
import { casualStats } from '../games/games';
import type { Game, Id, PlayEvent } from '../types';

export const RANKING_ROWS = 50;

/** A location's ranking: this calendar month there, or all time. */
export const RANKING_PERIODS = ['month', 'all'] as const;
export type RankingPeriod = (typeof RANKING_PERIODS)[number];

export interface RankingEntry {
  userId: Id;
  place: number;
  won: number;
  played: number;
}

export function rankingOf(players: Id[], events: PlayEvent[], games: Game[], from = 0): RankingEntry[] {
  const rows = players.map((userId) => {
    // A casual game counts here only when it can be won or lost (not against local players only).
    const c = casualStats(
      games.filter((g) => g.winLoss),
      userId,
      from,
    );
    const row = { userId, place: 0, won: c.won, played: c.played };
    for (const ev of events) {
      if (ev.startsAt < from || ev.status === 'draft' || ev.status === 'cancelled') continue;
      for (const t of ev.tournaments ?? []) {
        if (!t.participants.some((p) => p.playerIds.includes(userId))) continue;
        for (const m of t.matches) {
          const o = matchOutcome(t, m, userId);
          if (!o) continue;
          row.played++;
          if (o.result === 'won') row.won++;
        }
      }
    }
    return row;
  });
  return inOrder(rows);
}

/** The rankings of several locations as one: each player's matches and wins added up. */
export function addedUp(lists: RankingEntry[][]): RankingEntry[] {
  const sum = new Map<Id, RankingEntry>();
  for (const r of lists.flat()) {
    const x = sum.get(r.userId) ?? { userId: r.userId, place: 0, won: 0, played: 0 };
    sum.set(r.userId, { ...x, won: x.won + r.won, played: x.played + r.played });
  }
  return inOrder([...sum.values()]);
}

/** The most wins first; of the same number, who needed fewer matches. Equal in both: the same place. */
function inOrder(rows: RankingEntry[]): RankingEntry[] {
  const list = rows.filter((r) => r.played > 0).sort((a, b) => b.won - a.won || a.played - b.played);
  list.forEach((r, i) => {
    const p = list[i - 1];
    r.place = p && p.won === r.won && p.played === r.played ? p.place : i + 1;
  });
  return list;
}
