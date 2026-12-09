// Data shared by the server and the app. Times are epoch milliseconds (UTC).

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
  active: boolean;
  lock?: TableLock;
  /** When the lock was last lifted: the queue's offers count from then. */
  unlockedAt?: number;
}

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
}

/** One location, with everything that changes during the day. Kept as one document. */
export interface LocationDoc {
  id: Id;
  name: string;
  address: string;
  createdAt: number;
  settings: Settings;
  /** Listed for everyone. Otherwise only admins and the location's bar users see it (and its tables). */
  public: boolean;
  barOpen: boolean;
  barChangedAt: number;
  tables: Table[];
  /** Running bookings, and finished ones for a while (or while their ball is out). */
  bookings: Booking[];
  queue: QueueEntry[];
  intents: Intent[];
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
  status: 'active' | 'banned';
  /** Missing means 'user'. */
  role?: Role;
  /** For the bar role: the locations whose bar this user works. */
  barOf?: Id[];
  banNote?: string;
  /** Bumped to log the user out everywhere (password change, ban). */
  sessionVersion: number;
  lang?: string;
}

export type EventKind =
  | 'register'
  | 'rules_accept'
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
  | 'role';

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
