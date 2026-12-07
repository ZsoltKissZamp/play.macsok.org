// Data shared by the server and the app. Times are epoch milliseconds (UTC).

export type Id = string;

/** Bump when the rules change: every user has to accept the new version. */
export const RULES_VERSION = 1;

export const BOOKING_MINUTES = [30, 60] as const;
export type BookingMinutes = (typeof BOOKING_MINUTES)[number];

export const INTENT_MINUTES = [30, 60, 90, 120] as const;
export type IntentMinutes = (typeof INTENT_MINUTES)[number];

export const LOCK_REASONS = ['repair', 'damage', 'dirty', 'event', 'other'] as const;
export type LockReason = (typeof LOCK_REASONS)[number];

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
  /** The bar view flags a booking whose ball was not picked up in this long. */
  pickupMin: number;
}

export const DEFAULT_SETTINGS: Settings = {
  extendWindowMin: 10,
  maxTotalMin: 120,
  offerMin: 3,
  queueTtlMin: 60,
  ballGraceMin: 15,
  pickupMin: 10,
};

export interface TableLock {
  reason: LockReason;
  note?: string;
  at: number;
  /** 'bar' or the admin's user id. */
  by: string;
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

export interface Booking {
  id: Id;
  tableId: Id;
  userId: Id;
  userName: string;
  startsAt: number;
  endsAt: number;
  endedAt?: number;
  endedBy?: EndedBy;
  /** The player said the table was fine when they took it. */
  conditionOk: boolean;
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
  /** User ids of the location's admins. */
  admins: Id[];
  /** sha256 of the shared bar key, and its version (a new key logs old bar devices out). */
  barKeyHash?: string;
  barKeyVersion: number;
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
  banNote?: string;
  /** Bumped to log the user out everywhere (password change, ban). */
  sessionVersion: number;
  lang?: string;
}

export type EventKind =
  | 'register'
  | 'rules_accept'
  | 'book'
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
  | 'unban';

/** The log: who did what, when, at which table. Kept for the vandalism log. */
export interface LogEvent {
  at: number;
  kind: EventKind;
  locationId?: Id;
  tableId?: Id;
  userId?: Id;
  /** Who did it: a user id, 'bar', or 'system'. */
  by?: string;
  bookingId?: Id;
  data?: Record<string, unknown>;
}
