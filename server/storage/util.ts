// What both storages use.

export const norm = (email: string) => email.trim().toLowerCase();

/** A search word taken literally by LIKE (whose escape character is the backslash): % and _ are no wildcards. */
export const likeEscape = (s: string) => s.replace(/[\\%_]/g, (ch) => `\\${ch}`);
