// The log: what happened, when, by whom.
import type { Id } from './common';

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
  | 'shorten'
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
  | 'event_delete'
  | 'event_restore'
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
  | 'sport'
  | 'intent_join'
  | 'intent_leave'
  | 'game_join'
  | 'game_result'
  | 'game_confirm'
  | 'manager'
  /** Something failed (shared/problems.ts), and the admins were mailed about those so far. */
  | 'problem'
  | 'problem_mail';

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
