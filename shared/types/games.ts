// Games played at a booking (PLAN.md 16.).
import type { TossDecides } from '../engine/types';
import type { Id } from './common';
import type { Sport } from './tables';

export const GAME_FORMATS = ['singles', 'doubles', 'dyp'] as const;
export type GameFormat = (typeof GAME_FORMATS)[number];

/**
 * Who plays at a booking: the booker, registered players who said "I'm in" at the table, and
 * local players (a nickname, no account; nothing of theirs counts anywhere).
 */
export interface GamePlayer {
  /** "u:<userId>" or "l:<id>". */
  key: string;
  userId?: Id;
  name: string;
  local?: true;
  at: number;
}

export interface GameSession {
  format: GameFormat;
  players: GamePlayer[];
  /** The coin toss before the next game: kept until its result is entered (or a player of it leaves). */
  toss?: GameToss;
}

/** Players' keys on its two sides, the side that won, and what it won: the side, the kick-off, or the choice. */
export interface GameToss {
  sides: [string[], string[]];
  winner: 0 | 1;
  decides: TossDecides;
  by: Id;
  at: number;
}

/** One player of a recorded game. */
export interface GameSidePlayer {
  key: string;
  userId?: Id;
  name: string;
  local?: true;
}

/**
 * A game played at a booking (PLAN.md 16.). pending: the other side's registered player has not
 * confirmed yet. confirmed / disputed: they did, or did not agree. final: nobody could confirm (only
 * local players against the one who entered it): it counts, but not as a win or a loss.
 */
export interface Game {
  id: Id;
  locationId: Id;
  tableId: Id;
  bookingId: Id;
  /** The table's, then; missing: foosball. */
  sport?: Sport;
  format: GameFormat;
  at: number;
  sides: [GameSidePlayer[], GameSidePlayer[]];
  score: [number, number];
  reportedBy: Id;
  status: 'pending' | 'confirmed' | 'disputed' | 'final';
  /** Counts as a win / loss / draw (not with only local players as the opponents). */
  winLoss: boolean;
  decidedBy?: Id;
  decidedAt?: number;
  /** The registered players: for finding a player's games. */
  userIds: Id[];
}

/** A location's ranking: this calendar month there, or all time. */
export const RANKING_PERIODS = ['month', 'all'] as const;
export type RankingPeriod = (typeof RANKING_PERIODS)[number];

/** The rankings, by the type of the events; other: with the games at bookings. */
export const RANKING_LISTS = ['tournament', 'club_night', 'practice', 'other'] as const;
export type RankingList = (typeof RANKING_LISTS)[number];
