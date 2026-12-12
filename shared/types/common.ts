// What every other type uses, and the limits of pictures and lists.

export type Id = string;

/** Bump when the rules change: every user has to accept the new version. */
export const RULES_VERSION = 1;

/** The largest image the server takes (the app makes them smaller before sending). */
export const MAX_IMAGE_BYTES = 1024 * 1024;

/** Events per page of the archive (GET /api/events?past=1). */
export const ARCHIVE_PAGE = 20;
