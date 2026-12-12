// Feedback from the users, and the admins' list of it.
import type { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import type { AdminFeedbackView } from '../../../../shared/api';
import { fail } from '../../../../shared/errors';
import {
  type Feedback,
  FEEDBACK_KINDS,
  FEEDBACK_PER_DAY,
  type FeedbackKind,
  type Id,
  MAX_FEEDBACK_IMAGES,
  MAX_FEEDBACK_TEXT,
  type User,
} from '../../../../shared/types';
import { feedbackMailText } from '../../../mail';
import { body, DAY } from '../../config';
import type { Ctx } from '../../context';

export function feedbackRoutes(app: Hono, ctx: Ctx) {
  const { cfg, storage, mailer, now, admins, uploadLimit, limit, needUser, needAdmin, uploadedImage, dropFeedback } = ctx;

  /**
   * A logged-in user sends feedback: { kind, text, images?: base64 JPEG[], page?, device? }.
   * Only the admins see it. Banned users may write too (to object, say).
   */
  app.post('/api/feedback', async (c) => {
    const u = await needUser(c);
    limit(uploadLimit(`feedback:${u.id}`));
    const b = await body<{ kind?: unknown; text?: unknown; images?: unknown; page?: unknown; device?: unknown }>(c);
    const kind = FEEDBACK_KINDS.includes(b.kind as FeedbackKind) ? (b.kind as FeedbackKind) : 'other';
    const text = typeof b.text === 'string' ? b.text.trim() : '';
    if (text.length < 3 || text.length > MAX_FEEDBACK_TEXT) fail('err_feedback_text');
    const images = b.images === undefined ? [] : b.images;
    if (!Array.isArray(images) || images.length > MAX_FEEDBACK_IMAGES) fail('err_bad_image');
    const t = now();
    const recent = await storage.listFeedback({ userId: u.id, limit: FEEDBACK_PER_DAY });
    if (recent.filter((f) => f.createdAt > t - DAY).length >= FEEDBACK_PER_DAY) fail('err_too_many_feedback', 429);
    const datas = (images as unknown[]).map((data) => uploadedImage({ data })); // all checked before any is kept
    const short = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined);
    const f: Feedback = { id: randomUUID(), userId: u.id, kind, text, imageIds: [], page: short(b.page, 200), device: short(b.device, 300), createdAt: t };
    for (const data of datas) {
      const id = randomUUID();
      await storage.putImage({ id, kind: 'feedback', ownerId: u.id, data, createdAt: t });
      f.imageIds.push(id);
    }
    await storage.createFeedback(f);
    // The admins (ADMIN_EMAILS) get it by email; a reply goes to the sender.
    const m = feedbackMailText({ ...f, images: f.imageIds.length }, u, `${cfg.publicUrl}/#/admin?tab=feedback`);
    for (const to of admins) {
      try {
        await mailer({ to, replyTo: u.email, ...m });
      } catch (e) {
        console.error('play: mail failed', e);
      }
    }
    return c.json({ ok: true });
  });

  app.get('/api/admin/feedback', async (c) => {
    await needAdmin(c);
    const list = await storage.listFeedback({ limit: 300 });
    const users = new Map<Id, User | null>();
    for (const f of list) if (!users.has(f.userId)) users.set(f.userId, await storage.getUser(f.userId));
    const out: AdminFeedbackView[] = list.map((f) => {
      const x = users.get(f.userId);
      return {
        id: f.id,
        kind: f.kind,
        text: f.text,
        imageIds: f.imageIds,
        page: f.page,
        device: f.device,
        createdAt: f.createdAt,
        doneAt: f.doneAt,
        user: x ? { id: x.id, name: x.name, email: x.email, avatarId: x.avatarId } : null,
      };
    });
    return c.json(out);
  });

  /** { done: boolean }: an admin dealt with it (or opens it again). */
  app.patch('/api/admin/feedback/:id', async (c) => {
    await needAdmin(c);
    const b = await body<{ done?: unknown }>(c);
    if (typeof b.done !== 'boolean') fail('err_bad_request');
    const t = now();
    const next = await storage.updateFeedback(c.req.param('id'), (f) => {
      const y = { ...f };
      if (b.done) y.doneAt = t;
      else delete y.doneAt;
      return y;
    });
    if (!next) fail('err_not_found', 404);
    return c.json({ ok: true });
  });

  app.delete('/api/admin/feedback/:id', async (c) => {
    await needAdmin(c);
    const f = (await storage.listFeedback({ limit: 100_000 })).find((x) => x.id === c.req.param('id'));
    if (!f) fail('err_not_found', 404);
    await dropFeedback(f!);
    return c.json({ ok: true });
  });
}
