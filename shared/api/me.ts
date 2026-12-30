// The user's own state.
import type { BallState, CustomSport, Id, IntentMinutes, Role, Sport, Theme } from '../types';

export interface Activity {
  /** The running booking, or the request waiting for the bar (pending). */
  booking?: { locationId: Id; locationName: string; tableName: string; qrToken: string; endsAt: number; ball: BallState; pending: boolean };
  queue?: { locationId: Id; locationName: string; tableName: string; qrToken: string; position: number; offered: boolean; /** Offered: until then. */ offerUntil?: number };
  intent?: { locationId: Id; locationName: string; id: Id; at: number; tz: string | null; minutes: IntentMinutes };
  /** A booking is over and its ball (or equipment) is still out, within the grace time. */
  ballDue?: { locationName: string; tableName: string; sport: Sport };
  /** Balls the user has not brought back, past the grace time: no new booking until settled. */
  overdueBalls: number;
}

/**
 * What the user is playing in right now, the header's first button: a booking (their own, asked
 * for or running), a game they joined at someone else's, or a running tournament.
 */
export type NowView = { locationName: string } & (
  | { kind: 'booking' | 'game'; qrToken: string; tableName: string; endsAt: number; tz: string | null; pending: boolean }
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
  /** On the locations' rankings (asked for). */
  ranking: boolean;
  /** Sees the rankings (unless they hid them). */
  rankingShown: boolean;
  /** Gets the notification emails (an invitation comes either way). */
  mailOn: boolean;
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
  /** For an admin: how much waits for them (locations and sports' types to approve, feedback). */
  adminTodo?: number;
  /** The sports the admins added, the deleted ones too: what was played in them keeps its name. */
  sports: Array<Pick<CustomSport, 'id' | 'name' | 'icon' | 'deletedAt'>>;
  /** "Continue with Google" is set up on this server. */
  google: boolean;
  /** The zone of the locations that have none of their own (no opening hours). */
  timeZone: string;
  serverNow: number;
}
