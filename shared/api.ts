// What the API returns. The server builds these views from the documents (shared/logic.ts).
import type { HoursChange, OpeningHours } from './hours';
import type { Formation, ModeId, Tournament } from './engine/types';
import type { EquipmentItem, FeedbackKind, GameFormat, MatchReport, OfficialState, ResultConfirm, Sport, Theme } from './types';
import type {
  BallState,
  BookingMinutes,
  EventAccess,
  EventMode,
  EventStatus,
  EventType,
  Id,
  IntentMinutes,
  LockReason,
  LogEvent,
  ParticipantStatus,
  RejectReason,
  Role,
  Settings,
  TeamForm,
} from './types';

export type TableState = 'free' | 'pending' | 'busy' | 'offered' | 'locked' | 'closed';

export interface MyBooking {
  bookingId: Id;
  /** Set while the request waits for the bar: what the player shows there. */
  pending?: { token: string; code: string; minutes: BookingMinutes; expiresAt: number };
  startsAt: number;
  endsAt: number;
  ball: BallState;
  /** From when it can be extended. */
  extendFrom: number;
  /** The latest end time extensions can reach. */
  maxEndsAt: number;
  /** Who said they would join the player's plan (PLAN.md 16.1). */
  joiners?: string[];
}

export interface TableView {
  id: Id;
  name: string;
  state: TableState;
  sport: Sport;
  model?: string;
  equipment?: EquipmentItem[];
  note?: string;
  /** The booking on it plays a game for the stats (logged-in viewers): PLAN.md 16.3. */
  game?: { format: GameFormat; booker: string; mine: boolean; joined: boolean; players: number; inPlay: boolean };
  lockReason?: LockReason;
  lockNote?: string;
  /** A timed lock lifts at this time. */
  lockUntil?: number;
  /** Held by this event (lockReason is then 'event', lockNote its name). */
  eventId?: Id;
  /** An event takes the table soon: bookings must end before `at`. */
  eventSoon?: { eventId: Id; name: string; at: number };
  /** When the running booking ends (while pending: when the request lapses). */
  endsAt?: number;
  /** Players waiting in the queue (offered one included). */
  queue: number;
  /** While offered: until when. */
  offerUntil?: number;
  mine?: MyBooking;
  /** The viewer's place in this table's queue (1 = next), and whether it is offered to them. */
  myQueue?: { position: number; offered: boolean };
  /** The bar recently turned down the viewer's request for this table. */
  myRejected?: { at: number; reason: RejectReason; note?: string };
  // Staff (bar, admin) only:
  qrToken?: string;
  player?: string;
  bookingId?: Id;
  startsAt?: number;
  ball?: BallState;
  /** While pending: the length asked for, and whether the player found a fault. */
  minutes?: BookingMinutes;
  conditionOk?: boolean;
  conditionNote?: string;
  waiting?: string[];
  active?: boolean;
  /** Image ids (GET /api/img/:id); missing when the viewer may not see them (or there are none). */
  photos?: Id[];
}

export interface IntentView {
  id: Id;
  userName: string;
  at: number;
  minutes: IntentMinutes;
  mine: boolean;
  /** Who would join it (PLAN.md 16.1), and whether the viewer is one of them. */
  joiners: string[];
  joined: boolean;
}

export interface LocationView {
  id: Id;
  name: string;
  address: string;
  public: boolean;
  /** Official (approved by an admin); a user's own location is not until then (PLAN.md 13.). */
  official: boolean;
  barOpen: boolean;
  /** The opening hours, if given, and what comes next by them. */
  hours?: OpeningHours & { next?: HoursChange };
  settings: Settings;
  tables: TableView[];
  intents: IntentView[];
  /** Image ids; empty when there are none or the viewer may not see them. */
  photos: Id[];
  photosPublic: boolean;
  /** There are photos, but only for logged-in users. */
  photosHidden: boolean;
}

export interface LocationSummary {
  id: Id;
  /** Its name in the address. */
  slug: string;
  name: string;
  address: string;
  public: boolean;
  barOpen: boolean;
  tables: number;
  free: number;
  intents: number;
  /** Its active tables by sport, the most first. */
  sports: Array<{ sport: Sport; count: number }>;
  /** The first photo, when the viewer may see it. */
  cover?: Id;
}

/** The admins' list: deleted locations too. */
export interface AdminLocationSummary extends LocationSummary {
  deletedAt?: number;
  official: OfficialState;
  /** An official own location renamed (or moved) since an admin last looked. */
  changedAt?: number;
  /** A user's own location: who made it. */
  owner?: { id: Id; name: string; email: string };
  /** Waiting for approval: the request. */
  requestedAt?: number;
  note?: string;
}

export interface Activity {
  /** The running booking, or the request waiting for the bar (pending). */
  booking?: { locationId: Id; locationName: string; tableName: string; qrToken: string; endsAt: number; ball: BallState; pending: boolean };
  queue?: { locationId: Id; locationName: string; tableName: string; qrToken: string; position: number; offered: boolean };
  intent?: { locationId: Id; locationName: string; id: Id; at: number; minutes: IntentMinutes };
  /** Balls the user has not brought back, past the grace time: no new booking until settled. */
  overdueBalls: number;
}

