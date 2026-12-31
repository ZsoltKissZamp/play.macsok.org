// Users, their roles and looks.
import type { Id } from './common';

/**
 * user: plays. bar: also works the bar of the locations in barOf. admin: everything, and gives
 * roles (the server's ADMIN_EMAILS are admins whatever their stored role says).
 */
export const ROLES = ['user', 'bar', 'admin'] as const;

export type Role = (typeof ROLES)[number];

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

/** Browsers of one user that get notifications, at most. */
export const MAX_PUSH_DEVICES = 5;

/** A browser's web push subscription. */
export interface PushDevice {
  /** The address at the browser's push service. */
  endpoint: string;
  /** The browser's keys, for encrypting to it. */
  p256dh: string;
  auth: string;
  /** The user's sessionVersion then: logged out everywhere, it gets nothing more. */
  session: number;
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
  /** Their own location is being made since then (server time); gone when it is ready or has failed. */
  makingLocationAt?: number;
  /** They deleted their account then: nobody can log in to it, and what is left of it goes with the hourly round. */
  deletingAt?: number;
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
  /** When they asked to be on the rankings of the locations (shared/location/ranking.ts); missing: not on them. */
  rankingAt?: number;
  /** They do not want to see the rankings (the home page's tab, the locations' list); on them or not. */
  rankingHidden?: true;
  /** They want no notification emails (an invitation to an event still comes; the account's own mails too). */
  mailOff?: true;
  /** The devices where they asked for notifications. */
  pushDevices?: PushDevice[];
  /** The Google account ("sub") the user logs in with, once they used it. */
  googleSub?: string;
}
