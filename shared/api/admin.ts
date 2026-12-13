// What admins and local admins get.
import type { FeedbackKind, Id, LogEvent, OfficialState, Role, Sport } from '../types';
import type { LocationSummary, LocationView } from './locations';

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

/** The first `users` of the `total` found. */
export interface AdminUsersRes {
  users: AdminUserView[];
  total: number;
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