/**
 * What the user is playing in right now, the header's first button: a booking (their own, asked
 * for or running), a game they joined at someone else's, or a running tournament.
 */
export type NowView = { locationName: string } & (
  | { kind: 'booking' | 'game'; qrToken: string; tableName: string; endsAt: number; pending: boolean }
  | { kind: 'tournament'; eventId: Id; tournamentId: Id; eventName: string; name: string; match?: { tableName: string | null; opponent: string } }
);

export interface MeUser {
  id: Id;
  name: string;
  email: string;
  verified: boolean;
  rulesVersion: number;
  /** The terms of use and privacy notice version accepted (0: not yet). */
  termsVersion: number;
  /** Has a password (else Google only): deleting the account asks for it, or for the email. */
  hasPassword: boolean;
  banned: boolean;
  role: Role;
  lang?: string;
  theme?: Theme;
  avatarId?: Id;
}

export interface MeRes {
  user: MeUser | null;
  activity: Activity | null;
  /** Locations whose bar the user works (bar role, or local admin): their bar button leads there. */
  barOf: Id[];
  /** Locations the user is the local admin of: their "Manage" button leads there. */
  manageOf: Id[];
  /** Published events, not over yet, the user is signed up for (or waits in line): the header's first button when nothing is on now. */
  myEvents: Id[];
  /** Running now: goes before the events. There may be several, even at one location. */
  myNow: NowView[];
  /** The user's own location (PLAN.md 13.), and whether they may make one. */
  ownLocationId?: Id;
  canCreateLocation: boolean;
  /** "Continue with Google" is set up on this server. */
  google: boolean;
  serverNow: number;
}

export interface TableRes {
  /** closesAt: the bar closes by itself then (bookings end too). */
  location: { id: Id; name: string; barOpen: boolean; settings: Settings; closesAt?: number };
  table: TableView;
  /** The viewer is barred at this location (by its local admin). */
  bannedHere?: boolean;
  serverNow: number;
}

export interface ReportView {
  at: number;
  tableId?: Id;
  tableName?: string;
  userName?: string;
  note: string;
  kind: string;
}

export interface BarRes {
  location: LocationView;
  /** Bookings whose ball is out, oldest first. */
  ballsOut: Array<{ bookingId: Id; tableName: string; player: string; since: number; endedAt: number; overdue: boolean }>;
  reports: ReportView[];
  serverNow: number;
}

/** What the bar sees after scanning a player's QR code. */
export interface ConfirmView {
  bookingId: Id;
  tableId: Id;
  tableName: string;
  player: string;
  minutes: BookingMinutes;
  requestedAt: number;
  expiresAt: number;
  conditionOk: boolean;
  conditionNote?: string;
  /** Balls the player still owes (past the grace time): approving is refused. */
  overdueBalls: number;
  banned: boolean;
  /** The player's profile picture: the bar sees who it is. */
  avatarId?: Id;
}

export interface AdminLocationRes {
  location: LocationView;
  /** Soft-deleted (only admins see it, and may restore it). */
  deletedAt?: number;
  /** The users who work this location's bar. */
  barUsers: Array<{ id: Id; name: string; email: string }>;
  /** Its local admins. */
  managers: Array<{ id: Id; name: string; email: string }>;
  /** Where its official approval stands (PLAN.md 13.). */
  official: {
    state: OfficialState;
    note?: string;
    requestedAt?: number;
    decidedAt?: number;
    reason?: string;
    changedAt?: number;
    /** A refused request can be sent again from then on. */
    requestAgainAt?: number;
  };
  /** A user's own location: who made it. */
  owner?: { id: Id; name: string; email: string };
  /** The viewer may delete it: an admin, or its maker while it is not official. */
  canDelete: boolean;
  /** At most this many tables (a location that is not official has fewer). */
  maxTables?: number;
  serverNow: number;
}

export interface EventView extends LogEvent {
  userName?: string;
  byName?: string;
  tableName?: string;
  /** In a user's log (it spans locations). */
  locationName?: string;
}

export interface AdminUserView {
  id: Id;
  name: string;
  email: string;
  verified: boolean;
  createdAt: number;
  banned: boolean;
  banNote?: string;
  role: Role;
  barOf: Id[];
  /** The locations this user is the local admin of. */
  managerOf: Id[];
  /** An admin from the server's ADMIN_EMAILS: the role cannot be changed here. */
  fixedAdmin: boolean;
  avatarId?: Id;
  /** Barred at these locations by their local admin. */
  locationBans: Array<{ locationId: Id; locationName: string; note: string }>;
  /** Where they first came from (PLAN.md 17); missing: signed up before it was kept. */
  source?: {
    kind: 'table' | 'event' | 'code' | 'direct';
    locationId?: Id;
    locationName?: string;
    tableName?: string;
    eventId?: Id;
    eventName?: string;
    invite?: true;
  };
}

