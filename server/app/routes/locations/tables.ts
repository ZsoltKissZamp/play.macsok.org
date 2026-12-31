// The table page: asking for it, more time, giving it back, the queue, reporting a fault.
import type { Hono } from 'hono';
import { randomInt, randomUUID } from 'node:crypto';
import { fail } from '../../../../shared/errors';
import { featureOn } from '../../../../shared/location/features';
import * as L from '../../../../shared/logic';
import { BOOKING_MINUTES, type BookingMinutes, GAME_FORMATS, type GameFormat } from '../../../../shared/types';
import { newKey } from '../../../auth';
import { body, isStr } from '../../config';
import type { Ctx } from '../../context';

export function tablesRoutes(app: Hono, ctx: Ctx) {
  const { storage, now, actionLimit, uploadLimit, uploadedImage, limit, log, currentUser, needActive, tableByQr, tableRes, playerAction, leaveElsewhere, noteVisit } = ctx;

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
    const photo = b.data === undefined || b.conditionOk ? undefined : uploadedImage(b);
    const photoId = photo && randomUUID();
    const req: L.BookRequest = {
      minutes: b.minutes as BookingMinutes,
      conditionOk: b.conditionOk!,
      conditionNote: note,
      token: newKey(16),
      newCode: () => String(randomInt(10_000)).padStart(4, '0'),
      ...(b.game ? { game: b.game as GameFormat } : {}),
    };
    const r = await playerAction(c, ({ d, tableId, user, activity, t, logWith }) => {
      // Switched off while the page was open: the booking goes without the photo.
      const conditionImageId = photoId && featureOn(d, 'faultPhoto') ? photoId : undefined;
      if (conditionImageId) limit(uploadLimit(user.id));
      const booked = L.book(d, tableId, user, activity, { ...req, conditionImageId }, t, randomUUID());
      logWith({ kind: 'request', bookingId: booked.id, data: { minutes: b.minutes, conditionOk: b.conditionOk, ...(b.game ? { game: b.game } : {}) } });
      if (!b.conditionOk || note)
        logWith({ kind: 'report', bookingId: booked.id, data: { note: note ?? '', atBooking: true, ...(conditionImageId ? { imageId: conditionImageId } : {}) } });
      return booked;
    });
    await leaveElsewhere(r.user.id, r.doc.id);
    const imageId = r.result.conditionImageId;
    if (photo && imageId) await storage.putImage({ id: imageId, kind: 'report', ownerId: r.doc.id, data: photo, createdAt: now() });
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
    let imageId: string | undefined;
    if (b.data !== undefined) {
      limit(uploadLimit(u.id));
      const data = uploadedImage(b);
      imageId = randomUUID();
      await storage.putImage({ id: imageId, kind: 'report', ownerId: doc.id, data, createdAt: now() });
    }
    await log({ kind: 'report', locationId: doc.id, tableId, userId: u.id, by: u.id, bookingId: running?.id, data: { note: b.note!.trim(), ...(imageId ? { imageId } : {}) } });
    return c.json({ ok: true });
  });
}
