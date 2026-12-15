// Locations and tables as visitors and the bar see them.
import type { Features } from '../location/features';
import type { HoursChange, OpeningHours } from '../location/hours';
import type {
  BallState,
  BookingMinutes,
  EquipmentItem,
  GameFormat,
  Id,
  IntentMinutes,
  LockReason,
  RejectReason,
  Settings,
  Sport,
} from '../types';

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
  conditionImageId?: Id;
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
  /** What is switched on here. */
  features: Features;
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

export interface TableRes {
  /** closesAt: the bar closes by itself then (bookings end too). */
  location: { id: Id; name: string; barOpen: boolean; settings: Settings; closesAt?: number; faultPhoto: boolean };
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
  /** The photo sent with it. */
  imageId?: Id;
  kind: string;
}

export interface BarRes {
  location: LocationView;
  /** Bookings whose ball is out, oldest first. */
  ballsOut: Array<{ bookingId: Id; tableId: Id; tableName: string; sport: Sport; player: string; since: number; endedAt: number; overdue: boolean }>;
  reports: ReportView[];
  serverNow: number;
}

/**
 * The tables of every location whose bar the viewer works (all of them for the admins), by
 * location: the home page's "Tables". `canEdit`: may add and change tables there; `maxTables`:
 * how many it may have (not official yet).
 */
export type MyTablesRes = Array<{ location: { id: Id; slug: string; name: string; public: boolean }; tables: TableView[]; canEdit: boolean; maxTables?: number }>;

/** How much the tables are booked, since `from` (shared/location/usage.ts). */
export interface UsageRes {
  from: number;
  sessions: number;
  minutes: number;
  /** How many different players. */
  players: number;
  tables: Array<{ id: Id; name: string; sessions: number; minutes: number }>;
  /** By the day of the week (0 is Monday) and the hour: what part of the tables was booked, 0–1. */
  grid: number[][];
  serverNow: number;
}

/** Who wins the most here: only those who asked to be on it. */
export interface RankingRes {
  rows: Array<{ place: number; name: string; avatarId?: Id; won: number; played: number; me: boolean }>;
  /** The viewer is on the rankings. */
  listed: boolean;
  serverNow: number;
}

/** What the bar sees after scanning a player's QR code. */
export interface ConfirmView {
  bookingId: Id;
  tableId: Id;
  tableName: string;
  sport: Sport;
  player: string;
  minutes: BookingMinutes;
  requestedAt: number;
  expiresAt: number;
  conditionOk: boolean;
  conditionNote?: string;
  /** The photo of the fault. */
  conditionImageId?: Id;
  /** Balls the player still owes (past the grace time): approving is refused. */
  overdueBalls: number;
  banned: boolean;
  /** The player's profile picture: the bar sees who it is. */
  avatarId?: Id;
}
