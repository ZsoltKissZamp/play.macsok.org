// A location: one document with its tables, bookings and settings.
import type { Features } from '../location/features';
import type { HoursException, OpeningHours } from '../location/hours';
import type { Booking, Intent, QueueEntry } from './bookings';
import type { Id } from './common';
import type { Table } from './tables';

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

/** One location, with everything that changes during the day. Kept as one document. */
export interface LocationDoc {
  id: Id;
  name: string;
  /** Its name in the address (/l/teszt-klub), and the ones before it was renamed (shared/location/slug.ts). */
  slug?: string;
  oldSlugs?: string[];
  address: string;
  /** Its time zone (IANA name), the same as the opening hours'. Missing: theirs, or the server's. */
  tz?: string;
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
  /** Days unlike the others (holidays). Kept apart: saving the hours leaves them, switching the feature off too. */
  hoursExceptions?: HoursException[];
  /** What its local admin switched on or off (shared/location/features.ts); the rest is as it comes. */
  features?: Partial<Features>;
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

/** Photos a location, and a table, may have. */
export const MAX_LOCATION_PHOTOS = 8;

/** At most this many tables can be made together with a new location. */
export const MAX_NEW_TABLES = 30;

/** A location that is not official has at most this many tables (PLAN.md 13.2/4.). */
export const OWN_MAX_TABLES = 10;

/** The request's message and an admin's reason: at most this long. */
export const MAX_OFFICIAL_TEXT = 500;

/** An event's hold on tables, as the location document keeps it. */
export interface EventHold {
  eventId: Id;
  name: string;
  tableIds: Id[];
  from: number;
  until: number;
}
