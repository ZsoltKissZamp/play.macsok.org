// The game at a booking (PLAN.md 16.), and its own tournament.
import type { Context, Hono } from 'hono';
import { randomInt, randomUUID } from 'node:crypto';
import type { GameRes, GameRowView, MyGamesRes } from '../../../../shared/api';
import * as C from '../../../../shared/games/cup';
import { fail } from '../../../../shared/errors';
import * as E from '../../../../shared/events';
import * as G from '../../../../shared/games/games';
import { zoneOf } from '../../../../shared/location/hours';
import * as L from '../../../../shared/logic';
import {
  type Booking,
  type Game,
  GAME_FORMATS,
  type GameFormat,
  type Id,
  type LocationDoc,
  type PlayEvent,
  type User,
} from '../../../../shared/types';
import { body, DAY } from '../../config';
import type { Ctx } from '../../context';
import type { LogWith } from '../../context/base';

export function gamesRoutes(app: Hono, ctx: Ctx) {
  const {
    storage, now, actionLimit, limit, logLine, needUser, needActive, liveLocations, loadDoc, update, changeEvent, statsCache,
    tableByQr, tableRes,
  } = ctx;

  /** The booking holding the table (asked for or running). */
  const heldOn = (d: LocationDoc, tableId: Id, t: number) => L.holdingBooking(d, tableId, t);

  function gameRow(g: Game, viewerId: Id, names?: { tz: string | null; location?: string; table?: string }): GameRowView {
    const side = (ps: Game['sides'][0]) => ps.map((p) => ({ key: p.key, name: p.name, local: !!p.local, me: !!viewerId && p.userId === viewerId }));
    return {
      id: g.id,
      at: g.at,
      format: g.format,
      sides: [side(g.sides[0]), side(g.sides[1])],
      score: g.score,
      status: g.status,
      winLoss: g.winLoss,
      canConfirm: g.status === 'pending' && G.confirmers(g).includes(viewerId),
      canDelete: g.status === 'pending' && g.reportedBy === viewerId,
      tz: names?.tz ?? null,
      ...(names?.location ? { locationName: names.location } : {}),
      ...(names?.table ? { tableName: names.table } : {}),
    };
  }

  async function gameRes(b: Booking, viewer: User): Promise<GameRes> {
    const g = b.game!;
    const joinedPlan = new Set((b.joiners ?? []).map((j) => j.userId));
    const games = await storage.listGames({ bookingId: b.id, limit: 200 });
    const cup = b.cupId ? await storage.getPlayEvent(b.cupId) : null;
    const old = !cup && b.userId === viewer.id && L.isRunning(b, now()) ? await resumable(b) : null;
    return {
      ...(cup ? { cup: { eventId: cup.id, tournaments: (cup.tournaments ?? []).map(E.tournamentSummary) } } : {}),
      ...(old ? { resumable: { eventId: old.id, names: (old.tournaments ?? []).filter((x) => x.status === 'running').map((x) => x.name) } } : {}),
      format: g.format,
      isBooker: b.userId === viewer.id,
      booker: b.userName,
      joined: g.players.some((p) => p.userId === viewer.id),
      players: g.players.map((p) => ({ key: p.key, name: p.name, local: !!p.local, joinedPlan: !!p.userId && joinedPlan.has(p.userId), me: p.userId === viewer.id })),
      games: games.map((x) => gameRow(x, viewer.id)),
      maxPlayers: G.MAX_GAME_PLAYERS,
      ...(g.toss ? { toss: tossView(g) } : {}),
      serverNow: now(),
    };
  }

  function tossView(g: NonNullable<Booking['game']>): NonNullable<GameRes['toss']> {
    const x = g.toss!;
    const name = (ks: string[]) => ks.map((k) => g.players.find((p) => p.key === k)?.name ?? '').join(' & ');
    return { sides: x.sides, names: [name(x.sides[0]), name(x.sides[1])], winner: x.winner, decides: x.decides, at: x.at };
  }

  /** The booker's unfinished tournaments from an earlier booking here, the latest. */
  async function resumable(b: Booking): Promise<PlayEvent | null> {
    const doc = (await liveLocations()).find((d) => d.bookings.some((x) => x.id === b.id));
    if (!doc) return null;
    const t = now();
    const list = await storage.listPlayEvents({ locationId: doc.id, startsFrom: t - 7 * DAY, newestFirst: true });
    return list.find((ev) => C.canResume(ev, b, doc, t)) ?? null;
  }

  /** Takes over the booker's unfinished tournaments; the id of their event. */
  async function resumeCupAt(locationId: Id, b: Booking): Promise<Id> {
    const old = (await resumable(b)) ?? fail('err_cup_resume');
    const doc = await loadDoc(locationId);
    await changeEvent(old.id, (ev) => C.resumeCup(ev, b, doc, now()));
    // Started anew in the meantime: that one stays.
    const linked = await update(locationId, (d) => {
      const x = d.bookings.find((y) => y.id === b.id);
      return x ? C.linkCup(x, old.id) : old.id;
    });
    return linked.result;
  }

  /** A change to the game at the table's booking; `booker`: only its booker may. */
  async function gameAction<R>(c: Context, booker: boolean, fn: (d: LocationDoc, b: Booking | undefined, u: User, t: number, logWith: LogWith) => R) {
    const u = await needActive(c);
    limit(actionLimit(u.id));
    const { doc, tableId } = await tableByQr(c.req.param('qr') ?? '', u);
    const t = now();
    const r = await update(doc.id, (d, logWith) => {
      const b = heldOn(d, tableId, t);
      if (booker && (!b || b.userId !== u.id)) fail('err_not_yours');
      return { b, out: fn(d, b, u, t, (e) => logWith({ tableId, userId: u.id, by: u.id, bookingId: b?.id, ...e })) };
    });
    const b = r.result.b;
    // Its tournaments choose from the game's players.
    if (b?.cupId) {
      const cup = await storage.getPlayEvent(b.cupId);
      if (cup && cup.booking?.id === b.id && C.syncCup(structuredClone(cup), b, t)) await changeEvent(cup.id, (ev) => void C.syncCup(ev, b, t));
    }
    return { u, tableId, doc: r.doc, b, out: r.result.out };
  }

  app.get('/api/t/:qr/game', async (c) => {
    const u = await needActive(c);
    const { doc, tableId } = await tableByQr(c.req.param('qr'), u);
    const b = heldOn(doc, tableId, now());
    if (!b?.game) fail('err_no_game', 404);
    return c.json(await gameRes(b!, u));
  });

  // The booker turns the game on or off, or changes its format (while asked for or running).
  app.patch('/api/t/:qr/game', async (c) => {
    const b0 = await body<{ format?: unknown }>(c);
    const format = b0.format === null ? null : (b0.format as GameFormat);
    if (format !== null && !GAME_FORMATS.includes(format)) fail('err_bad_request');
    const r = await gameAction(c, true, (_d, b, _u, t) => G.setGame(b!, format, t));
    return c.json(tableRes(r.doc, r.tableId, r.u.id));
  });

  // A registered player who is at the table: "I'm in" (they opened its QR code).
  app.post('/api/t/:qr/game/join', async (c) => {
    const r = await gameAction(c, false, (d, b, u, t, logWith) => {
      G.joinGame(d, b, u, t);
      logWith({ kind: 'game_join' });
    });
    return c.json(await gameRes(r.b!, r.u));
  });

  /**
   * The booker starts tournaments at the booking (PLAN.md 19.): makes the event that holds them
   * (once), or takes over the unfinished ones of their earlier booking.
   */
  app.post('/api/t/:qr/game/cup', async (c) => {
    const resume = (await body<{ resume?: unknown }>(c)).resume === true;
    const r = await gameAction(c, true, (_d, b, _u, t) => {
      if (!b?.game || !L.isRunning(b, t)) fail('err_no_game');
      return resume ? b!.cupId : C.linkCup(b!, randomUUID());
    });
    const eventId = r.out ?? (await resumeCupAt(r.doc.id, r.b!));
    // Every time: it is missing if the server stopped after the link. The one that is there stays.
    await storage.createPlayEvent(C.createCup(r.doc, r.b!, now(), eventId));
    return c.json({ eventId });
  });

  app.delete('/api/t/:qr/game/join', async (c) => {
    const r = await gameAction(c, false, (_d, b, u, t) => G.leaveGame(b, u.id, t));
    return c.json(await gameRes(r.b!, r.u));
  });

  app.post('/api/t/:qr/game/locals', async (c) => {
    const name = (await body<{ name?: unknown }>(c)).name;
    const r = await gameAction(c, true, (_d, b, _u, t) => G.addLocal(b, name, t, randomUUID()));
    return c.json(await gameRes(r.b!, r.u));
  });

  app.delete('/api/t/:qr/game/players/:key', async (c) => {
    const r = await gameAction(c, true, (_d, b, _u, t) => G.removePlayer(b, c.req.param('key'), t));
    return c.json(await gameRes(r.b!, r.u));
  });

  // The coin toss before a game: its two sides chosen, the server tosses (the winner gets the side, the kick-off, or the choice).
  app.post('/api/t/:qr/game/toss', async (c) => {
    const input = G.parseToss(await body<{ sides?: unknown; decides?: unknown }>(c));
    const r = await gameAction(c, false, (_d, b, u, t) => G.tossGame(b, u.id, input, () => (randomInt(2) === 0 ? 0 : 1), t));
    return c.json(await gameRes(r.b!, r.u));
  });

  // A result: by the booker or a registered player of the game; the other side's registered player confirms.
  app.post('/api/t/:qr/game/results', async (c) => {
    const b0 = await body<{ sides?: unknown; score?: unknown; id?: unknown }>(c);
    const input = G.parseResult(b0);
    const id = G.parseResultId(b0.id) ?? randomUUID();
    const sentBefore = await storage.getGame(id);
    const r = await gameAction(c, false, (d, b, u, t) =>
      sentBefore ? G.checkSameResult(sentBefore, b, u.id, input, t) : G.recordResult(d, b, u.id, input, t, id),
    );
    // Two of the same at once: both get here, one is kept.
    if (r.out) {
      const line = logLine({
        kind: 'game_result',
        locationId: r.doc.id,
        tableId: r.tableId,
        by: r.u.id,
        bookingId: r.b?.id,
        data: { gameId: r.out.id, score: r.out.score, status: r.out.status },
      });
      await storage.createGame(r.out, [line]);
    }
    return c.json(await gameRes(r.b!, r.u));
  });

  // The other side agrees, or not (then it does not count).
  app.post('/api/games/:id/confirm', async (c) => {
    const u = await needActive(c);
    const ok = (await body<{ ok?: unknown }>(c)).ok;
    if (typeof ok !== 'boolean') fail('err_bad_request');
    const confirmed = await storage.updateGame(c.req.param('id'), (g, logWith) => {
      G.confirmGame(g, u.id, ok as boolean, now());
      logWith(logLine({ kind: 'game_confirm', locationId: g.locationId, tableId: g.tableId, by: u.id, bookingId: g.bookingId, data: { gameId: g.id, ok } }));
    });
    const r = confirmed ?? fail('err_not_found', 404);
    for (const id of r.game.userIds) statsCache.forEach((_, k) => k.startsWith(`${id}:`) && statsCache.delete(k));
    return c.json(gameRow(r.game, u.id));
  });

  // Whoever entered a result takes it back while it waits.
  app.delete('/api/games/:id', async (c) => {
    const u = await needActive(c);
    const g = (await storage.getGame(c.req.param('id'))) ?? fail('err_not_found', 404);
    if (g.reportedBy !== u.id || g.status !== 'pending') fail('err_game_state');
    await storage.updateGame(g.id, (x) => {
      if (x.status !== 'pending') fail('err_game_state');
      x.status = 'disputed';
      x.decidedBy = u.id;
      x.decidedAt = now();
    });
    return c.json({ ok: true });
  });

  /** The viewer's games: the ones waiting for their confirmation, and the latest. */
  app.get('/api/me/games', async (c) => {
    const u = await needUser(c);
    const [list, docs] = await Promise.all([storage.listGames({ userId: u.id, limit: 100 }), storage.listLocations()]);
    const names = (g: Game) => {
      const d = docs.find((x) => x.id === g.locationId);
      return { tz: d ? zoneOf(d) : null, location: d?.name, table: d?.tables.find((x) => x.id === g.tableId)?.name };
    };
    const res: MyGamesRes = {
      toConfirm: list.filter((g) => g.status === 'pending' && G.confirmers(g).includes(u.id)).map((g) => gameRow(g, u.id, names(g))),
      recent: list.slice(0, 20).map((g) => gameRow(g, u.id, names(g))),
      serverNow: now(),
    };
    return c.json(res);
  });
}
