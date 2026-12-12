// Data shared by the server and the app. Times are epoch milliseconds (UTC).
import type { OpeningHours } from './hours';
import type { SetScore, Tournament } from './engine/types';

export type Id = string;

/** Bump when the rules change: every user has to accept the new version. */
export const RULES_VERSION = 1;

/**
 * user: plays. bar: also works the bar of the locations in barOf. admin: everything, and gives
 * roles (the server's ADMIN_EMAILS are admins whatever their stored role says).
 */
export const ROLES = ['user', 'bar', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const BOOKING_MINUTES = [30, 60] as const;
export type BookingMinutes = (typeof BOOKING_MINUTES)[number];

export const INTENT_MINUTES = [30, 60, 90, 120] as const;
export type IntentMinutes = (typeof INTENT_MINUTES)[number];

export const LOCK_REASONS = ['repair', 'damage', 'dirty', 'event', 'other'] as const;
export type LockReason = (typeof LOCK_REASONS)[number];

/** How long the bar can lock a table for (minutes); without one it stays locked until unlocked. */
export const LOCK_MINUTES = [15, 30, 60, 120] as const;

export const REJECT_REASONS = ['not_here', 'ball_debt', 'table_bad', 'other'] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

export interface Settings {
  /** A booking can be extended in its last this many minutes. */
  extendWindowMin: number;
  /** A booking (with extensions) can last at most this long. */
  maxTotalMin: number;
  /** A freed table is offered to the head of the queue for this long. */
  offerMin: number;
  /** A queue entry lapses this long after it was last refreshed. */
  queueTtlMin: number;
  /** A ball is overdue this long after the booking ended. */
  ballGraceMin: number;
  /** A booking request waits this long for the bar to approve it, then lapses. */
  confirmMin: number;
}

export const DEFAULT_SETTINGS: Settings = {
  extendWindowMin: 10,
  maxTotalMin: 120,
  offerMin: 3,
  queueTtlMin: 60,
  ballGraceMin: 15,
  confirmMin: 10,
};

export interface TableLock {
  reason: LockReason;
  note?: string;
  at: number;
  /** Who locked it: a user id (older locks: 'bar'). */
  by: string;
  /** Lifts by itself at this time; without it the lock stays until unlocked. */
  until?: number;
}

export interface Table {
  id: Id;
  name: string;
  /** The token in the table's QR code. */
  qrToken: string;
  /** When the QR code was last replaced: the links given out before do not follow. */
  qrAt?: number;
  active: boolean;
  lock?: TableLock;
  /** When the lock was last lifted: the queue's offers count from then. */
  unlockedAt?: number;
  /** Image ids (GET /api/img/:id), the first one shown first. */
  photos?: Id[];
  /** What is played on it; missing: foosball (every table before this existed). */
  sport?: Sport;
  /** Make and model, e.g. "Garlando Pro Champion". */
  model?: string;
  /** What the bar hands out with it: balls, bats, darts… */
  equipment?: EquipmentItem[];
  /** Anything players should know ("the left goalie rod is a bit loose"). */
  note?: string;
}

/** The games a table (or board, or court) can be for. */
export const SPORTS = ['foosball', 'table_tennis', 'teqball', 'billiards', 'darts', 'air_hockey', 'other'] as const;
export type Sport = (typeof SPORTS)[number];

export interface EquipmentItem {
  name: string;
  count: number;
}

/**
 * A table type in the catalog (PLAN.md 15.), per sport. The built-in ones are in the code; the rest
 * a local admin asked for and an admin approved (or an admin added).
 */
export interface TableType {
  id: Id;
  /** Missing: foosball (the first entries were all foosball). */
  sport?: Sport;
  brand: string;
  /** Empty: the brand only ("Bonzini"). */
  model: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
  requestedBy?: Id;
  /** The location it was asked for. */
  locationId?: Id;
  note?: string;
  decidedAt?: number;
  decidedBy?: Id;
  reason?: string;
}

/** A table's details: how long they may be. */
export const TABLE_INFO_LIMITS = { model: 80, note: 300, items: 10, itemName: 60, count: 99 } as const;

export type BallState = 'none' | 'out' | 'back' | 'lost';
export type EndedBy = 'user' | 'bar' | 'admin' | 'close' | 'lock';

/**
 * pending: the player asked for the table and shows a QR code at the bar; it holds the table
 * until endsAt (requestedAt + confirmMin), then lapses. active: the bar approved it, the clock
 * and the ball run. rejected / cancelled: the bar turned it down, or it was withdrawn (by the
 * player, a lock or the bar closing).
 */
export type BookingStatus = 'pending' | 'active' | 'rejected' | 'cancelled';

export interface Booking {
  id: Id;
  tableId: Id;
  userId: Id;
  userName: string;
  /** Missing on bookings made before requests existed: those are active. */
  status?: BookingStatus;
  /** While pending: when asked. Once active: when approved. */
  startsAt: number;
  /** While pending: when the request lapses. Once active: when the booking ends. */
  endsAt: number;
  endedAt?: number;
  endedBy?: EndedBy;
  /** The length asked for; the clock starts at approval. */
  minutes?: BookingMinutes;
  requestedAt?: number;
  /** In the player's QR code: lets the bar approve. Single use, dropped at approval. */
  confirmToken?: string;
  /** Four digits on the player's screen, for approving without a camera. */
  confirmCode?: string;
  approvedAt?: number;
  rejectReason?: RejectReason;
  rejectNote?: string;
  /** The player said the table was fine when they took it. */
  conditionOk: boolean;
  /** What the player said was wrong with the table. */
  conditionNote?: string;
  ball: BallState;
  ballOutAt?: number;
  ballBackAt?: number;
  /** A game for the stats (PLAN.md 16.): its format and who is in it. */
  game?: GameSession;
  /** The event that holds the tournaments played at this booking. */
  cupId?: Id;
  /** Those who said they would join the player's plan ("Jövök"), kept from it at booking. */
  joiners?: IntentJoiner[];
}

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

export interface QueueEntry {
  id: Id;
  tableId: Id;
  userId: Id;
  userName: string;
  joinedAt: number;
  refreshedAt: number;
}

export interface Intent {
  id: Id;
  userId: Id;
  userName: string;
  /** Planned arrival. */
  at: number;
  minutes: IntentMinutes;
  createdAt: number;
  /** Others who would join (PLAN.md 16.1). */
  joiners?: IntentJoiner[];
}

export interface IntentJoiner {
  userId: Id;
  userName: string;
  at: number;
}

/** One location, with everything that changes during the day. Kept as one document. */
export interface LocationDoc {
  id: Id;
  name: string;
  /** Its name in the address (/l/teszt-klub), and the ones before it was renamed (shared/slug.ts). */
  slug?: string;
  oldSlugs?: string[];
  address: string;
  createdAt: number;
  settings: Settings;
  /** Listed for everyone. Otherwise only admins and the location's bar users see it (and its tables). */
  public: boolean;
  /** Image ids of the place; the first is its cover. */
  photos?: Id[];
  /** The photos (the location's and its tables') are shown to visitors who are not logged in, too. Only for public locations. */
  photosPublic?: boolean;
  /** Soft-deleted: gone for everyone but the admins (its QR codes, bar, events and photos too); an admin can restore it. */
  deletedAt?: number;
  deletedBy?: Id;
  /** A user's own location (PLAN.md 13.): who made it. Missing on those an admin made. */
  createdBy?: Id;
  /** Its official approval (PLAN.md 13.). Missing: official (made by an admin, or before this existed). */
  official?: OfficialInfo;
  /**
   * Tables held by published events (kept here, next to the bookings, so the booking rules see
   * them in the same transaction). Written by the server whenever an event changes.
   */
  eventHolds?: EventHold[];
  /** The opening hours, if given; `since`: the bar follows them from then (never what was before they were set). */
  hours?: OpeningHours & { since: number };
  barOpen: boolean;
  barChangedAt: number;
  tables: Table[];
  /** Running bookings, and finished ones for a while (or while their ball is out). */
  bookings: Booking[];
  queue: QueueEntry[];
  intents: Intent[];
  /** Barred here by the local admin (or an admin): no booking, queue, plan or event here. */
  bans?: LocationBan[];
  /** Logged-in users who opened a table's QR code or an event here: user id → last seen. */
  visitors?: Record<Id, number>;
}

/**
 * none: a user's own location, not yet asked for. pending: waiting for an admin. rejected: turned
 * down (the reason is kept). approved: official, may be public.
 */
export type OfficialState = 'none' | 'pending' | 'approved' | 'rejected';

export interface OfficialInfo {
  state: OfficialState;
  /** The request's message (what the place is, who runs it). */
  note?: string;
  requestedAt?: number;
  requestedBy?: Id;
  decidedAt?: number;
  decidedBy?: Id;
  /** Why it was turned down, or taken back. */
  reason?: string;
  /** An official own location's name or address changed since an admin last looked (13.2/7.). */
  changedAt?: number;
}

export interface LocationBan {
  userId: Id;
  note: string;
  by: Id;
  at: number;
}

/**
 * How the app looks: the system's light or dark, either of them, or the colours of a table
 * maker (only colours: no names or marks of theirs on the page beyond the choice itself).
 */
export const THEMES = ['system', 'light', 'dark', 'garlando', 'leonhart', 'tornado', 'bonzini'] as const;
export type Theme = (typeof THEMES)[number];

/** Where a user first came from (shared/source): ids only, never the link itself. */
export interface SignupSource {
  kind: 'table' | 'event' | 'code' | 'direct';
  locationId?: Id;
  tableId?: Id;
  eventId?: Id;
  /** The event's link had an invite key (not kept). */
  invite?: true;
  at: number;
}

export interface User {
  id: Id;
  email: string;
  name: string;
  passwordHash: string;
  verified: boolean;
  createdAt: number;
  /** The rules version the user accepted, 0 if none. */
  rulesVersion: number;
  rulesAcceptedAt?: number;
  /** The terms of use and privacy notice they accepted (shared/legal TERMS_VERSION), and when. */
  termsVersion?: number;
  termsAcceptedAt?: number;
  status: 'active' | 'banned';
  /** Missing means 'user'. */
  role?: Role;
  /** For the bar role: the locations whose bar this user works. */
  barOf?: Id[];
  /**
   * The locations this user is the local admin of (whatever the role): their events, bar users,
   * details, tables and pictures, and their bar. Only an admin gives it.
   */
  managerOf?: Id[];
  banNote?: string;
  /** Where they first came from, when they signed up (PLAN.md 17); missing: before it was kept. */
  source?: SignupSource;
  /** Bumped to log the user out everywhere (password change, ban). */
  sessionVersion: number;
  lang?: string;
  /** The look they chose (every device they log in on follows it). */
  theme?: Theme;
  /** The profile picture (an image id); shown to logged-in users only. */
  avatarId?: Id;
  /** The Google account ("sub") the user logs in with, once they used it. */
  googleSub?: string;
}

// ------------------------------------------------------------------ events (gatherings)
// "Event" here is a tournament, club night… at a location. Not to be mixed up with the log
// (LogEvent / EventKind), which is older and keeps its name.

export const EVENT_TYPES = ['tournament', 'club_night', 'league', 'private', 'other'] as const;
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
  /** The tournaments of a booking (shared/cup.ts): in no list, run by the booker, on this table. */
  booking?: { id: Id; tableId: Id };
  type: EventType;
  name: string;
  description: string;
  prizes: string;
  fee: string;
  startsAt: number;
  endsAt: number;
  /** Signing up (and leaving) closes at this time. */
  registrationEndsAt: number;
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
  participants: Participant[];
  /** The secret of the invitation link and QR code: whoever opens it may sign up. */
  inviteToken?: string;
  /** When the reminder emails went out (one day before). */
  remindedAt?: number;
  /** The competitions played at the event (the engine from Sevent: shared/engine). */
  tournaments?: Tournament[];
  /** Who entered which result (players for their own match, or staff), for confirmation and disputes. */
  matchReports?: MatchReport[];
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

/** Players check in ("I am here") from this many minutes before the start until the end. */
export const CHECKIN_MIN = 60;
/** Photos a location, and a table, may have. */
export const MAX_LOCATION_PHOTOS = 8;
export const MAX_TABLE_PHOTOS = 4;
/** At most this many tables can be made together with a new location. */
export const MAX_NEW_TABLES = 30;
/** A location that is not official has at most this many tables (PLAN.md 13.2/4.). */
export const OWN_MAX_TABLES = 10;
/** The request's message and an admin's reason: at most this long. */
export const MAX_OFFICIAL_TEXT = 500;
/** The largest image the server takes (the app makes them smaller before sending). */
export const MAX_IMAGE_BYTES = 1024 * 1024;

/** Feedback: what it is about, and how much a user may send. */
export const FEEDBACK_KINDS = ['bug', 'idea', 'other'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
export const MAX_FEEDBACK_TEXT = 2000;
export const MAX_FEEDBACK_IMAGES = 3;
/** Feedback a user may send a day (against floods; real feedback is a few). */
export const FEEDBACK_PER_DAY = 10;

/** A user's feedback (a bug, an idea): only the admins see it. */
export interface Feedback {
  id: Id;
  userId: Id;
  kind: FeedbackKind;
  text: string;
  /** Pictures (screenshots) with it: StoredImage ids of kind 'feedback'. */
  imageIds: Id[];
  /** The page it was sent from, and the device (browser, screen): to reproduce a bug. */
  page?: string;
  device?: string;
  createdAt: number;
  /** An admin dealt with it. */
  doneAt?: number;
}

/** Events per page of the archive (GET /api/events?past=1). */
export const ARCHIVE_PAGE = 20;

/** An event's hold on tables, as the location document keeps it. */
export interface EventHold {
  eventId: Id;
  name: string;
  tableIds: Id[];
  from: number;
  until: number;
}

export type EventKind =
  | 'register'
  | 'rules_accept'
  | 'terms_accept'
  | 'account_delete'
  | 'loc_ban'
  | 'loc_unban'
  | 'book'
  | 'request'
  | 'approve'
  | 'reject'
  | 'request_cancel'
  | 'extend'
  | 'end'
  | 'ball_out'
  | 'ball_back'
  | 'ball_lost'
  | 'queue_join'
  | 'queue_leave'
  | 'intent'
  | 'report'
  | 'lock'
  | 'unlock'
  | 'bar_open'
  | 'bar_close'
  | 'ban'
  | 'unban'
  | 'role'
  | 'event_change'
  | 'event_join'
  | 'event_interest'
  | 'event_uninterest'
  | 'event_announce'
  | 'event_leave'
  | 'event_invite'
  | 'event_remind'
  | 'match_result'
  | 'photo'
  | 'google_link'
  | 'location_delete'
  | 'location_restore'
  | 'location_create'
  | 'location_request'
  | 'location_approve'
  | 'location_reject'
  | 'location_revoke'
  | 'table_type'
  | 'intent_join'
  | 'intent_leave'
  | 'game_join'
  | 'game_result'
  | 'game_confirm'
  | 'manager';

/** The log: who did what, when, at which table. Kept for the vandalism log. */
export interface LogEvent {
  at: number;
  kind: EventKind;
  locationId?: Id;
  tableId?: Id;
  userId?: Id;
  /** Who did it: a user id ('bar' in older events: the shared bar device), or 'system'. */
  by?: string;
  bookingId?: Id;
  data?: Record<string, unknown>;
}
