// The user's own state (/api/me), and the account's emails.
import type { Context } from 'hono';
import type { MeRes, MeUser, RankingRes, UserStatsRes } from '../../../shared/api';
import { EVENT_MAX_MS } from '../../../shared/events/eventForm';
import * as E from '../../../shared/events';
import * as L from '../../../shared/logic';
import * as O from '../../../shared/location/official';
import type { Id, LocationDoc, User } from '../../../shared/types';
import { mailText } from '../../mail';
import { MIN } from '../config';
import type { base } from './base';
import type { events } from './events';

export function account(ctx: ReturnType<typeof base> & ReturnType<typeof events>) {
  const { cfg, storage, mailQuietly, signer, now, roleOf, isAdmin, barLocations, managedLocations, canSeeEvent, timeZone } = ctx;

  /** PLAN.md 13.: a verified user who is not banned (nor an admin: they have the admin form) makes one own location. */
  const mayCreateOwn = (u: User, all: LocationDoc[]) => u.verified && u.status !== 'banned' && !isAdmin(u) && O.canCreateOwn(all, u.id);

  /** What the user takes part in: now (bookings, running tournaments), and published events not over yet, soonest first. */
  async function takesPartIn(u: User, docs: LocationDoc[], t: number): Promise<Pick<MeRes, 'myNow' | 'myEvents'>> {
    const live = new Map(docs.map((d) => [d.id, d]));
    const res: Pick<MeRes, 'myNow' | 'myEvents'> = { myNow: L.sessionsOf(docs, u.id, t), myEvents: [] };
    for (const ev of await storage.listPlayEvents({ startsFrom: t - EVENT_MAX_MS - E.OVERRUN_MS })) {
      const doc = live.get(ev.locationId);
      if (!doc || !canSeeEvent(u, ev, doc)) continue;
      res.myNow.push(...E.tournamentsNow(ev, doc, u.id, t));
      // Waiting in line counts too.
      if (!ev.booking && ev.status === 'published' && ev.endsAt > t && E.isSignedUp(ev, u.id)) res.myEvents.push(ev.id);
    }
    return res;
  }

  /** What waits for the admins, as their page counts it. */
  async function adminTodo(docs: LocationDoc[]): Promise<number> {
    const [feedback, types] = await Promise.all([storage.listFeedback({ limit: 300 }), storage.listTableTypes()]);
    return docs.filter((d) => O.officialState(d) === 'pending').length + feedback.filter((f) => !f.doneAt).length + types.filter((x) => x.status === 'pending').length;
  }

  async function me(_c: Context, user: User | null): Promise<MeRes> {
    const [all, sports] = await Promise.all([storage.listLocations(), storage.listSports()]);
    const docs = all.filter((d) => !d.deletedAt);
    const t = now();
    const mu: MeUser | null = user && {
      id: user.id,
      name: user.name,
      email: user.email,
      verified: user.verified,
      rulesVersion: user.rulesVersion,
      termsVersion: user.termsVersion ?? 0,
      hasPassword: !!user.passwordHash,
      banned: user.status === 'banned',
      role: roleOf(user),
      lang: user.lang,
      ...(user.theme ? { theme: user.theme } : {}),
      ...(user.avatarId ? { avatarId: user.avatarId } : {}),
      ranking: !!user.rankingAt,
      rankingShown: !user.rankingHidden,
      mailOn: !user.mailOff,
    };
    return {
      user: mu,
      activity: user ? L.activityOf(docs, user.id, t) : null,
      barOf: barLocations(user, docs),
      manageOf: managedLocations(user, docs),
      ...(user ? await takesPartIn(user, docs, t) : { myNow: [], myEvents: [] }),
      ...(user && O.ownLocationOf(all, user.id) ? { ownLocationId: O.ownLocationOf(all, user.id)!.id } : {}),
      canCreateLocation: !!user && mayCreateOwn(user, all),
      ...(user && isAdmin(user) ? { adminTodo: await adminTodo(docs) } : {}),
      sports: sports.map(({ id, name, icon, deletedAt }) => ({ id, name, icon, ...(deletedAt ? { deletedAt } : {}) })),
      google: !!cfg.google,
      timeZone,
      serverNow: t,
    };
  }

  async function sendMail(user: User, kind: 'verify' | 'reset') {
    const token =
      kind === 'verify'
        ? signer.emailToken('verify', user.id, 7 * 24 * 60 * MIN, '', now())
        : signer.emailToken('reset', user.id, 60 * MIN, user.passwordHash, now());
    const link = `${cfg.publicUrl}/?${kind}=${encodeURIComponent(token)}`;
    await mailQuietly({ to: user.email, ...mailText(user.lang, kind, user.name, link) });
  }

  /** Recent answers (a minute): the page asks again when the period changes or it is reopened. */
  const statsCache = new Map<string, { at: number; res: UserStatsRes }>();

  /** The locations' rankings ("<location>:<period>"), for a minute; a player who comes or goes empties it. */
  const rankingCache = new Map<string, { at: number; rows: Array<Omit<RankingRes['rows'][number], 'me'> & { userId: Id }> }>();

  return { me, sendMail, statsCache, rankingCache };
}