/** Sign-ups by where they came from (GET /api/admin/signups). */
export interface SignupStatsRes {
  /** 0: all time. */
  days: number;
  total: number;
  kinds: Array<{ kind: 'table' | 'event' | 'code' | 'direct' | 'unknown'; n: number }>;
  locations: Array<{ locationId: Id; name: string; n: number }>;
}

/** Feedback as the admins see it: with who sent it. */
export interface AdminFeedbackView {
  id: Id;
  kind: FeedbackKind;
  text: string;
  imageIds: Id[];
  page?: string;
  device?: string;
  createdAt: number;
  doneAt?: number;
  user: { id: Id; name: string; email: string; avatarId?: Id } | null;
}

/** The admin's user list: who to show, and in what order. */
export const USER_FILTERS = ['all', 'user', 'bar', 'manager', 'admin', 'banned'] as const;
export type UserFilter = (typeof USER_FILTERS)[number];
export const USER_SORTS = ['new', 'old', 'name'] as const;
export type UserSort = (typeof USER_SORTS)[number];

/**
 * Someone who has been at a location (opened a table's QR code or an event, booked, planned,
 * signed up), as its local admin sees them: the name and picture only, no email.
 */
export interface LocationUserView {
  id: Id;
  name: string;
  avatarId?: Id;
  lastSeen: number;
  /** Barred here, why and by whom. */
  bannedHere?: { note: string; at: number; byName?: string };
  /** Banned in the whole app by an admin. */
  bannedEverywhere: boolean;
  /** An admin, a local admin of the location, or oneself: cannot be barred here. */
  locked: boolean;
}

// ------------------------------------------------------------------ events (gatherings)

export interface PlayEventSummary {
  id: Id;
  locationId: Id;
  locationName: string;
  type: EventType;
  name: string;
  startsAt: number;
  endsAt: number;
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
  /** On the waiting list: their place (1 = next). */
  position?: number;
  checkedIn: boolean;
}

export interface PlayEventView {
  id: Id;
  locationId: Id;
  locationName: string;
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
  registrationEndsAt: number;
  tables: Array<{ id: Id; name: string }>;
  setupMin: number;
  capacity: number | null;
  teamForm: TeamForm;
  mode?: EventMode;
  access: EventAccess;
  status: EventStatus;
  registered: number;
  waitlist: number;
  /** Signing up is possible now (published, before the deadline, open to the viewer). */
  registrationOpen: boolean;
  /** Names are shown to logged-in viewers only. */
  participants?: PlayEventParticipantView[];
  me?: PlayEventParticipantView;
  /** Admins and the location's bar users: edit, publish, remove participants. */
  canManage: boolean;
  /** Players may say "I am here" now. */
  checkInOpen: boolean;
  /** How many on the list are here. */
  checkedIn: number;
  /** The viewer's next (or current) match in a running tournament. */
  myMatch?: { tournamentId: Id; tournamentName: string; matchId: Id; tableName: string | null; opponent: string };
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
  event: { id: Id; name: string; locationId: Id; status: EventStatus; cup?: CupView };
  /** Names of the location's tables (the matches name them). */
  tables: Array<{ id: Id; name: string; active: boolean }>;
  canManage: boolean;
  /** Who entered what (shown at the matches). */
  reports: Array<Pick<MatchReport, 'matchId' | 'side' | 'name' | 'sets' | 'at'> & { staff: boolean }>;
  /** Matches whose two sides entered different results. */
  disputes: Id[];
  /** The event's rule for players' results. */
  resultConfirm: ResultConfirm;
  /** Logged-in viewers, while a tournament runs. */
  queue?: PlayQueueView;
  /** Changes with every change of the event: polling sends it back and gets `unchanged`. */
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
  /** Its players on a break. */
  away: string[];
  /** It waited as long as it may: it goes on (or stays on) a table although someone is missing. */
  overdue: boolean;
  mine: boolean;
  position?: number;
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

// ------------------------------------------------------------------ the player's own summary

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

/** The table type catalog (PLAN.md 15.): the labels to choose from, and the viewer's requests. */
export interface TableTypesRes {
  catalog: Record<Sport, string[]>;
  /** The viewer's own requests (for an admin: every entry not built in). */
  requests: TableTypeView[];
}

export interface TableTypeView {
  id: Id;
  sport: Sport;
  label: string;
  brand: string;
  model: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
  note?: string;
  reason?: string;
  locationName?: string;
  /** For the admins: who asked. */
  requester?: { name: string; email: string };
}

// ------------------------------------------------------------------ games at bookings (PLAN.md 16.)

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
  /** The usual target, for the form. */
  target: number;
  maxPlayers: number;
  /** The tournaments started at this booking. */
  cup?: { eventId: Id; tournaments: TournamentSummary[] };
  /** The booker's unfinished ones from an earlier booking: may go on here. */
  resumable?: { eventId: Id; names: string[] };
  serverNow: number;
}

/** The viewer's games: those waiting for their confirmation, and the latest ones. */
export interface MyGamesRes {
  toConfirm: GameRowView[];
  recent: GameRowView[];
  serverNow: number;
}
