// The hourly round (context/chores.ts) asked from outside, with the CRON_SECRET in the Authorization
// header: an address would be written into the logs of the web server.
import type { Hono } from 'hono';
import { fail } from '../../../shared/errors';
import { sameSecret } from '../../auth';
import type { Ctx } from '../context';

export function cronRoutes(app: Hono, ctx: Ctx) {
  const { cfg, doChores } = ctx;

  app.get('/api/cron', async (c) => {
    const sent = c.req.header('authorization') ?? '';
    if (!cfg.cronSecret || !sameSecret(sent, `Bearer ${cfg.cronSecret}`)) return fail('err_not_found', 404);
    return c.json({ ok: true, ...(await doChores()) });
  });
}
