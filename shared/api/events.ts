// Events, their tournaments, and the match queue. `tz`: the location's time zone (see LocationView).
import type { TablePosition } from '../engine/positions';
import type { Formation, ModeId, TossDecides, TossRule, Tournament } from '../engine/types';
import type { EventAccess, EventMode, EventStatus, EventType, Id, MatchReport, ParticipantStatus, ResultConfirm, Sport, TeamForm } from '../types';

/** For the admins: a deleted event, which they may restore. */
export interface DeletedEvent {
  id: Id;
  name: string;
  locationName: string;
  tz: string | null;
  startsAt: number;
  endsAt: number;
  deletedAt: number;
}

export interface PlayEventSummary {
  id: Id;
  locationId: Id;
  locationName: string;
  tz: string | null;
  type: EventType;
  name: string;
  startsAt: number;
  endsAt: number;
  /** No end was given: it lasts until it is closed (endsAt is the latest end). */
  endOpen?: true;
  status: EventStatus;
  access: EventAccess;
  capacity: number | null;
  registered: number;
  waitlist: number;
  /** The viewer's own status, if they signed up. */
  my?: ParticipantStatus;
  /** An announced draft (PLAN.md 18), with how many are interested. */
  announced?: true;
  interested?: number;
  /** The viewer is interested. */
  myInterest?: true;
  /** The podium of each finished tournament (the archive shows it). */
  results: Array<{ name: string; podium: Placing[] }>;
}

/** A final place (shared places repeat: two third places in an elimination bracket). */
export interface Placing {
  place: number;
  name: string;
}

export interface PlayEventParticipantView {
  userId: Id;
  name: string;
  status: ParticipantStatus;
  partnerId?: Id;
  partnerName?: string;
  /** Both named each other. */
  partnerConfirmed: boolean;
  /** The make of table they chose. */
  tableModel?: string;
  /** On the waiting list: their place (1 = next). */
  position?: number;
  checkedIn: boolean;
}

export interface PlayEventView {
  id: Id;
  locationId: Id;
  locationName: string;
  tz: string | null;
  locationAddress: string;
  /** The location is official; a user's own one not yet (PLAN.md 13.): the page says so. */
  locationOfficial: boolean;
  type: EventType;
  name: string;
  description: string;
  prizes: string;
  fee: string;
  startsAt: number;
  endsAt: number;
  /** No end was given: it lasts until it is closed (endsAt is the latest end). */
  endOpen?: true;
  registrationEndsAt: number;
  /** Signing up goes on after that too, until the end. */
  lateSignup: boolean;
  /** Its matches count in the players' statistics. */
  inStats: boolean;
  /** Who signs up may choose a make of table… */
  tableChoice: boolean;
  /** …of these (none: there is nothing to choose). */
  tableModels: string[];
  tables: Array<{ id: Id; name: string; sport: Sport }>;
  setupMin: number;
  capacity: number | null;
  teamForm: TeamForm;
  mode?: EventMode;
  access: EventAccess;
  status: EventStatus;
  registered: number;
  waitlist: number;
  /** Signing up is possible now (published, not closed yet, open to the viewer). */
  registrationOpen: boolean;
  /** Names are shown to logged-in viewers only. */
  participants?: PlayEventParticipantView[];
  me?: PlayEventParticipantView;
  /** Admins and the location's bar users: edit, publish, remove participants. */
  canManage: boolean;
  /** For organizers: sent back with the form, it tells whether the fields changed since it was opened. */
  editedAt?: number;
  /** Players may say "I am here" now. */
  checkInOpen: boolean;
  /** How many on the list are here. */
  checkedIn: number;
  /** The viewer's next (or current) match in a running tournament. `toStart`: its players start it with a button. */
  myMatch?: { tournamentId: Id; tournamentName: string; matchId: Id; tableName: string | null; opponent: string; /** Where they play, if the tournament says so. */ position?: TablePosition; /** Its sets alternate between two tables: the first one's. */ firstTable?: string; toStart?: true; startedAt?: number };
  tournaments: TournamentSummary[];
  cup?: CupView;
  /** Logged-in viewers, while a tournament runs: the matches of all of them. */
  queue?: PlayQueueView;
  /** The viewer was invited (or came with the invitation link): may sign up to an invitation-only event. */
  invited: boolean;
  /** For organizers: the secret of the invitation link (/?e=<id>&i=<token>). */
  inviteToken?: string;
  /** Whether players' results need both sides or one entry. */
  resultConfirm: ResultConfirm;
  /** Admins and the location's local admins: may switch resultConfirm. */
  canSetResultConfirm?: boolean;
  /** A draft shown ahead (PLAN.md 18). */
  announced: boolean;
  /** Players may say "I'm interested" now. */
  interestOpen: boolean;
  interestedCount: number;
  /** Their names, for logged-in viewers. */
  interested?: string[];
  myInterest: boolean;
  /** For organizers: who left, declined an invitation or was taken off (time: missing before it was kept). */
  gone?: Array<{ userId: Id; name: string; status: 'left' | 'removed'; from?: 'registered' | 'waitlist' | 'invited'; at?: number }>;
}

