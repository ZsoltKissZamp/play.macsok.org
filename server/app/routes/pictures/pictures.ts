// Pictures: serving them, and the profile picture.
import type { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { fail } from '../../../../shared/errors';
import * as L from '../../../../shared/logic';
import type { User } from '../../../../shared/types';
import type { StoredImage } from '../../../storage';
import { body, smallId } from '../../config';
import type { Ctx } from '../../context';

export function picturesRoutes(app: Hono, ctx: Ctx) {
  const { storage, now, uploadLimit, limit, isAdmin, currentUser, needUser, needActive, canSee, barLocations, me, uploadedImage } = ctx;

  /** Profile pictures are for logged-in users; photos follow their location (L.photosShown). */
  async function mayView(u: User | null, img: StoredImage): Promise<boolean> {
    if (img.kind === 'avatar') return !!u && u.status !== 'banned';
    // Feedback pictures: the admins, and who sent them.
    if (img.kind === 'feedback') return !!u && u.status !== 'banned' && (isAdmin(u) || img.ownerId === u.id);
    const doc = await storage.getLocation(img.ownerId);
    // A fault report's photo: the bar that got the report, the admins, and who sent it.
    if (img.kind === 'report') {
      if (!u || !doc || u.status === 'banned') return false;
      if (isAdmin(u) || barLocations(u, [doc]).length) return true;
      const sent = await storage.events({ userId: u.id, locationId: doc.id, kinds: ['report'], limit: 100_000 });
      return sent.some((e) => e.data?.imageId === img.id);
    }
    if (!doc || doc.deletedAt || !canSee(u, doc)) return false;
    const held = doc.photos?.includes(img.id) || doc.tables.some((t) => t.photos?.includes(img.id));
    return !!held && L.photosShown(doc, !!u);
  }

  app.get('/api/img/:id', async (c) => {
    const id = c.req.param('id');
    // ?size=small: for the lists. A photo without a small version comes as it is.
    const small = c.req.query('size') === 'small' ? await storage.getImage(smallId(id)) : null;
    const img = small ?? (await storage.getImage(id));
    const u = await currentUser(c);
    // Seen by whoever sees the photo itself.
    if (!img || !(await mayView(u, { ...img, id }))) return fail('err_not_found', 404);
    // A picture never changes (a new one gets a new id); "private": it may depend on the login.
    c.header('Cache-Control', 'private, max-age=86400');
    c.header('Content-Type', 'image/jpeg');
    c.header('Content-Disposition', 'inline');
    // Opened on its own, an uploaded file runs nothing, whatever it hides (an <img> is not affected).
    c.header('Content-Security-Policy', "default-src 'none'; sandbox");
    return c.body(new Uint8Array(img.data));
  });

  app.post('/api/me/avatar', async (c) => {
    const u = await needActive(c);
    limit(uploadLimit(u.id));
    const data = uploadedImage(await body<{ data?: unknown }>(c));
    const id = randomUUID();
    await storage.putImage({ id, kind: 'avatar', ownerId: u.id, data, createdAt: now() });
    const next = await storage.updateUser(u.id, (x) => ({ ...x, avatarId: id }));
    if (u.avatarId) await storage.deleteImage(u.avatarId);
    return c.json(await me(c, next));
  });

  app.delete('/api/me/avatar', async (c) => {
    const u = await needUser(c);
    const next = await storage.updateUser(u.id, (x) => {
      const y = { ...x };
      delete y.avatarId;
      return y;
    });
    if (u.avatarId) await storage.deleteImage(u.avatarId);
    return c.json(await me(c, next));
  });
}
