// Events (gatherings): one document with its participants and tournaments.
import type { SetScore, Tournament } from '../engine/types';
import type { Id } from './common';

// "Event" here is a tournament, club night… at a location. Not to be mixed up with the log
// (LogEvent / EventKind), which is older and keeps its name.

export const EVENT_TYPES = ['tournament', 'club_night', 'practice', 'league', 'private', 'other'] as const;

export type EventType = (typeof EVENT_TYPES)[number];

/** How players make teams: alone, in pairs they choose, or drawn pairs (DYP). */
export const TEAM_FORMS = ['single', 'doubles', 'dyp'] as const;

export type TeamForm = (typeof TEAM_FORMS)[number];

/** The tournament systems of the Sevent engine (a suggestion for the day; optional). */
export const EVENT_MODES = [
  'swiss',
  'round_robin',
  'rounds',
  'elimination',
  'double_elimination',
  'monster_dyp',
  'last_one_standing',
  'whist',
  'fixed_positions',
] as const;

export type EventMode = (typeof EVENT_MODES)[number];

/** draft: only staff see it. published: open (holds its tables). finished / cancelled: over. */
export type EventStatus = 'draft' | 'published' | 'finished' | 'cancelled';

/** open: any registered user may sign up. invite: only the invited (always on a hidden location). */
export type EventAccess = 'open' | 'invite';

/**
 * How a player's result counts. both: only once the other side enters the same score (until
 * then it waits; another score is a dispute for staff). single: the first entry counts and is
 * final for players (staff can still change it).
 */
export const RESULT_CONFIRMS = ['both', 'single'] as const;

export type ResultConfirm = (typeof RESULT_CONFIRMS)[number];

/** invited: asked by the organizer, not yet answered. left: left or declined. removed: taken off by the organizer. */
export type ParticipantStatus = 'invited' | 'registered' | 'waitlist' | 'left' | 'removed';

export interface Participant {
  userId: Id;
  name: string;
  status: ParticipantStatus;
  /** When they signed up: the waiting list goes in this order. */
  at: number;
  /** The partner they named (doubles); confirmed when the partner names them too. */
  partnerId?: Id;
  checkedInAt?: number;
  /** The make of table they chose (Table.model); missing: any. */
  tableModel?: string;
  /** Invited by the organizer (then they may sign up to an invitation-only event). */
  invitedAt?: number;
  invitedBy?: Id;
  /** Left, declined or taken off: when, and what they were before (the organizers see it). */
  leftAt?: number;
  leftFrom?: 'registered' | 'waitlist' | 'invited';
}

export interface PlayEvent {
  id: Id;
  locationId: Id;
  /** Deleted by an admin or the local admin: nobody sees it, it counts nowhere, and it may be restored. */
  deletedAt?: number;
  /** It was the local admin: they may restore it too. What an admin deleted, only an admin. */
  deletedLocally?: true;
  /** The tournaments of a booking (shared/games/cup.ts): in no list, run by the booker, on this table. */
  booking?: { id: Id; tableId: Id };
  type: EventType;
  name: string;
  description: string;
  prizes: string;
  fee: string;
  startsAt: number;
  /** The end; with endOpen, the latest one (OPEN_END_MS after the start) until it is closed. */
  endsAt: number;
  /** No end was given: the event lasts until it is closed ("finished" sets endsAt), at most OPEN_END_MS. */
  endOpen?: true;
  /** Signing up (and leaving) closes at this time; not given, the start (with endOpen: the latest end, so until it is closed). */
  registrationEndsAt: number;
  /** New players may sign up after registrationEndsAt too, until the end. */
  lateSignup?: boolean;
  /** False: its matches count in no statistics, where the type leaves that to the organizer (shared/events/statistics.ts). */
  inStats?: boolean;
  /** Who signs up may choose a make of table, where the event has several (shared/events/tableChoice.ts). */
  tableChoice?: boolean;
  tableIds: Id[];
  /** The tables are held from this many minutes before the start. */
  setupMin: number;
  /** Players beyond this wait in line; null: no limit. */
  capacity: number | null;
  teamForm: TeamForm;
  mode?: EventMode;
  access: EventAccess;
  status: EventStatus;
  organizerId: Id;
  createdAt: number;
  updatedAt: number;
  /** The organizers' last change of the fields (never the same twice): a form opened before it is not saved over it. */
  editedAt?: number;
  participants: Participant[];
  /** The secret of the invitation link and QR code: whoever opens it may sign up. */
  inviteToken?: string;
  /** When the reminder emails went out (one day before). */
  remindedAt?: number;
  /** The competitions played at the event (the engine from Sevent: shared/engine). */
  tournaments?: Tournament[];
  /** Who entered which result (players for their own match, or staff), for confirmation and disputes. */
  matchReports?: MatchReport[];
  /** The coin tosses before matches (shared/events/toss.ts): one per match. */
  matchTosses?: MatchToss[];
  /** Whether a result needs both sides (default) or one entry; admins and local admins change it any time. */
  resultConfirm?: ResultConfirm;
  /** A draft shown ahead (PLAN.md 18): players see it and may say they are interested. */
  announced?: true;
  /** Who is interested in an announced draft: signed up for them when it is published. */
  interested?: EventInterest[];
  /** While tournaments run (PLAN.md 19): the matches waiting for a table, of all of them, in order. */
  queue?: Id[];
  /** By match: how often others went before it because of a break, since when; called: by the organizer. */
  skips?: Record<Id, { n: number; at: number; called?: true }>;
  /** Players' short breaks; gone once no tournament runs. */
  breaks?: EventBreak[];
}

export interface EventBreak {
  userId: Id;
  at: number;
  until: number;
  /** Came back, or the time was up. */
  endedAt?: number;
  /** Given by the organizer: does not count against the player's own. */
  staff?: true;
  /** The running tournaments they played in then. */
  tournamentIds: Id[];
}

export interface EventInterest {
  userId: Id;
  name: string;
  at: number;
}

/**
 * A result as someone entered it. Players enter their own match: the first entry counts, the
 * other side confirms it (same score) or disputes it (another score); staff decide.
 */
export interface MatchReport {
  tournamentId: Id;
  matchId: Id;
  userId: Id;
  name: string;
  /** The reporter's side in the match; staff reports have none. */
  side: 0 | 1 | null;
  /** In the match's orientation (a = side 0). */
  sets: SetScore[];
  at: number;
}

/** A coin tossed before a match: the side that won chooses the table side or the kick-off. */
export interface MatchToss {
  tournamentId: Id;
  matchId: Id;
  winner: 0 | 1;
  /** Who tossed it (a player of the match, staff, or 'system' where the server tosses): no name kept, the sides' names tell who won. */
  by: Id;
  at: number;
}

/** Players check in ("I am here") from this many minutes before the start until the end. */
export const CHECKIN_MIN = 60;
