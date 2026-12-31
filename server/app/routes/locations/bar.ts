// The bar's screen: opening, the balls, locks, and its decisions on the requests.
import type { Context, Hono } from 'hono';
import type { ConfirmView } from '../../../../shared/api';
import { fail } from '../../../../shared/errors';
import { zoneOf } from '../../../../shared/location/hours';
import { sportOf } from '../../../../shared/location/tableInfo';
import * as L from '../../../../shared/logic';
import {
  type Booking,
  type EventKind,
  type LocationDoc,
  LOCK_MINUTES,
  LOCK_REASONS,
  type LockReason,
  type LogEvent,
  REJECT_REASONS,
  type RejectReason,
} from '../../../../shared/types';
import { body, isStr, type Staff } from '../../config';
import type { Ctx } from '../../context';

export function barRoutes(app: Hono, ctx: Ctx) {
  const { storage, now, actionLimit, limit, log, liveLocations, loadDoc, update, needStaff, barLog, barRes } = ctx;

  app.get('/api/bar/:id', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    await needStaff(c, doc);
    return c.json(await barRes(doc));
  });

  /** A bar/admin action on a location, logged. */
  async function staffAction(
    c: Context,
    fn: (doc: LocationDoc, staff: Staff, t: number) => Array<Omit<LogEvent, 'at' | 'locationId' | 'by'>>,
  ) {
    const doc0 = await loadDoc(c.req.param('id') ?? '');
    const staff = await needStaff(c, doc0);
    const t = now();
    const { doc } = await update(doc0.id, (d, logWith) => {
      for (const e of fn(d, staff, t)) logWith({ ...e, at: t, by: staff.by });
    });
    return c.json(await barRes(doc));
  }

  app.post('/api/bar/:id/open', async (c) => {
    const b = await body<{ open?: boolean }>(c);
    if (typeof b.open !== 'boolean') fail('err_bad_request');
    return staffAction(c, (d, _by, t) => {
      if (d.barOpen === b.open) return [];
      return barLog(b.open!, L.setBarOpen(d, b.open!, t));
    });
  });

  app.post('/api/bar/:id/bookings/:bid/ball', async (c) => {
    const b = await body<{ ball?: string }>(c);
    if (b.ball !== 'back' && b.ball !== 'lost') return fail('err_bad_request');
    const ball = b.ball;
    return staffAction(c, (d, _by, t) => {
      const x = L.setBall(d, c.req.param('bid'), ball, t);
      const kind: EventKind = ball === 'back' ? 'ball_back' : 'ball_lost';
      return [{ kind, tableId: x.tableId, userId: x.userId, bookingId: x.id }];
    });
  });

  app.post('/api/bar/:id/bookings/:bid/end', async (c) =>
    staffAction(c, (d, staff, t) => {
      // Pressed twice, or it ran out meanwhile: nothing ended now.
      if (!L.isRunning(L.bookingOf(d, c.req.param('bid')), t)) return [];
      const x = L.staffEnd(d, c.req.param('bid'), staff.role, t);
      return [{ kind: 'end', tableId: x.tableId, userId: x.userId, bookingId: x.id, data: { reason: 'staff' } }];
    }),
  );

  app.post('/api/bar/:id/tables/:tid/lock', async (c) => {
    const b = await body<{ reason?: string; note?: string; minutes?: number }>(c);
    if (!LOCK_REASONS.includes(b.reason as LockReason)) fail('err_bad_request');
    if (b.minutes !== undefined && !LOCK_MINUTES.includes(b.minutes as (typeof LOCK_MINUTES)[number])) fail('err_bad_request');
    const note = isStr(b.note, 1, 300) ? b.note.trim() : undefined;
    return staffAction(c, (d, staff, t) => {
      const tid = c.req.param('tid');
      const ended = L.lockTable(d, tid, b.reason as LockReason, note, staff.by, t, b.minutes);
      const endKind: EventKind = ended && ended.status === 'cancelled' ? 'request_cancel' : 'end';
      return [
        { kind: 'lock', tableId: tid, data: { reason: b.reason, note, minutes: b.minutes } },
        ...(ended ? [{ kind: endKind, tableId: tid, userId: ended.userId, bookingId: ended.id, data: { reason: 'lock' } }] : []),
      ];
    });
  });

  app.post('/api/bar/:id/tables/:tid/unlock', async (c) =>
    staffAction(c, (d, _by, t) => {
      // Pressed twice, or run out by itself: nothing to write down.
      return L.unlockTable(d, c.req.param('tid'), t) ? [{ kind: 'unlock', tableId: c.req.param('tid') }] : [];
    }),
  );

  /** The request behind a scanned QR code, in this location (or a clear error if it is elsewhere). */
  async function requestOfToken(doc: LocationDoc, token: string): Promise<Booking> {
    const b = token ? doc.bookings.find((x) => x.confirmToken === token) : undefined;
    if (b) return b;
    if (token && (await liveLocations()).some((d) => d.bookings.some((x) => x.confirmToken === token)))
      return fail('err_wrong_location', 403);
    return fail('err_bad_confirm');
  }

  type Decision = { approve: true; code?: string } | { approve: false; reason: RejectReason; note?: string };

  /**
   * Another location's bar may have approved the same player's other request at the same moment:
   * neither saw the other's. Looked at again once this one is stored, at least one of them does.
   */
  async function oneRunning(asked: Booking) {
    const running = L.sessionsOf(await liveLocations(), asked.userId, now()).filter((x) => x.kind === 'booking' && !x.pending);
    if (running.length > 1) fail('err_booking_elsewhere', 409);
  }

  /** Approves (the clock starts, the ball is out) or rejects a request, and logs it. */
  async function decide(c: Context, find: (doc: LocationDoc) => Promise<Booking>, decision: Decision) {
    const doc0 = await loadDoc(c.req.param('id') ?? '');
    const staff = await needStaff(c, doc0);
    limit(actionLimit(`bar:${doc0.id}`));
    const b0 = await find(doc0);
    const user = (await storage.getUser(b0.userId)) ?? fail('err_not_found', 404);
    const others = (await liveLocations()).filter((d) => d.id !== doc0.id);
    const t = now();
    const entryOf = (x: Booking) => ({ at: t, tableId: x.tableId, userId: x.userId, bookingId: x.id, by: staff.by });
    if (!decision.approve) {
      const { reason, note } = decision;
      const { doc } = await update(doc0.id, (d, logWith) => {
        const x = L.reject(d, b0.id, reason, note, staff.role, t);
        logWith({ ...entryOf(x), kind: 'reject', data: { reason, note } });
      });
      return c.json(await barRes(doc));
    }
    const { doc, result } = await update(doc0.id, (d) => {
      const asked = structuredClone(L.bookingOf(d, b0.id));
      return { asked, approved: L.approve(d, b0.id, user, L.activityOf([d, ...others], user.id, t), t, decision.code) };
    });
    // Logged only once it stands: one that is taken back was never given.
    try {
      await oneRunning(result.asked);
      const { minutes } = result.approved;
      await log({ ...entryOf(result.approved), kind: 'approve', locationId: doc.id, data: { minutes, via: decision.code === undefined ? 'qr' : 'code' } });
    } catch (e) {
      await update(doc.id, (d) => L.takeBackApproval(d, result.asked));
      throw e;
    }
    return c.json(await barRes(doc));
  }

  async function decisionOf(c: Context): Promise<Decision> {
    const b = await body<{ approve?: boolean; reason?: string; note?: string; code?: string }>(c);
    if (b.approve === true) return { approve: true, code: typeof b.code === 'string' ? b.code.trim() : undefined };
    if (b.approve !== false || !REJECT_REASONS.includes(b.reason as RejectReason)) return fail('err_bad_request');
    return { approve: false, reason: b.reason as RejectReason, note: isStr(b.note, 1, 300) ? b.note.trim() : undefined };
  }

  // What the bar sees after scanning: who asks for which table, and whether anything is wrong.
  app.get('/api/bar/:id/confirm/:token', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    await needStaff(c, doc);
    limit(actionLimit(`bar:${doc.id}`));
    const t = now();
    const b = await requestOfToken(doc, c.req.param('token'));
    if (!L.isPending(b, t)) fail('err_request_expired');
    const user = await storage.getUser(b.userId);
    const view: ConfirmView = {
      bookingId: b.id,
      tableId: b.tableId,
      tableName: L.tableOf(doc, b.tableId).name,
      sport: sportOf(L.tableOf(doc, b.tableId)),
      player: b.userName,
      minutes: b.minutes ?? 30,
      requestedAt: b.requestedAt ?? b.startsAt,
      expiresAt: b.endsAt,
      tz: zoneOf(doc),
      conditionOk: b.conditionOk,
      conditionNote: b.conditionNote,
      ...(b.conditionImageId ? { conditionImageId: b.conditionImageId } : {}),
      overdueBalls: L.activityOf(await liveLocations(), b.userId, t).overdueBalls,
      banned: user?.status === 'banned',
      ...(user?.avatarId ? { avatarId: user.avatarId } : {}),
    };
    return c.json(view);
  });

  app.post('/api/bar/:id/confirm/:token', async (c) => {
    const decision = await decisionOf(c);
    if (decision.approve) delete decision.code; // the QR code itself proves the player is here
    return decide(c, (d) => requestOfToken(d, c.req.param('token')), decision);
  });

  // Without a camera: from the bar's list, approving needs the four digits on the player's screen.
  app.post('/api/bar/:id/bookings/:bid/approve', async (c) => {
    const b = await body<{ code?: string }>(c);
    if (!isStr(b.code, 4, 4)) fail('err_bad_confirm');
    return decide(c, async (d) => L.bookingOf(d, c.req.param('bid')), { approve: true, code: b.code!.trim() });
  });

  app.post('/api/bar/:id/bookings/:bid/reject', async (c) => {
    const b = await body<{ reason?: string; note?: string }>(c);
    if (!REJECT_REASONS.includes(b.reason as RejectReason)) fail('err_bad_request');
    const note = isStr(b.note, 1, 300) ? b.note.trim() : undefined;
    return decide(c, async (d) => L.bookingOf(d, c.req.param('bid')), { approve: false, reason: b.reason as RejectReason, note });
  });

  // A player's QR code opened with a phone's own camera: for this location's bar staff it leads
  // to the bar's approval screen, for anyone else it only says that the bar scans it.
  app.get('/api/confirm/:token', async (c) => {
    const token = c.req.param('token');
    for (const doc of await liveLocations()) {
      if (!doc.bookings.some((b) => b.confirmToken === token)) continue;
      await needStaff(c, doc);
      return c.json({ locationId: doc.id });
    }
    return fail('err_bad_confirm');
  });
}
