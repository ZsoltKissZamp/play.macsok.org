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
  'err_event_soon',
  'err_event_closed',
  'err_event_invalid',
  'err_event_joined',
  'err_partner',
] as const;

export type ErrKey = (typeof ERR_KEYS)[number];

export class Fail extends Error {
  constructor(
    public readonly key: ErrKey,
    public readonly status = 400,
  ) {
    super(key);
  }
}

export const fail = (key: ErrKey, status = 400): never => {
  throw new Fail(key, status);
};
