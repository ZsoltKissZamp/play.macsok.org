// Taking a user's right at one location. They take the user as it is now and give the changed one:
// the server calls them on the locked user, so that two rights taken at once are both gone.
import type { Id, User } from '../types';

/** No longer works this location's bar; with no bar left a plain user again. The same user if they did not. */
export function withoutBar(u: User, locationId: Id): User {
  if (u.role !== 'bar' || !u.barOf?.includes(locationId)) return u;
  const barOf = u.barOf.filter((id) => id !== locationId);
  return barOf.length ? { ...u, barOf } : { ...u, role: 'user', barOf: undefined };
}

/** No longer a local admin of this location. The same user if they were not. */
export function withoutManager(u: User, locationId: Id): User {
  if (!u.managerOf?.includes(locationId)) return u;
  const managerOf = u.managerOf.filter((id) => id !== locationId);
  return { ...u, managerOf: managerOf.length ? managerOf : undefined };
}