export interface TournamentSummary {
  id: Id;
  name: string;
  mode: ModeId;
  sport: Sport;
  formation: Formation;
  status: 'running' | 'finished';
  round: number;
  participants: number;
  /** Places 1–3 once finished. */
  podium: Placing[];
}

/** A tournament of an event, with what its page needs around it. */
export interface TournamentRes {
  tournament: Tournament;
  event: { id: Id; name: string; locationId: Id; tz: string | null; status: EventStatus; cup?: CupView };
  /** The location's tables (the matches name them). `held`: one of the event's own. */
  tables: Array<{ id: Id; name: string; sport: Sport; active: boolean; held: boolean }>;
  canManage: boolean;
  /** Who entered what (shown at the matches). */
  reports: Array<Pick<MatchReport, 'matchId' | 'side' | 'name' | 'sets' | 'at'> & { staff: boolean }>;
  /** Matches whose two sides entered different results. */
  disputes: Id[];
  /** The coin tosses before matches: the side that won chooses the table side or the kick-off. */
  tosses: Array<{ matchId: Id; winner: 0 | 1; at: number }>;
  /** The tournament's toss: off, by button or by the server, and what it decides. */
  toss: TossRule;
  /** The event's rule for players' results. */
  resultConfirm: ResultConfirm;
  /** Logged-in viewers, while a tournament runs. */
  queue?: PlayQueueView;
  /** Changes with every change of the event: polling sends it back and gets `unchanged`. */
  version: number;
  serverNow: number;
}

/** The event on a TV (its page: /e/:id/tv): nothing about the viewer, or about who is on a break. */
export interface ScreenRes {
  name: string;
  locationName: string;
  tz: string | null;
  startsAt: number;
  endsAt: number;
  /** No end was given: it lasts until it is closed (endsAt is the latest end). */
  endOpen?: true;
  /** Anyone may open the event: its QR code is shown. */
  open: boolean;
  /** `toss`: the side that won the coin toss; `decides`: what it won (the side, the kick-off, or the choice). */
  now: Array<Pick<PlayQueueRow, 'matchId' | 'sides' | 'tableName' | 'startedAt'> & { tournamentName?: string; toss?: 0 | 1; decides?: TossDecides }>;
  next: ScreenRes['now'];
  /** The running ones; when none runs, the finished ones. */
  tournaments: Tournament[];
  /** Places 1–3 of the finished ones, by tournament. */
  podiums: Record<Id, Placing[]>;
  tables: Array<{ id: Id; name: string }>;
  /** As TournamentRes.version. */
  version: number;
  serverNow: number;
}

/** An event that holds a booking's tournaments: its table, and whether the booking still runs. */
export interface CupView {
  tableName: string;
  qrToken: string;
  active: boolean;
  until?: number;
}

export interface PlayQueueRow {
  tournamentId: Id;
  tournamentName: string;
  matchId: Id;
  sides: [string, string];
  /** On this table now. */
  tableName?: string;
  /** It is being played since. */
  startedAt?: number;
  /** Its players on a break. */
  away: string[];
  /** It waited as long as it may: it goes on (or stays on) a table although someone is missing. */
  overdue: boolean;
  mine: boolean;
  position?: number;
  /** It waits for a table of these makes, chosen by its players. */
  tableModels?: string[];
}

/** The event's common queue of matches (PLAN.md 19). */
export interface PlayQueueView {
  /** More tournaments run: each match says which it belongs to. */
  several: boolean;
  now: PlayQueueRow[];
  next: PlayQueueRow[];
  /** All the waiting ones. */
  waiting: number;
  /** The viewer plays in a running tournament: may ask for a break. */
  plays: boolean;
  breakUntil?: number;
  breaksLeft: number;
  breaks: Array<{ userId: Id; name: string; until: number }>;
  /** For organizers: who can be given a break. */
  people?: Array<{ userId: Id; name: string }>;
}

export interface PlayEventRes {
  event: PlayEventView;
  serverNow: number;
}
