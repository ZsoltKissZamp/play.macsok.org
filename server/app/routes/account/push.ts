// The user's devices that get notifications.
import type { Hono } from 'hono';
import { fail } from '../../../../shared/errors';
import { MAX_PUSH_DEVICES, type PushDevice } from '../../../../shared/types';
import { arePushKeys, isPushEndpoint } from '../../../push';
import { body, isStr } from '../../config';
import type { Ctx } from '../../context';

export function pushRoutes(app: Hono, ctx: Ctx) {
  const { storage, inBackground, now, actionLimit, limit, needUser, needActive, pushKey, pushText, sendTo } = ctx;

  /** The key a browser signs up with. */
  app.get('/api/push/key', (c) => c.json({ key: pushKey }));

  /** A browser's subscription: { endpoint, keys: { p256dh, auth } }. A new one is greeted at once. */
  app.post('/api/me/push', async (c) => {
    const u = await needActive(c);
    limit(actionLimit(u.id));
    const b = await body<{ endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }>(c);
    const { p256dh, auth } = b.keys ?? {};
    if (!isStr(b.endpoint, 1, 1000) || !isStr(p256dh, 1, 100) || !isStr(auth, 1, 40)) return fail('err_bad_request');
    if (!isPushEndpoint(b.endpoint) || !arePushKeys(p256dh, auth)) return fail('err_bad_request');
    const d: PushDevice = { endpoint: b.endpoint, p256dh, auth, session: u.sessionVersion, at: now() };
    const had = u.pushDevices?.some((x) => x.endpoint === d.endpoint && x.p256dh === d.p256dh && x.auth === d.auth && x.session === d.session);
    if (had) return c.json({ ok: true });
    // The oldest goes when there are too many.
    const next = await storage.updateUser(u.id, (x) => ({
      ...x,
      pushDevices: [...(x.pushDevices ?? []).filter((y) => y.endpoint !== d.endpoint), d].slice(-MAX_PUSH_DEVICES),
    }));
    inBackground(sendTo(next ?? u, d, { ...pushText(u, 'on'), url: '/', tag: 'on' }, 600));
    return c.json({ ok: true });
  });

  app.delete('/api/me/push', async (c) => {
    const u = await needUser(c);
    const b = await body<{ endpoint?: unknown }>(c);
    await storage.updateUser(u.id, (x) => ({ ...x, pushDevices: x.pushDevices?.filter((y) => y.endpoint !== b.endpoint) }));
    return c.json({ ok: true });
  });
}
