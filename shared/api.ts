// What the API returns. The server builds these views from the documents (shared/logic.ts).
import type { BallState, Id, IntentMinutes, LockReason, LogEvent, Settings } from './types';

export type TableState = 'free' | 'busy' | 'offered' | 'locked' | 'closed';

export interface MyBooking {
  bookingId: Id;
  startsAt: number;
  endsAt: number;
  ball: BallState;
  /** From when it can be extended. */
  extendFrom: number;
  /** The latest end time extensions can reach. */
  maxEndsAt: number;
}

export interface TableView {
  id: Id;
  name: string;
  state: TableState;
  lockReason?: LockReason;
  lockNote?: string;
  /** When the running booking ends. */
  endsAt?: number;
  /** Players waiting in the queue (offered one included). */
  queue: number;
  /** While offered: until when. */
  offerUntil?: number;
  mine?: MyBooking;
  /** The viewer's place in this table's queue (1 = next), and whether it is offered to them. */
  myQueue?: { position: number; offered: boolean };
  // Staff (bar, admin) only:
  qrToken?: string;
  player?: string;
  bookingId?: Id;
  startsAt?: number;
  ball?: BallState;
  /** The ball was not picked up within the pickup time. */
  pickupLate?: boolean;
  waiting?: string[];
  active?: boolean;
}

export interface IntentView {
  id: Id;
  userName: string;
  at: number;
  minutes: IntentMinutes;
  mine: boolean;
}

export interface LocationView {
  id: Id;
  name: string;
  address: string;
  barOpen: boolean;
  settings: Settings;
  tables: TableView[];
  intents: IntentView[];
}

export interface LocationSummary {
  id: Id;
  name: string;
  address: string;
  barOpen: boolean;
  tables: number;
  free: number;
  intents: number;
}

export interface Activity {
  booking?: { locationId: Id; locationName: string; tableName: string; qrToken: string; endsAt: number; ball: BallState };
  queue?: { locationId: Id; locationName: string; tableName: string; qrToken: string; position: number; offered: boolean };
  intent?: { locationId: Id; locationName: string; id: Id; at: number; minutes: IntentMinutes };
  /** Balls the user has not brought back, past the grace time: no new booking until settled. */
  overdueBalls: number;
}

export interface MeUser {
  id: Id;
  name: string;
  email: string;
  verified: boolean;
  rulesVersion: number;
  banned: boolean;
  superadmin: boolean;
  /** Locations the user administers. */
  adminOf: Id[];
  lang?: string;
}

export interface MeRes {
  user: MeUser | null;
  activity: Activity | null;
  /** Locations whose bar this device is logged in to. */
  barOf: Id[];
  serverNow: number;
}

export interface TableRes {
  location: { id: Id; name: string; barOpen: boolean; settings: Settings };
  table: TableView;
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

export interface AdminLocationRes {
  location: LocationView;
  admins: Array<{ id: Id; name: string; email: string }>;
  hasBarKey: boolean;
  serverNow: number;
}

export interface EventView extends LogEvent {
  userName?: string;
  byName?: string;
  tableName?: string;
}

export interface AdminUserView {
  id: Id;
  name: string;
  email: string;
  verified: boolean;
  createdAt: number;
  banned: boolean;
  banNote?: string;
}
