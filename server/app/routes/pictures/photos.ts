// A location's and its tables' photos.
import type { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { fail } from '../../../../shared/errors';
import * as L from '../../../../shared/logic';
import { type Id, type LocationDoc, MAX_LOCATION_PHOTOS, MAX_TABLE_PHOTOS } from '../../../../shared/types';
import { body, isStr } from '../../config';
import type { Ctx } from '../../context';

export function photosRoutes(app: Hono, ctx: Ctx) {
  const { storage, now, uploadLimit, limit, log, loadDoc, update, needStaff, uploadedImage } = ctx;

  async function photosRes(doc: LocationDoc, u: Id) {
    return { location: L.locationView(doc, now(), u, true), serverNow: now() };
  }

  app.get('/api/locations/:id/photos', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    const staff = await needStaff(c, doc);
    return c.json(await photosRes(doc, staff.by));
  });

  app.post('/api/locations/:id/photos', async (c) => {
    const doc0 = await loadDoc(c.req.param('id'));
    const staff = await needStaff(c, doc0);
    limit(uploadLimit(staff.by));
    const b = await body<{ data?: unknown; tableId?: string }>(c);
    const tableId = isStr(b.tableId, 1, 64) ? b.tableId : undefined;
    const data = uploadedImage(b);
    const id = randomUUID();
    await storage.putImage({ id, kind: tableId ? 'table' : 'location', ownerId: doc0.id, data, createdAt: now() });
    try {
      const { doc } = await update(doc0.id, (d) => {
        const list = tableId ? (L.tableOf(d, tableId).photos ??= []) : (d.photos ??= []);
        if (list.length >= (tableId ? MAX_TABLE_PHOTOS : MAX_LOCATION_PHOTOS)) fail('err_too_many_photos');
        list.push(id);
      });
      await log({ kind: 'photo', locationId: doc.id, tableId, by: staff.by, data: { action: 'add', imageId: id } });
      return c.json(await photosRes(doc, staff.by));
    } catch (e) {
      await storage.deleteImage(id);
      throw e;
    }
  });

  // { photosPublic } or { cover: <image id> } (moves it first in its list).
  app.patch('/api/locations/:id/photos', async (c) => {
    const doc0 = await loadDoc(c.req.param('id'));
    const staff = await needStaff(c, doc0);
    const b = await body<{ photosPublic?: unknown; cover?: unknown }>(c);
    if (b.photosPublic !== undefined && typeof b.photosPublic !== 'boolean') fail('err_bad_request');
    const cover = isStr(b.cover, 1, 64) ? b.cover : undefined;
    const { doc } = await update(doc0.id, (d) => {
      if (typeof b.photosPublic === 'boolean') d.photosPublic = b.photosPublic;
      if (cover) {
        const list = [d.photos ?? [], ...d.tables.map((t) => t.photos ?? [])].find((l) => l.includes(cover));
        if (!list) fail('err_not_found', 404);
        list!.splice(list!.indexOf(cover), 1);
        list!.unshift(cover);
      }
    });
    if (typeof b.photosPublic === 'boolean')
      await log({ kind: 'photo', locationId: doc.id, by: staff.by, data: { action: b.photosPublic ? 'public' : 'members' } });
    return c.json(await photosRes(doc, staff.by));
  });

  app.delete('/api/locations/:id/photos/:img', async (c) => {
    const doc0 = await loadDoc(c.req.param('id'));
    const staff = await needStaff(c, doc0);
    const id = c.req.param('img');
    const { doc, result: tableId } = await update(doc0.id, (d) => {
      if (d.photos?.includes(id)) {
        d.photos = d.photos.filter((x) => x !== id);
        return undefined;
      }
      const t = d.tables.find((x) => x.photos?.includes(id));
      if (!t) return fail('err_not_found', 404);
      t.photos = t.photos!.filter((x) => x !== id);
      return t.id;
    });
    await storage.deleteImage(id);
    await log({ kind: 'photo', locationId: doc.id, tableId, by: staff.by, data: { action: 'remove', imageId: id } });
    return c.json(await photosRes(doc, staff.by));
  });
}
