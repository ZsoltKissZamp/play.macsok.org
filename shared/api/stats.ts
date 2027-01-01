// The player's own summary.
import type { EventType, Id } from '../types';

/** A tournament the player played in, with their place once it is over. */
export interface TournamentPlace {
  eventId: Id;
  eventName: string;
  tournamentId: Id;
  name: string;
  at: number;
  finished: boolean;
  /** null: still running, or played in groups (no single order). */
  place: number | null;
  /** Teams or players in it. */
  of: number;
}

export interface PlayedTable {
  locationId: Id;
  tableId: Id;
  locationName: string;
  tableName: string;
  sessions: number;
  minutes: number;
  lastAt: number;
  /** For the link to its page. Missing: the table is out of use, or its QR code was replaced since. */
  qrToken?: string;
}

/** GET /api/me/stats: only the player's own. Goals are the team's (who scored is not kept). */
export interface UserStats {
  /** Tournament matches with a result (byes not counted). */
  matches: { played: number; won: number; lost: number; drawn: number; goalsFor: number; goalsAgainst: number };
  /** The same by the type of the event, only the types played at; a booking's tournaments are among the others. */
  byType: Array<{ type: EventType; played: number; won: number }>;
  tournaments: { played: number; wins: number; podiums: number; best: number | null; list: TournamentPlace[] };
  /** Signed up (or played), and were there (checked in, or played). */
  events: { joined: number; attended: number };
  /** Approved bookings and the time played on them. */
  tables: {
    sessions: number;
    minutes: number;
    locations: Array<{ id: Id; name: string; sessions: number; minutes: number }>;
    /**
     * Every table they played at: by their own bookings (sessions, minutes), at someone else's
     * game, or in a tournament. The most used first.
     */
    top: PlayedTable[];
  };
  /** Games at bookings (PLAN.md 16.4): wins, losses and draws only against a registered side. */
  casual: { played: number; won: number; lost: number; drawn: number; goalsFor: number; goalsAgainst: number };
  lastPlayedAt: number | null;
}

export interface UserStatsRes {
  stats: UserStats;
  /** The period asked for (none: all time). */
  from: number | null;
  serverNow: number;
}
