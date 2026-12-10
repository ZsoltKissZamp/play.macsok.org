// Errors the server returns: a translation key (src/i18n has a text for each).

export const ERR_KEYS = [
  'err_server',
  'err_bad_request',
  'err_not_found',
  'err_login_required',
  'err_forbidden',
  'err_bad_login',
  'err_email_taken',
  'err_weak_password',
  'err_bad_email',
  'err_bad_name',
  'err_not_verified',
  'err_rules',
  'err_banned',
  'err_banned_here',
  'err_ban_note',
  'err_bar_closed',
  'err_table_locked',
  'err_table_busy',
  'err_table_offered',
  'err_has_booking',
  'err_in_queue',
  'err_ball_overdue',
  'err_not_yours',
  'err_extend_window',
  'err_extend_queue',
  'err_extend_max',
  'err_queue_free',
  'err_bad_token',
  'err_rate_limit',
  'err_intent_time',
  'err_ball_state',
  'err_request_expired',
  'err_bad_confirm',
  'err_table_pending',
  'err_wrong_location',
  'err_role_locked',
  'err_bar_user',
  'err_manager_user',
  'err_event_soon',
  'err_event_closed',
  'err_event_invalid',
  'err_event_joined',
  'err_partner',
  'err_no_tournament',
  'err_not_your_match',
  'err_result_confirmed',
  'err_disputed',
  'err_bad_image',
  'err_google',
  'err_location_events',
  'err_too_many_photos',
  'err_terms',
  'err_delete_active',
  'err_delete_confirm',
  'err_feedback_text',
  'err_too_many_feedback',
  'err_own_location_limit',
  'err_not_official',
  'err_too_many_tables',
  'err_official_incomplete',
  'err_official_wait',
  'err_official_state',
  'err_reason_required',
  // The tournament engine (shared/engine):
  'err_all_paired',
  'err_bad_score',
  'err_even_pairs',
  'err_formation',
  'err_locked',
  'err_min_pairs',
  'err_min_players',
  'err_need_sets',
  'err_next_round',
  'err_no_draw',
  'err_no_match',
  'err_no_result',
  'err_no_table',
  'err_whist_size',
] as const;

export type ErrKey = (typeof ERR_KEYS)[number];

export class Fail extends Error {
  constructor(
    public readonly key: ErrKey,
    public readonly status = 400,
    /** Filled into the text, e.g. {n}. */
    public readonly params?: Record<string, string | number>,
  ) {
    super(key);
  }
}

export const fail = (key: ErrKey, status = 400): never => {
  throw new Fail(key, status);
};
