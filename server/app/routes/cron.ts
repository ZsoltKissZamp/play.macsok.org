// The hourly round (context/chores.ts) asked from outside, with the CRON_SECRET.
import type { Hono } from 'hono';
import { fail } from '../../../shared/errors';
import type { Ctx } from '../context';

export function cronRoutes(app: Hono, ctx: Ctx) {
  const { cfg, doChores } = ctx;

  app.get('/api/cron', async (c) => {
    if (!cfg.cronSecret || c.req.query('key') !== cfg.cronSecret) return fail('err_not_found', 404);
    return c.json({ ok: true, ...(await doChores()) });
  });
}
