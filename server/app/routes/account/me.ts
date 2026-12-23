// The user's own things: profile, summary, terms and rules, exporting and deleting the account.
import type { Hono } from 'hono';
import { deleteCookie } from 'hono/cookie';
import type { UserStatsRes } from '../../../../shared/api';
import { fail } from '../../../../shared/errors';
import { EVENT_MAX_MS } from '../../../../shared/events/eventForm';
import * as G from '../../../../shared/games/games';
import { TERMS_VERSION } from '../../../../shared/account/legal';
import { anonymizeEvent, anonymizeLocation, blocksDeletion, DELETED_NAME } from '../../../../shared/account/privacy';
import { computeUserStats, SESSION_KINDS } from '../../../../shared/account/stats';
import { RULES_VERSION, type Theme, THEMES } from '../../../../shared/types';
import { checkPassword } from '../../../auth';
import { isMailLang } from '../../../mail';
import { body, isStr, MIN, SESSION_COOKIE } from '../../config';
import type { Ctx } from '../../context';

export function meRoutes(app: Hono, ctx: Ctx) {
  const {
    cfg, storage, now, authLimit, mailLimit, actionLimit, ip, limit, roleOf, log, currentUser, needUser, canSee,
    update, me, statsCache, rankingCache, dropFeedback,
  } = ctx;

  app.get('/api/me', async (c) => c.json(await me(c, await currentUser(c))));

  app.patch('/api/me', async (c) => {
    const u = await needUser(c);
    const b = await body<{ name?: string; lang?: string; theme?: unknown; ranking?: unknown; rankingShown?: unknown; mailOn?: unknown }>(c);
    if (b.name !== undefined && !isStr(b.name, 2, 60)) fail('err_bad_name');
    if (b.theme !== undefined && !THEMES.includes(b.theme as Theme)) fail('err_bad_request');
    if (b.ranking !== undefined && typeof b.ranking !== 'boolean') fail('err_bad_request');
    if (b.rankingShown !== undefined && typeof b.rankingShown !== 'boolean') fail('err_bad_request');
    if (b.mailOn !== undefined && typeof b.mailOn !== 'boolean') fail('err_bad_request');
    // A banned user keeps the language, but not a new name (shown to the bar and to players).
    if (b.name !== undefined && b.name.trim() !== u.name && u.status === 'banned') fail('err_banned', 403);
    const next = await storage.updateUser(u.id, (x) => ({
      ...x,
      name: b.name !== undefined ? b.name.trim() : x.name,
      lang: isMailLang(b.lang) ? b.lang : x.lang,
      theme: b.theme !== undefined ? (b.theme as Theme) : x.theme,
      rankingAt: b.ranking === undefined ? x.rankingAt : b.ranking ? (x.rankingAt ?? now()) : undefined,
      rankingHidden: b.rankingShown === undefined ? x.rankingHidden : b.rankingShown ? undefined : true,
      mailOff: b.mailOn === undefined ? x.mailOff : b.mailOn ? undefined : true,
    }));
    if (b.ranking !== undefined || b.name !== undefined) rankingCache.clear();
    return c.json(await me(c, next));
  });

  /** The player's own summary; ?from=<ms> limits it to a period (by start). Nobody else's. */
  app.get('/api/me/stats', async (c) => {
    const u = await needUser(c);
    const raw = c.req.query('from');
    const from = raw === undefined || raw === '' ? null : Number(raw);
    if (from !== null && !(Number.isInteger(from) && from >= 0)) fail('err_bad_request');
    const t = now();
    const key = `${u.id}:${from ?? ''}`;
    const hit = statsCache.get(key);
    if (hit && t - hit.at < MIN) return c.json({ ...hit.res, serverNow: t });
    limit(actionLimit(u.id));
    const [log, events, docs, games] = await Promise.all([
      storage.events({ userId: u.id, kinds: [...SESSION_KINDS], from: from ?? undefined, limit: 20_000 }),
      // One starting earlier than the longest event before the period cannot be in it.
      storage.listPlayEvents(from === null ? {} : { startsFrom: from - EVENT_MAX_MS }),
      storage.listLocations(),
      storage.listGames({ userId: u.id, from: from ?? undefined }),
    ]);
    const byId = new Map(docs.map((d) => [d.id, d]));
    const stats = computeUserStats(
      u.id,
      log,
      events.filter((ev) => !ev.deletedAt),
      { location: (id) => byId.get(id)?.name, table: (l, tid) => byId.get(l)?.tables.find((x) => x.id === tid)?.name },
      t,
      from === null ? {} : { from },
      games,
    );
    // The link to each table's page: not once its QR code was replaced (that is to stop the old links).
    for (const x of stats.tables.top) {
      const d = byId.get(x.locationId);
      const table = d && !d.deletedAt && canSee(u, d) ? d.tables.find((y) => y.id === x.tableId && y.active) : undefined;
      if (table && (table.qrAt ?? 0) <= x.lastAt) x.qrToken = table.qrToken;
    }
    const res: UserStatsRes = { stats, from, serverNow: t };
    if (statsCache.size > 5000) statsCache.clear();
    statsCache.set(key, { at: t, res });
    return c.json(res);
  });

  /** The terms of use and the privacy notice (and the age), for those who signed up before them or with Google. */
  app.post('/api/terms/accept', async (c) => {
    const u = await needUser(c);
    const b = await body<{ version?: unknown; ageOk?: unknown }>(c);
    if (b.version !== TERMS_VERSION || b.ageOk !== true) fail('err_terms');
    const next = await storage.updateUser(u.id, (x) => ({ ...x, termsVersion: TERMS_VERSION, termsAcceptedAt: now() }));
    await log({ kind: 'terms_accept', userId: u.id, by: u.id, data: { version: TERMS_VERSION, ageOk: true, ip: ip(c) } });
    return c.json(await me(c, next));
  });

  /** Everything kept about the user, as a JSON file (GDPR art. 15 and 20). */
  app.get('/api/me/export', async (c) => {
    const u = await needUser(c);
    limit(mailLimit(`export:${u.id}`));
    const [log, events, docs, feedback, games, types] = await Promise.all([
      storage.events({ userId: u.id, limit: 100_000 }),
      storage.listPlayEvents(),
      storage.listLocations(),
      storage.listFeedback({ userId: u.id, limit: 100_000 }),
      storage.listGames({ userId: u.id }),
      storage.listTableTypes(),
    ]);
    const placeNames = (ids: string[] = []) => ids.flatMap((id) => docs.find((d) => d.id === id)?.name ?? []);
    const mine = events.filter((ev) => ev.participants.some((p) => p.userId === u.id) || ev.interested?.some((x) => x.userId === u.id) || ev.tournaments?.some((t) => t.participants.some((p) => p.playerIds.includes(u.id))));
    const t = now();
    const data = {
      exportedAt: new Date(t).toISOString(),
      account: {
        id: u.id,
        name: u.name,
        email: u.email,
        verified: u.verified,
        createdAt: new Date(u.createdAt).toISOString(),
        role: roleOf(u),
        language: u.lang ?? null,
        theme: u.theme ?? null,
        onRankingsSince: u.rankingAt ? new Date(u.rankingAt).toISOString() : null,
        rankingsShown: !u.rankingHidden,
        notificationEmails: !u.mailOff,
        googleLinked: !!u.googleSub,
        notificationDevices: (u.pushDevices ?? []).map((d) => ({ service: new URL(d.endpoint).hostname, since: new Date(d.at).toISOString() })),
        profilePicture: u.avatarId ? `${cfg.publicUrl}/api/img/${u.avatarId}` : null,
        rulesVersion: u.rulesVersion,
        rulesAcceptedAt: u.rulesAcceptedAt ? new Date(u.rulesAcceptedAt).toISOString() : null,
        termsVersion: u.termsVersion ?? 0,
        termsAcceptedAt: u.termsAcceptedAt ? new Date(u.termsAcceptedAt).toISOString() : null,
        banned: u.status === 'banned',
        banNote: u.banNote ?? null,
        worksAt: placeNames(u.barOf),
        localAdminOf: placeNames(u.managerOf),
        signupSource: u.source ? { ...u.source, at: new Date(u.source.at).toISOString() } : null,
      },
      current: docs.flatMap((d) => [
        ...d.bookings.filter((b) => b.userId === u.id).map((b) => ({ kind: 'booking', location: d.name, ...b, confirmToken: undefined, confirmCode: undefined })),
        ...d.queue.filter((q) => q.userId === u.id).map((q) => ({ kind: 'queue', location: d.name, ...q })),
        ...d.intents.filter((i) => i.userId === u.id).map((i) => ({ kind: 'plan', location: d.name, ...i })),
        ...d.intents.flatMap((i) => (i.joiners ?? []).filter((j) => j.userId === u.id).map((j) => ({ kind: 'plan_joined', location: d.name, at: new Date(j.at).toISOString(), plannedFor: new Date(i.at).toISOString() }))),
        ...(d.createdBy === u.id ? [{ kind: 'own_location', location: d.name, address: d.address, request: d.official?.requestedBy === u.id ? (d.official.note ?? null) : null }] : []),
        ...(d.visitors?.[u.id] ? [{ kind: 'visit', location: d.name, lastSeen: new Date(d.visitors[u.id]).toISOString() }] : []),
        ...(d.bans ?? []).filter((b) => b.userId === u.id).map((b) => ({ kind: 'location_ban', location: d.name, note: b.note, at: new Date(b.at).toISOString() })),
      ]),
      events: mine.map((ev) => ({
        id: ev.id,
        name: ev.name,
        location: docs.find((d) => d.id === ev.locationId)?.name,
        startsAt: new Date(ev.startsAt).toISOString(),
        status: ev.status,
        participation: ev.participants.find((p) => p.userId === u.id) ?? null,
        interestedAt: ev.interested?.find((x) => x.userId === u.id) ? new Date(ev.interested.find((x) => x.userId === u.id)!.at).toISOString() : null,
        resultsEntered: (ev.matchReports ?? []).filter((r) => r.userId === u.id),
        coinsTossed: (ev.matchTosses ?? []).filter((x) => x.by === u.id),
        breaks: (ev.breaks ?? []).filter((b) => b.userId === u.id).map((b) => ({ at: new Date(b.at).toISOString(), until: new Date(b.endedAt ?? b.until).toISOString() })),
      })),
      stats: computeUserStats(
        u.id,
        log,
        events,
        { location: (id) => docs.find((d) => d.id === id)?.name, table: (l, tid) => docs.find((d) => d.id === l)?.tables.find((x) => x.id === tid)?.name },
        t,
        {},
        games,
      ),
      games: games.map((g) => ({
        at: new Date(g.at).toISOString(),
        location: docs.find((d) => d.id === g.locationId)?.name,
        format: g.format,
        sides: g.sides.map((s) => s.map((p) => (p.local ? `${p.name || '?'} (local)` : p.name))),
        score: g.score,
        status: g.status,
      })),
      feedback: feedback.map((f) => ({
        kind: f.kind,
        text: f.text,
        pictures: f.imageIds.map((id) => `${cfg.publicUrl}/api/img/${id}`),
        page: f.page ?? null,
        device: f.device ?? null,
        sentAt: new Date(f.createdAt).toISOString(),
        handled: !!f.doneAt,
      })),
      tableTypeRequests: types.filter((x) => x.requestedBy === u.id).map((x) => ({ brand: x.brand, model: x.model, note: x.note ?? null, status: x.status, at: new Date(x.createdAt).toISOString() })),
      log: log.map((e) => ({ ...e, at: new Date(e.at).toISOString() })),
    };
    c.header('Content-Disposition', `attachment; filename="macsok-play-${new Date(t).toISOString().slice(0, 10)}.json"`);
    return c.json(data);
  });

  /**
   * The user deletes their account (GDPR art. 17): with their password (or, without one, their
   * email address). Not while a booking or a ball of theirs is open, nor when banned (the club
   * may need it for the damage; they write to the club). Their name goes from everywhere; the
   * log keeps the bare id until the retention period ends.
   */
  app.delete('/api/me', async (c) => {
    const u = await needUser(c);
    limit(authLimit(`delete:${u.id}`));
    const b = await body<{ password?: unknown; email?: unknown }>(c);
    const ok = u.passwordHash
      ? typeof b.password === 'string' && (await checkPassword(b.password, u.passwordHash))
      : typeof b.email === 'string' && b.email.trim().toLowerCase() === u.email.toLowerCase();
    if (!ok) fail('err_delete_confirm', 403);
    if (u.status === 'banned') fail('err_banned', 403);
    const t = now();
    // A deleted location may be restored: the name goes from there too.
    const docs = await storage.listLocations();
    if (docs.some((d) => !d.deletedAt && d.bookings.some((x) => x.userId === u.id && blocksDeletion(x, t)))) fail('err_delete_active');
    for (const d of docs) if (anonymizeLocation(structuredClone(d), u.id, now())) await update(d.id, (x) => void anonymizeLocation(x, u.id, now()));
    for (const ev of await storage.listPlayEvents())
      if (anonymizeEvent(structuredClone(ev), u.id, u.name)) await storage.updatePlayEvent(ev.id, (x) => void anonymizeEvent(x, u.id, u.name));
    for (const g of await storage.listGames({ userId: u.id })) await storage.updateGame(g.id, (x) => G.anonymizeGame(x, u.id, DELETED_NAME));
    if (u.avatarId) await storage.deleteImage(u.avatarId);
    for (const f of await storage.listFeedback({ userId: u.id, limit: 100_000 })) await dropFeedback(f);
    await log({ kind: 'account_delete', userId: u.id, by: u.id });
    await storage.deleteUser(u.id);
    statsCache.forEach((_, k) => k.startsWith(`${u.id}:`) && statsCache.delete(k));
    rankingCache.clear();
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.json(await me(c, null));
  });

  app.post('/api/rules/accept', async (c) => {
    const u = await needUser(c);
    const b = await body<{ version?: number }>(c);
    if (b.version !== RULES_VERSION) fail('err_bad_request');
    const next = await storage.updateUser(u.id, (x) => ({ ...x, rulesVersion: RULES_VERSION, rulesAcceptedAt: now() }));
    await log({ kind: 'rules_accept', userId: u.id, by: u.id, data: { version: RULES_VERSION, ip: ip(c) } });
    return c.json(await me(c, next));
  });
}
