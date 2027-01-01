// Locations as visitors see them, and who plans to come.
import type { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import type { RankingRes } from '../../../../shared/api';
import { fail } from '../../../../shared/errors';
import { EVENT_MAX_MS } from '../../../../shared/events/eventForm';
import * as G from '../../../../shared/games/games';
import * as L from '../../../../shared/logic';
import { featureOn } from '../../../../shared/location/features';
import { monthStart } from '../../../../shared/location/hours';
import { addedUp, RANKING_ROWS, type RankingEntry, rankingOf } from '../../../../shared/location/ranking';
import { findLocation } from '../../../../shared/location/slug';
import { INTENT_MINUTES, type IntentMinutes, type LocationDoc, RANKING_LISTS, RANKING_PERIODS, type RankingList, type RankingPeriod, type User } from '../../../../shared/types';
import { body, MIN } from '../../config';
import type { Ctx } from '../../context';

export function locationsRoutes(app: Hono, ctx: Ctx) {
  const { storage, now, actionLimit, limit, currentUser, needUser, canSee, liveLocations, loadDoc, update, zoneAt, rankingCache } = ctx;

  // Who is coming is for registered players only: visitors see neither the names nor the count.
  app.get('/api/locations', async (c) => {
    const t = now();
    const u = await currentUser(c);
    const docs = await liveLocations();
    return c.json(
      docs
        .filter((d) => canSee(u, d))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((d) => L.locationSummary(d, t, !!u))
        .map((s) => (u ? s : { ...s, intents: 0 })),
    );
  });

  /** The location behind what is in an address: its name (or a former one), or its id. */
  app.get('/api/where/:key', async (c) => {
    const u = await currentUser(c);
    const doc = findLocation(await storage.listLocations(), c.req.param('key'));
    if (!doc || !canSee(u, doc)) return fail('err_not_found', 404);
    return c.json({ id: doc.id, slug: doc.slug ?? doc.id });
  });

  app.get('/api/locations/:id', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    const u = await currentUser(c);
    if (!canSee(u, doc)) fail('err_not_found', 404);
    const view = L.locationView(doc, now(), u?.id ?? null);
    if (!u) view.intents = [];
    return c.json({ location: view, serverNow: now() });
  });

  const periodOf = (x: string | undefined) => (RANKING_PERIODS.includes(x as RankingPeriod) ? (x as RankingPeriod) : fail('err_bad_request'));
  /** Not said by an app opened before there were more: the tournaments'. */
  const listOf = (x = 'tournament') => (RANKING_LISTS.includes(x as RankingList) ? (x as RankingList) : fail('err_bad_request'));
  type Ranked = RankingEntry & { name: string; avatarId?: string };

  /** Everybody on a location's ranking, kept for a minute. */
  async function rankingAt(doc: LocationDoc, list: RankingList, period: RankingPeriod): Promise<Ranked[]> {
    const t = now();
    const key = `${doc.id}:${list}:${period}`;
    const hit = rankingCache.get(key);
    if (hit && t - hit.at < MIN) return hit.rows;
    const from = period === 'month' ? monthStart(t, zoneAt(doc)) : undefined;
    const [events, games] = await Promise.all([
      storage.listPlayEvents({ locationId: doc.id, ...(from === undefined ? {} : { startsFrom: from - EVENT_MAX_MS }) }),
      storage.listGames({ locationId: doc.id, from }),
    ]);
    const played = new Set([...games.flatMap((g) => g.userIds), ...events.flatMap((ev) => ev.tournaments ?? []).flatMap((x) => x.participants.flatMap((p) => p.playerIds))]);
    const users = await storage.getUsers([...played]);
    const listed = new Map(users.filter((x) => x.rankingAt && x.status !== 'banned' && !L.bannedHere(doc, x.id)).map((x) => [x.id, x]));
    const rows = rankingOf(list, [...listed.keys()], events.filter((ev) => !ev.deletedAt), games, from).map((r) => {
      const { name, avatarId } = listed.get(r.userId)!;
      return { ...r, name, ...(avatarId ? { avatarId } : {}) };
    });
    rankingCache.set(key, { at: t, rows });
    return rows;
  }
  const rankingRes = (u: User, rows: Ranked[]): RankingRes => ({
    rows: rows.slice(0, RANKING_ROWS).map(({ userId, ...r }) => ({ ...r, me: userId === u.id })),
    listed: !!u.rankingAt,
    serverNow: now(),
  });

  /** Who wins the most here; ?list=tournament|club_night|practice|other&period=month|all. For logged-in users, where the local admin switched it on. */
  app.get('/api/locations/:id/ranking', async (c) => {
    const u = await needUser(c);
    const doc = await loadDoc(c.req.param('id'));
    if (!canSee(u, doc) || !featureOn(doc, 'ranking')) fail('err_not_found', 404);
    return c.json(rankingRes(u, await rankingAt(doc, listOf(c.req.query('list')), periodOf(c.req.query('period')))));
  });

  /** The same for the home page: the public locations that have a ranking, added up. */
  app.get('/api/ranking', async (c) => {
    const u = await needUser(c);
    const period = periodOf(c.req.query('period'));
    const list = listOf(c.req.query('list'));
    const docs = (await liveLocations()).filter((d) => d.public && featureOn(d, 'ranking'));
    const lists = await Promise.all(docs.map((d) => rankingAt(d, list, period)));
    const who = new Map(lists.flat().map(({ userId, name, avatarId }) => [userId, { name, ...(avatarId ? { avatarId } : {}) }]));
    return c.json(rankingRes(u, addedUp(lists).map((r) => ({ ...r, ...who.get(r.userId)! }))));
  });

  app.post('/api/locations/:id/intents', async (c) => {
    const u = await needUser(c);
    limit(actionLimit(u.id));
    const b = await body<{ at?: number; minutes?: number }>(c);
    if (!INTENT_MINUTES.includes(b.minutes as IntentMinutes)) fail('err_bad_request');
    const id = c.req.param('id');
    if (!canSee(u, await loadDoc(id))) fail('err_not_found', 404);
    const t = now();
    const { doc } = await update(id, (d, logWith) => {
      const { at, minutes } = L.addIntent(d, u, Number(b.at), b.minutes as IntentMinutes, t, randomUUID());
      logWith({ kind: 'intent', userId: u.id, by: u.id, data: { at, minutes } });
    });
    // One plan at a time: drop the user's plans elsewhere.
    for (const other of await liveLocations())
      if (other.id !== id && other.intents.some((i) => i.userId === u.id))
        await update(other.id, (d) => void (d.intents = d.intents.filter((i) => i.userId !== u.id)));
    return c.json({ location: L.locationView(doc, now(), u.id), serverNow: now() });
  });

  // PLAN.md 16.1: others say they would join a plan; nothing is held by it.
  app.post('/api/locations/:id/intents/:intentId/join', async (c) => {
    const u = await needUser(c);
    limit(actionLimit(u.id));
    const id = c.req.param('id');
    if (!canSee(u, await loadDoc(id))) fail('err_not_found', 404);
    const { doc } = await update(id, (d, logWith) => {
      G.joinIntent(d, u, c.req.param('intentId'), now());
      logWith({ kind: 'intent_join', userId: u.id, by: u.id });
    });
    return c.json({ location: L.locationView(doc, now(), u.id), serverNow: now() });
  });

  app.delete('/api/locations/:id/intents/:intentId/join', async (c) => {
    const u = await needUser(c);
    if (!canSee(u, await loadDoc(c.req.param('id')))) fail('err_not_found', 404);
    const { doc } = await update(c.req.param('id'), (d, logWith) => {
      if (G.leaveIntent(d, u.id, c.req.param('intentId'))) logWith({ kind: 'intent_leave', userId: u.id, by: u.id });
    });
    return c.json({ location: L.locationView(doc, now(), u.id), serverNow: now() });
  });

  app.delete('/api/locations/:id/intents/:intentId', async (c) => {
    const u = await needUser(c);
    if (!canSee(u, await loadDoc(c.req.param('id')))) fail('err_not_found', 404);
    const { doc } = await update(c.req.param('id'), (d) => L.removeIntent(d, u.id, c.req.param('intentId')));
    return c.json({ location: L.locationView(doc, now(), u.id), serverNow: now() });
  });
}
