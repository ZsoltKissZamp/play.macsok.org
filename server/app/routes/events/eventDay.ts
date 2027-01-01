// The day of an event: check-in, breaks, the match queue, tournaments and results.
import type { Hono } from 'hono';
import { randomInt } from 'node:crypto';
import type { PlayQueueRow, ScreenRes, TournamentRes } from '../../../../shared/api';
import * as C from '../../../../shared/games/cup';
import { tournamentSport } from '../../../../shared/engine/sports';
import * as T from '../../../../shared/engine/tournament';
import type { Tournament } from '../../../../shared/engine/types';
import { fail } from '../../../../shared/errors';
import * as E from '../../../../shared/events';
import { zoneOf } from '../../../../shared/location/hours';
import { sportOf } from '../../../../shared/location/tableInfo';
import * as L from '../../../../shared/logic';
import * as Q from '../../../../shared/events/playQueue';
import type { Id, User } from '../../../../shared/types';
import { body, isStr } from '../../config';
import type { Ctx } from '../../context';

export function eventDayRoutes(app: Hono, ctx: Ctx) {
  const { current, storage, now, actionLimit, limit, needUser, loadDoc, runsEvent, loadEvent, needManager, changeEvent, eventRes, eventLine } = ctx;

  /** "I am here": the player, from the event's QR code, in the check-in window. */
  app.post('/api/events/:id/checkin', async (c) => {
    const { ev: old } = await loadEvent(c);
    const u = await needUser(c);
    await changeEvent(old.id, (ev) => E.checkIn(ev, u.id, now(), false));
    return c.json(await eventRes(old.id, u));
  });

  /** The organizer ticks someone as here (or not). */
  app.post('/api/events/:id/participants/:uid/checkin', async (c) => {
    const { ev: old, u } = await needManager(c);
    const b = await body<{ checkedIn?: boolean }>(c);
    if (typeof b.checkedIn !== 'boolean') fail('err_bad_request');
    await changeEvent(old.id, (ev) => E.checkIn(ev, c.req.param('uid'), now(), true, b.checkedIn));
    return c.json(await eventRes(old.id, u));
  });

  /** The organizer puts in a registered user who turned up. */
  app.post('/api/events/:id/participants', async (c) => {
    const { ev: old, u } = await needManager(c);
    const b = await body<{ userId?: string }>(c);
    const who = (isStr(b.userId, 1, 64) && (await storage.getUser(b.userId))) || fail('err_not_found', 404);
    if (L.bannedHere(await loadDoc(old.locationId, true), who.id)) fail('err_banned_here', 403);
    await changeEvent(old.id, (ev, logWith) => {
      E.addWalkIn(ev, who, now());
      logWith(eventLine('event_join', ev, u.id, { walkIn: true }, who.id));
    });
    return c.json(await eventRes(old.id, u));
  });

  /** "I need a break": their matches step back meanwhile (PLAN.md 19). Not logged. */
  app.post('/api/events/:id/break', async (c) => {
    const { ev: old } = await loadEvent(c);
    const u = await needUser(c);
    if (u.status === 'banned') fail('err_banned', 403);
    limit(actionLimit(u.id));
    const b = await body<{ minutes?: unknown }>(c);
    await changeEvent(old.id, (ev) => Q.takeBreak(ev, u.id, b.minutes, now()));
    return c.json(await eventRes(old.id, u));
  });

  app.delete('/api/events/:id/break', async (c) => {
    const { ev: old } = await loadEvent(c);
    const u = await needUser(c);
    await changeEvent(old.id, (ev) => Q.endBreak(ev, u.id, now()));
    return c.json(await eventRes(old.id, u));
  });

  /** The organizer does it for someone without a phone at hand. */
  app.post('/api/events/:id/participants/:uid/break', async (c) => {
    const { ev: old, u } = await needManager(c);
    const b = await body<{ minutes?: unknown }>(c);
    await changeEvent(old.id, (ev) => Q.takeBreak(ev, c.req.param('uid'), b.minutes, now(), true));
    return c.json(await eventRes(old.id, u));
  });

  app.delete('/api/events/:id/participants/:uid/break', async (c) => {
    const { ev: old, u } = await needManager(c);
    await changeEvent(old.id, (ev) => Q.endBreak(ev, c.req.param('uid'), now()));
    return c.json(await eventRes(old.id, u));
  });

  /** The organizer moves a match in the common queue: to the front, or one place back. */
  app.post('/api/events/:id/queue', async (c) => {
    const { ev: old, u } = await needManager(c);
    const b = await body<{ matchId?: unknown; move?: unknown }>(c);
    const matchId = isStr(b.matchId, 1, 64) ? b.matchId : fail('err_bad_request');
    if (b.move !== 'next' && b.move !== 'later') fail('err_bad_request');
    await changeEvent(old.id, (ev) => (b.move === 'next' ? Q.callMatch : Q.postponeMatch)(ev, matchId, now()));
    return c.json(await eventRes(old.id, u));
  });

  async function tournamentRes(x: Parameters<typeof current>[0], tid: Id, u: User | null): Promise<TournamentRes> {
    const { ev, doc } = await current(x);
    const tn = E.tournamentOf(ev, tid);
    return {
      tournament: u ? tn : E.withoutUserIds(tn),
      event: { id: ev.id, name: ev.name, locationId: ev.locationId, tz: zoneOf(doc), status: ev.status, cup: C.cupView(ev, doc, now()) },
      // A booking's tournament has the booked table only.
      tables: doc.tables.map((t) => ({
        id: t.id,
        name: t.name,
        sport: sportOf(t),
        active: t.active && (!ev.booking || t.id === ev.booking.tableId),
        held: ev.tableIds.includes(t.id),
      })),
      canManage: runsEvent(u, ev, doc),
      reports: E.reportsOf(ev, tid).map((r) => ({ matchId: r.matchId, side: r.side, name: r.name, sets: r.sets, at: r.at, staff: r.side === null })),
      disputes: E.disputedMatches(ev, tid),
      tosses: E.tossesOf(ev, tid).map((x) => ({ matchId: x.matchId, winner: x.winner, at: x.at })),
      toss: E.tossRuleOf(E.tournamentOf(ev, tid)),
      resultConfirm: E.resultConfirmOf(ev),
      queue: u ? Q.queueView(ev, doc, u.id, runsEvent(u, ev, doc), now()) : undefined,
      version: ev.updatedAt,
      serverNow: now(),
    };
  }

  /** The TV's page. Polled like a tournament: the version it has comes back, nothing changed, nothing sent. */
  app.get('/api/events/:id/screen', async (c) => {
    const { ev, doc } = await loadEvent(c);
    if (c.req.query('v') && c.req.query('v') === String(ev.updatedAt)) return c.json({ unchanged: true, serverNow: now() });
    const q = Q.queueView(ev, doc, '', false, now());
    const row = (x: PlayQueueRow) => {
      const toss = E.tossOf(ev, x.tournamentId, x.matchId);
      return {
        matchId: x.matchId,
        sides: x.sides,
        ...(x.tableName ? { tableName: x.tableName } : {}),
        ...(x.startedAt ? { startedAt: x.startedAt } : {}),
        ...(q!.several ? { tournamentName: x.tournamentName } : {}),
        ...(toss ? { toss: toss.winner, decides: E.tossRuleOf(E.tournamentOf(ev, x.tournamentId)).decides } : {}),
      };
    };
    const all = ev.tournaments ?? [];
    const running = all.filter((t) => t.status === 'running');
    const res: ScreenRes = {
      name: ev.name,
      locationName: doc.name,
      tz: zoneOf(doc),
      startsAt: ev.startsAt,
      endsAt: ev.endsAt,
      ...(ev.endOpen ? { endOpen: true as const } : {}),
      open: ev.access === 'open' && doc.public && ev.status === 'published',
      now: q?.now.map(row) ?? [],
      next: q?.next.map(row) ?? [],
      tournaments: (running.length ? running : all).map(E.withoutUserIds),
      podiums: running.length ? {} : Object.fromEntries(all.map((t) => [t.id, E.podiumOf(t)])),
      tables: doc.tables.map((t) => ({ id: t.id, name: t.name })),
      version: ev.updatedAt,
      serverNow: now(),
    };
    return c.json(res);
  });

  const cleanSets = (raw: unknown) =>
    (Array.isArray(raw) && raw.length >= 1 && raw.length <= 9 ? raw : fail('err_bad_request')).map((s: unknown) => {
      const o = (s ?? {}) as { a?: unknown; b?: unknown };
      const ok = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 99;
      return ok(o.a) && ok(o.b) ? { a: o.a as number, b: o.b as number } : fail('err_bad_request');
    });

  /** A player enters the result of their own match (staff use the result action). */
  app.post('/api/events/:id/tournaments/:tid/report', async (c) => {
    const { ev: old } = await loadEvent(c);
    const u = await needUser(c);
    if (u.status === 'banned') fail('err_banned', 403);
    limit(actionLimit(u.id));
    const tid = c.req.param('tid');
    const b = await body<{ matchId?: unknown; sets?: unknown }>(c);
    const matchId = isStr(b.matchId, 1, 64) ? b.matchId : fail('err_bad_request');
    const sets = cleanSets(b.sets);
    const { ev, result } = await changeEvent(old.id, (ev, logWith) => {
      const outcome = E.reportResult(ev, tid, matchId, u, sets, false, now());
      logWith(eventLine('match_result', ev, u.id, { tournamentId: tid, matchId, sets, outcome }, u.id));
      return outcome;
    });
    return c.json({ ...(await tournamentRes(ev.id, tid, u)), outcome: result });
  });

  /** The coin toss before a match: one of its players, or the organizers (who may toss it again). */
  app.post('/api/events/:id/tournaments/:tid/toss', async (c) => {
    const { ev: old, doc } = await loadEvent(c);
    const u = await needUser(c);
    if (u.status === 'banned') fail('err_banned', 403);
    limit(actionLimit(u.id));
    const tid = c.req.param('tid');
    const b = await body<{ matchId?: unknown }>(c);
    const matchId = isStr(b.matchId, 1, 64) ? b.matchId : fail('err_bad_request');
    const staff = runsEvent(u, old, doc);
    await changeEvent(old.id, (ev) => E.tossCoin(ev, tid, matchId, u.id, staff, () => (randomInt(2) === 0 ? 0 : 1), now()));
    return c.json(await tournamentRes(old.id, tid, u));
  });

  /** A match at its table begins: one of its players, or the organizers ({ again }: they start its clock anew). */
  app.post('/api/events/:id/tournaments/:tid/start', async (c) => {
    const { ev: old, doc } = await loadEvent(c);
    const u = await needUser(c);
    if (u.status === 'banned') fail('err_banned', 403);
    limit(actionLimit(u.id));
    const tid = c.req.param('tid');
    const b = await body<{ matchId?: unknown; again?: unknown }>(c);
    const matchId = isStr(b.matchId, 1, 64) ? b.matchId : fail('err_bad_request');
    await changeEvent(old.id, (ev) => E.startMatch(ev, tid, matchId, u.id, runsEvent(u, old, doc), b.again === true, now()));
    return c.json(await tournamentRes(old.id, tid, u));
  });

  /** The wizard: a new tournament from the players here. */
  app.post('/api/events/:id/tournaments', async (c) => {
    const { ev: old, doc, u } = await needManager(c);
    const b = await body<Record<string, unknown>>(c);
    limit(actionLimit(u.id));
    const { ev, result: t } = await changeEvent(old.id, (ev, logWith) => {
      if (ev.booking && !C.cupView(ev, doc, now())!.active) fail('err_no_game');
      const t = E.addTournament(ev, E.parseTournamentInput(ev.booking ? { ...b, tableIds: [ev.booking.tableId] } : b, ev, doc), now(), Math.random, { toss: E.parseTossRule(b.toss), startsByButton: true }, doc);
      logWith(eventLine('event_change', ev, u.id, { change: 'tournament', tournament: t.name }));
      return t;
    });
    return c.json(await tournamentRes(ev.id, t.id, u));
  });

  // Who sees the event sees its tournaments (live view for players comes next).
  // Polling sends back the version it has: nothing changed, nothing sent.
  app.get('/api/events/:id/tournaments/:tid', async (c) => {
    const { ev, doc, u } = await loadEvent(c);
    if (c.req.query('v') && c.req.query('v') === String(ev.updatedAt)) return c.json({ unchanged: true, serverNow: now() });
    return c.json(await tournamentRes({ ev, doc }, c.req.param('tid'), u));
  });

  /** The organizer's steps; each runs the engine on the stored tournament. */
  app.post('/api/events/:id/tournaments/:tid/:action', async (c) => {
    const { ev: old, doc, u } = await needManager(c);
    const tid = c.req.param('tid');
    const action = c.req.param('action');
    const b = ((await c.req.json().catch(() => null)) ?? {}) as { matchId?: unknown; sets?: unknown; seen?: unknown; tableIds?: unknown };
    const t = now();
    const matchId = () => (isStr(b.matchId, 1, 64) ? b.matchId : fail('err_bad_request'));
    // Results go through the entries (they settle disputes); the rest is the engine's.
    if (action === 'result' || action === 'clear') {
      const id = matchId();
      const sets = action === 'result' ? cleanSets(b.sets) : [];
      // The result it replaces, as the organizer saw it: none is an empty list.
      const none = Array.isArray(b.seen) && !b.seen.length;
      const seen = b.seen === undefined ? undefined : none ? [] : cleanSets(b.seen);
      await changeEvent(old.id, (ev, logWith) => {
        if (seen) E.checkResultSeen(ev, tid, id, seen, sets);
        if (action === 'result') E.reportResult(ev, tid, id, u, sets, true, t);
        else E.clearMatch(ev, tid, id, t);
        logWith(eventLine('match_result', ev, u.id, { tournamentId: tid, matchId: id, sets: action === 'result' ? sets : null, staff: true }));
      });
      return c.json(await tournamentRes(old.id, tid, u));
    }
    const step = (x: Tournament): Tournament => {
      switch (action) {
        case 'next':
          return T.startNextRound(x);
        case 'finish':
          return T.finishTournament(x, t);
        case 'reopen':
          return T.reopenTournament(x);
        case 'tables': {
          if (old.booking) fail('err_forbidden', 403);
          const active = new Set(doc.tables.filter((d) => d.active).map((d) => d.id));
          const ids = Array.isArray(b.tableIds) && b.tableIds.every((y) => typeof y === 'string' && active.has(y)) ? (b.tableIds as string[]) : [];
          if (!ids.length) fail('err_no_table');
          if (doc.tables.some((d) => ids.includes(d.id) && sportOf(d) !== tournamentSport(x) && !x.tableIds.includes(d.id))) fail('err_table_sports');
          return E.withTableModels(T.setTables(x, ids), doc);
        }
        default:
          return fail('err_not_found', 404);
      }
    };
    await changeEvent(old.id, (ev) => {
      if (action === 'next') E.checkNoDisputes(ev, tid);
      return E.changeTournament(ev, tid, step, t);
    });
    return c.json(await tournamentRes(old.id, tid, u));
  });

  app.delete('/api/events/:id/tournaments/:tid', async (c) => {
    const { ev: old, u } = await needManager(c);
    const { ev } = await changeEvent(old.id, (ev, logWith) => {
      E.removeTournament(ev, c.req.param('tid'));
      logWith(eventLine('event_change', ev, u.id, { change: 'tournament_delete' }));
    });
    return c.json(await eventRes(ev.id, u));
  });
}
