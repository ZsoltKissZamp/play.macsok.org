// A location's and its tables' photos.
import type { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { fail } from '../../../../shared/errors';
import * as L from '../../../../shared/logic';
import { type Id, type LocationDoc, MAX_LOCATION_PHOTOS, MAX_TABLE_PHOTOS } from '../../../../shared/types';
import { body, isStr, smallId } from '../../config';
import type { Ctx } from '../../context';

export function photosRoutes(app: Hono, ctx: Ctx) {
  const { storage, now, uploadLimit, limit, log, loadDoc, update, needStaff, actionLimit, uploadedImage, uploadedSmall } = ctx;

  async function photosRes(doc: LocationDoc, u: Id) {
    const stored = new Set(await storage.imageIds(doc.id));
    const photos = [...(doc.photos ?? []), ...doc.tables.flatMap((t) => t.photos ?? [])];
    return {
      location: L.locationView(doc, now(), u, true),
      // Uploaded before small versions were made: the page makes them.
      noSmall: photos.filter((id) => stored.has(id) && !stored.has(smallId(id))),
      serverNow: now(),
    };
  }

  async function dropPhoto(id: Id) {
    await storage.deleteImage(id);
    await storage.deleteImage(smallId(id));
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
    const b = await body<{ data?: unknown; small?: unknown; tableId?: string }>(c);
    const tableId = isStr(b.tableId, 1, 64) ? b.tableId : undefined;
    const data = uploadedImage(b);
    const small = b.small === undefined ? null : uploadedSmall(b.small);
    const id = randomUUID();
    const img = { kind: tableId ? ('table' as const) : ('location' as const), ownerId: doc0.id, createdAt: now() };
    await storage.putImage({ ...img, id, data });
    if (small) await storage.putImage({ ...img, id: smallId(id), data: small });
    try {
      const { doc } = await update(doc0.id, (d) => {
        const list = tableId ? (L.tableOf(d, tableId).photos ??= []) : (d.photos ??= []);
        if (list.length >= (tableId ? MAX_TABLE_PHOTOS : MAX_LOCATION_PHOTOS)) fail('err_too_many_photos');
        list.push(id);
      });
      await log({ kind: 'photo', locationId: doc.id, tableId, by: staff.by, data: { action: 'add', imageId: id } });
      return c.json(await photosRes(doc, staff.by));
    } catch (e) {
      await dropPhoto(id);
      throw e;
    }
  });

  // The small version of a photo that has none yet: { data }.
  app.post('/api/locations/:id/photos/:img/small', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    const staff = await needStaff(c, doc);
    limit(actionLimit(staff.by));
    const id = c.req.param('img');
    const table = doc.tables.some((t) => t.photos?.includes(id));
    if (!table && !doc.photos?.includes(id)) fail('err_not_found', 404);
    const data = uploadedSmall((await body<{ data?: unknown }>(c)).data);
    if (!(await storage.getImage(smallId(id))))
      await storage.putImage({ id: smallId(id), kind: table ? 'table' : 'location', ownerId: doc.id, data, createdAt: now() });
    return c.json({ ok: true });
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
    await dropPhoto(id);
    await log({ kind: 'photo', locationId: doc.id, tableId, by: staff.by, data: { action: 'remove', imageId: id } });
    return c.json(await photosRes(doc, staff.by));
  });
}
