// The tournament model (moved from Sevent). A tournament lives inside a Play event: its
// participants come from the event's players, its tables from the event's tables.
//
// Every mode shares the same Match/Side/result model, so the engine and the UI only differ
// in how the next matches are generated.
import type { Sport } from '../types';

export type Id = string;

/** Optional skill tier used to balance drawn doubles (A with B). */
export type Level = 'A' | 'B' | null;
export type Position = 'attack' | 'defense' | 'any';

/** A player as the engine sees one: in Play, an event participant (id = user id). */
export interface Player {
  id: Id;
  name: string;
  level: Level;
  position: Position;
  archived: boolean;
  createdAt: number;
}

export interface MatchSettings {
  /** 'goals': enter the score of each set (goals, points… by the sport); 'quick': only pick the winner. */
  scoring: 'goals' | 'quick';
  goalsToWin: number;
  winningSets: number;
  /** A set is won only this far ahead (table tennis: 11:9, 12:10). 1 or missing: one is enough, and any score is taken. */
  winBy?: 1 | 2;
  /** With winBy 2: only the deciding set (the last one there can be) is won two ahead, the others as without it. */
  winByIn?: 'last';
  allowDraw: boolean;
  pointsWin: number;
  pointsDraw: number;
  /** A bye counts as a won match (points and win). */
  rateByes: boolean;
  /** Double elimination: the lower bracket is played to this instead. Missing: the same everywhere. */
  lower?: Pick<MatchSettings, 'goalsToWin' | 'winningSets'>;
}

export type ModeId =
  | 'swiss'
  | 'round_robin'
  | 'rounds'
  | 'elimination'
  | 'double_elimination'
  | 'monster_dyp'
  | 'last_one_standing'
  | 'whist'
  | 'fixed_positions';

/**
 * How players become the units that play each other.
 *  single      – everyone plays alone (1 vs 1)
 *  fixed_pairs – doubles picked by hand, fixed for the tournament
 *  draw_pairs  – doubles drawn at the start (A+B balanced), fixed for the tournament
 *  rotating    – new partner every round (MonsterDYP, Last One Standing)
 */
export type Formation = 'single' | 'fixed_pairs' | 'draw_pairs' | 'rotating';

/** The unit that collects points: a single player or a fixed team. */
export interface Participant {
  id: Id;
  name: string;
  playerIds: Id[];
  /** 1 = strongest / first in the starting order. */
  seed: number;
  /** Single-player participants keep the player's tier (used by DYP pairing). */
  level?: Level;
}

/** One side of a match. Team modes: one participant. Rotating modes: two players. */
export interface Side {
  participantIds: Id[];
  /** Which of its two people plays in front, where the tournament says so (positions.ts). */
  front?: 0 | 1;
}

export interface SetScore {
  a: number;
  b: number;
}

export type Winner = 0 | 1 | 'draw';

export type BracketStage = 'main' | 'third' | 'winners' | 'losers' | 'final' | 'reset';

export interface Match {
  id: Id;
  round: number;
  /** Round-robin group (0-based), when the tournament is split into groups. */
  group?: number;
  /**
   * Bracket position. Single elimination: 'main' / 'third' (round = Match.round).
   * Double elimination: 'winners' / 'losers' with their own round number,
   * then 'final' and 'reset' (the second final, only if the lower-bracket winner wins the first).
   */
  bracket?: { stage: BracketStage; slot: number; round?: number };
  sides: [Side, Side];
  /** One side is empty and the other advances / gets the bye. */
  bye: boolean;
  tableId: Id | null;
  /** A final whose sets alternate between two tables (shared/events/tableChoice.ts): the second one. */
  otherTableId?: Id;
  sets: SetScore[];
  winner: Winner | null;
  status: 'pending' | 'done';
  /** Its players (or staff) started it: its clock runs until the first result entered (endedAt). Missing: nobody did. */
  startedAt?: number;
  endedAt?: number;
}

export interface ModeOptions {
  /** Starting order of participants for round 1 / seeding. */
  seeding: 'order' | 'random';
  /** round_robin: number of groups. */
  groups: number;
  /** round_robin: play everyone twice. */
  doubleRound: boolean;
  /** elimination: play a match for third place. */
  thirdPlace: boolean;
  /** last_one_standing: lives per player. */
  lives: number;
  /** fixed_positions: how many times everybody plays in each position. Missing: once. */
  positionTimes?: number;
}

/** The coin toss before matches (shared/events/toss.ts). */
export const TOSS_MODES = ['off', 'button', 'auto'] as const;
export const TOSS_DECIDES = ['choice', 'side', 'kickoff'] as const;
export interface TossRule {
  /** off: none. button: a player of the match (or the organizer) tosses. auto: the server tosses as the match gets its table. */
  mode: (typeof TOSS_MODES)[number];
  /** choice: the winner chooses the table side or the kick-off. side: the winner chooses the side. kickoff: the winner kicks off. */
  decides: (typeof TOSS_DECIDES)[number];
}
export type TossDecides = TossRule['decides'];

export interface Tournament {
  id: Id;
  name: string;
  /** The Play event it belongs to. */
  eventId: Id;
  mode: ModeId;
  /** The sport of its tables (shared/engine/sports.ts); missing: foosball. */
  sport?: Sport;
  formation: Formation;
  participants: Participant[];
  tableIds: Id[];
  /** The makes of its tables, where there are several to choose from (shared/events/tableChoice.ts). */
  tableModels?: Record<Id, string>;
  settings: MatchSettings;
  options: ModeOptions;
  /** Missing: by button, the winner chooses (as before it could be set). */
  toss?: TossRule;
  /** Its players start each match, and enter a result only after that. Missing: made before this was so. */
  startsByButton?: true;
  matches: Match[];
  /** Highest round generated so far. */
  round: number;
  status: 'running' | 'finished';
  createdAt: number;
  finishedAt?: number;
}

export const DEFAULT_SETTINGS: MatchSettings = {
  scoring: 'goals',
  goalsToWin: 7,
  winningSets: 1,
  allowDraw: false,
  pointsWin: 2,
  pointsDraw: 1,
  rateByes: false,
};

export const DEFAULT_OPTIONS: ModeOptions = {
  seeding: 'random',
  groups: 1,
  doubleRound: false,
  thirdPlace: true,
  lives: 3,
};
