// The table page: asking for it, more time, giving it back, the queue, reporting a fault.
import type { Context, Hono } from 'hono';
import { randomInt, randomUUID } from 'node:crypto';
import { fail } from '../../../../shared/errors';
import { featureOn } from '../../../../shared/location/features';
import * as L from '../../../../shared/logic';
import { BOOKING_MINUTES, type BookingMinutes, GAME_FORMATS, type GameFormat, type Id } from '../../../../shared/types';
import { newKey } from '../../../auth';
import { body, isStr } from '../../config';
import type { Ctx } from '../../context';

export function tablesRoutes(app: Hono, ctx: Ctx) {
  const { storage, now, actionLimit, uploadLimit, uploadedImage, limit, log, currentUser, needUser, needActive, tableByQr, tableRes, playerAction, leaveElsewhere, noteVisit } = ctx;

  /**
   * Writes a fault down with its photo. The photo goes first: if it cannot be stored, nothing has happened.
   * If the fault cannot be written down, the photo goes too: only the log knows when to delete it.
   */
  async function withFaultPhoto<R>(photo: { locationId: Id; data: Uint8Array } | undefined, write: (imageId?: Id) => Promise<R>): Promise<R> {
    if (!photo) return write();
    const id = randomUUID();
    await storage.putImage({ id, kind: 'report', ownerId: photo.locationId, data: photo.data, createdAt: now() });
    try {
      return await write(id);
    } catch (e) {
      await storage.deleteImage(id).catch(() => undefined);
      throw e;
    }
  }

  /** A photo sent with a booking; none where it was switched off while the page was open: the booking goes without it. */
  async function photoTaken(c: Context, data: Uint8Array) {
    const user = await needUser(c);
    const { doc } = await tableByQr(c.req.param('qr') ?? '', user);
    if (!featureOn(doc, 'faultPhoto')) return undefined;
    limit(uploadLimit(user.id));
    return { locationId: doc.id, data };
  }

  app.get('/api/t/:qr', async (c) => {
    const u = await currentUser(c);
    const { doc, tableId } = await tableByQr(c.req.param('qr'), u);
    if (u) await noteVisit(doc.id, u.id);
    return c.json(tableRes(doc, tableId, u?.id ?? null));
  });

  // data: a photo of the fault (base64 JPEG), when the table is not fine and the location takes one.
  app.post('/api/t/:qr/book', async (c) => {
    const b = await body<{ minutes?: number; conditionOk?: boolean; note?: string; game?: unknown; data?: unknown }>(c);
    if (!BOOKING_MINUTES.includes(b.minutes as BookingMinutes) || typeof b.conditionOk !== 'boolean') fail('err_bad_request');
    if (b.game !== undefined && b.game !== null && !GAME_FORMATS.includes(b.game as GameFormat)) fail('err_bad_request');
    const note = isStr(b.note, 1, 1000) ? b.note.trim() : undefined;
    const sent = b.data === undefined || b.conditionOk ? undefined : uploadedImage(b);
    const req: L.BookRequest = {
      minutes: b.minutes as BookingMinutes,
      conditionOk: b.conditionOk!,
      conditionNote: note,
      token: newKey(16),
      newCode: () => String(randomInt(10_000)).padStart(4, '0'),
      ...(b.game ? { game: b.game as GameFormat } : {}),
    };
    const r = await withFaultPhoto(sent && (await photoTaken(c, sent)), (conditionImageId) =>
      playerAction(c, ({ d, tableId, user, activity, t, logWith }) => {
        const booked = L.book(d, tableId, user, activity, { ...req, conditionImageId }, t, randomUUID());
        logWith({ kind: 'request', bookingId: booked.id, data: { minutes: b.minutes, conditionOk: b.conditionOk, ...(b.game ? { game: b.game } : {}) } });
        if (!b.conditionOk || note)
          logWith({ kind: 'report', bookingId: booked.id, data: { note: note ?? '', atBooking: true, ...(conditionImageId ? { imageId: conditionImageId } : {}) } });
        return booked;
      }),
    );
    await leaveElsewhere(r.user.id, r.doc.id);
    return c.json(tableRes(r.doc, r.tableId, r.user.id));
  });

  // The player withdraws a request the bar has not approved yet.
  app.delete('/api/t/:qr/book', async (c) => {
    const r = await playerAction(c, ({ d, tableId, user, t, logWith }) => {
      const b = L.cancelOwn(d, tableId, user.id, t);
      logWith({ kind: 'request_cancel', bookingId: b.id });
    });
    return c.json(tableRes(r.doc, r.tableId, r.user.id));
  });

  app.post('/api/t/:qr/extend', async (c) => {
    const b = await body<{ minutes?: number }>(c);
    if (!BOOKING_MINUTES.includes(b.minutes as BookingMinutes)) fail('err_bad_request');
    const r = await playerAction(c, ({ d, tableId, user, t, logWith }) => {
      const extended = L.extend(d, tableId, user.id, b.minutes as BookingMinutes, t);
      logWith({ kind: 'extend', bookingId: extended.id, data: { minutes: b.minutes } });
    });
    return c.json(tableRes(r.doc, r.tableId, r.user.id));
  });

  app.post('/api/t/:qr/end', async (c) => {
    const r = await playerAction(c, ({ d, tableId, user, t, logWith }) => {
      const ended = L.endOwn(d, tableId, user.id, t);
      logWith({ kind: 'end', bookingId: ended.id });
    });
    return c.json(tableRes(r.doc, r.tableId, r.user.id));
  });

  app.post('/api/t/:qr/queue', async (c) => {
    const r = await playerAction(c, ({ d, tableId, user, activity, t, logWith }) => {
      const fresh = !d.queue.some((e) => e.tableId === tableId && e.userId === user.id);
      L.joinQueue(d, tableId, user, activity, t, randomUUID());
      if (fresh) logWith({ kind: 'queue_join' });
    });
    await leaveElsewhere(r.user.id, r.doc.id);
    return c.json(tableRes(r.doc, r.tableId, r.user.id));
  });

  app.delete('/api/t/:qr/queue', async (c) => {
    const r = await playerAction(c, ({ d, user, t, logWith }) => {
      if (L.leaveQueue(d, user.id, t)) logWith({ kind: 'queue_leave' });
    });
    return c.json(tableRes(r.doc, r.tableId, r.user.id));
  });

  // { note, data?: base64 JPEG of the damage }
  app.post('/api/t/:qr/report', async (c) => {
    const u = await needActive(c);
    limit(actionLimit(u.id));
    const b = await body<{ note?: string; data?: unknown }>(c);
    if (!isStr(b.note, 1, 1000)) fail('err_bad_request');
    const { doc, tableId } = await tableByQr(c.req.param('qr'), u);
    const running = L.runningBooking(doc, tableId, now());
    if (b.data !== undefined) limit(uploadLimit(u.id));
    const photo = b.data === undefined ? undefined : { locationId: doc.id, data: uploadedImage(b) };
    await withFaultPhoto(photo, (imageId) =>
      log({ kind: 'report', locationId: doc.id, tableId, userId: u.id, by: u.id, bookingId: running?.id, data: { note: b.note!.trim(), ...(imageId ? { imageId } : {}) } }),
    );
    return c.json({ ok: true });
  });
}
