// Games at bookings (PLAN.md 16.).
import type { TossDecides } from '../engine/types';
import type { GameFormat, Id } from '../types';
import type { TournamentSummary } from './events';

export interface GamePlayerView {
  key: string;
  name: string;
  local: boolean;
  /** Said they would join the booker's plan. */
  joinedPlan: boolean;
  me: boolean;
}

export interface GameRowView {
  id: Id;
  at: number;
  format: GameFormat;
  sides: [Array<{ key: string; name: string; local: boolean; me: boolean }>, Array<{ key: string; name: string; local: boolean; me: boolean }>];
  score: [number, number];
  status: 'pending' | 'confirmed' | 'disputed' | 'final';
  winLoss: boolean;
  /** The viewer is on the other side: they confirm or dispute it. */
  canConfirm: boolean;
  /** Whoever entered it may take it back while it waits. */
  canDelete: boolean;
  tz: string | null;
  locationName?: string;
  tableName?: string;
}

/** The game at a booking, for its booker and its players (and who may still join). */
export interface GameRes {
  format: GameFormat;
  isBooker: boolean;
  booker: string;
  /** The viewer is one of the players. */
  joined: boolean;
  players: GamePlayerView[];
  games: GameRowView[];
  maxPlayers: number;
  /** The tournaments started at this booking. */
  cup?: { eventId: Id; tournaments: TournamentSummary[] };
  /** The booker's unfinished ones from an earlier booking: may go on here. */
  resumable?: { eventId: Id; names: string[] };
  /** The coin toss before the next game: the players' keys and names on its two sides, the side that won, what it won. */
  toss?: { sides: [string[], string[]]; names: [string, string]; winner: 0 | 1; decides: TossDecides; at: number };
  serverNow: number;
}

/** The viewer's games: those waiting for their confirmation, and the latest ones. */
export interface MyGamesRes {
  toConfirm: GameRowView[];
  recent: GameRowView[];
  serverNow: number;
}
