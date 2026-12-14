// What both storages use.
import type { Id, User } from '../../shared/types';

export const norm = (email: string) => email.trim().toLowerCase();

/** A bar user or a local admin of this location. */
export const worksAt = (u: User, locationId: Id) => !!u.barOf?.includes(locationId) || !!u.managerOf?.includes(locationId);

/** A search word taken literally by LIKE (whose escape character is the backslash): % and _ are no wildcards. */
export const likeEscape = (s: string) => s.replace(/[\\%_]/g, (ch) => `\\${ch}`);
