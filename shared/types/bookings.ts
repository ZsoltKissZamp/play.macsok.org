// Bookings, the queue, and who plans to come.
import type { Id } from './common';
import type { GameSession } from './games';

export const BOOKING_MINUTES = [30, 60] as const;
export type BookingMinutes = (typeof BOOKING_MINUTES)[number];
export const INTENT_MINUTES = [30, 60, 90, 120] as const;
export type IntentMinutes = (typeof INTENT_MINUTES)[number];
export const REJECT_REASONS = ['not_here', 'ball_debt', 'table_bad', 'other'] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];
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
  /** The photo of it. */
  conditionImageId?: Id;
  ball: BallState;
  ballOutAt?: number;
  ballBackAt?: number;
  /** The end its player was told about on their phone (shared/logic/notices.ts). */
  toldEnd?: number;
  /** A game for the stats (PLAN.md 16.): its format and who is in it. */
  game?: GameSession;
  /** The event that holds the tournaments played at this booking. */
  cupId?: Id;
  /** Those who said they would join the player's plan ("Jövök"), kept from it at booking. */
  joiners?: IntentJoiner[];
}

export interface QueueEntry {
  id: Id;
  tableId: Id;
  userId: Id;
  userName: string;
  joinedAt: number;
  refreshedAt: number;
  /** When they were told on their phone that it is their turn. */
  toldAt?: number;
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
