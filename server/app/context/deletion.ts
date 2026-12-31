// Deleting an account (GDPR art. 17): the name goes from every place that keeps a copy of it. These are
// many separate changes, so the account is marked first, and what was cut off is finished later.
import { anonymizeEvent, anonymizeLocation, DELETED_NAME } from '../../../shared/account/privacy';
import * as G from '../../../shared/games/games';
import type { User } from '../../../shared/types';
import type { account } from './account';
import type { base } from './base';
import type { locations } from './locations';

export function deletion(ctx: ReturnType<typeof base> & ReturnType<typeof locations> & ReturnType<typeof account>) {
  const { storage, failed, now, log, update, dropFeedback, statsCache, rankingCache } = ctx;

  /** Every step can be done again; the account itself goes last, as its name is needed to find the copies. */
  async function removeUser(u: User) {
    // A deleted location may be restored: the name goes from there too.
    for (const d of await storage.listLocations()) if (anonymizeLocation(structuredClone(d), u.id, now())) await update(d.id, (x) => void anonymizeLocation(x, u.id, now()));
    for (const ev of await storage.listPlayEvents())
      if (anonymizeEvent(structuredClone(ev), u.id, u.name)) await storage.updatePlayEvent(ev.id, (x) => void anonymizeEvent(x, u.id, u.name));
    for (const g of await storage.listGames({ userId: u.id })) await storage.updateGame(g.id, (x) => G.anonymizeGame(x, u.id, DELETED_NAME));
    if (u.avatarId) await storage.deleteImage(u.avatarId);
    for (const f of await storage.listFeedback({ userId: u.id, limit: 100_000 })) await dropFeedback(f);
    await log({ kind: 'account_delete', userId: u.id, by: u.id });
    await storage.deleteUser(u.id);
    statsCache.forEach((_, k) => k.startsWith(`${u.id}:`) && statsCache.delete(k));
    rankingCache.clear();
  }

  async function removeQuietly(u: User) {
    try {
      await removeUser(u);
    } catch (e) {
      failed('account deletion, goes on in the next hourly round', e);
    }
  }

  /**
   * Once this answers, the account is closed (no session, no login) and will be gone: at once, or if
   * something fails, by the hourly round. Whether it may be deleted is asked before.
   */
  async function deleteAccount(u: User) {
    const marked = await storage.updateUser(u.id, (x) => ({ ...x, deletingAt: now(), sessionVersion: x.sessionVersion + 1 }));
    if (marked) await removeQuietly(marked);
  }

  /** For the hourly round: those cut off. */
  async function finishDeletions() {
    for (const u of await storage.usersBeingDeleted()) await removeQuietly(u);
  }

  return { deleteAccount, finishDeletions };
}
