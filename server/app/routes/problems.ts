// A page that failed in somebody's browser tells it here (src/app/problem.ts).
import type { Hono } from 'hono';
import { cleanText, codePlaces, pagePattern } from '../../../shared/problems';
import { rateLimiter } from '../../auth';
import { body, isStr, MIN } from '../config';
import type { Ctx } from '../context';

export function problemRoutes(app: Hono, ctx: Ctx) {
  const { keepProblem, limit, ip, now } = ctx;
  const reportLimit = rateLimiter(10, 10 * MIN);

  /** From anybody, logged in or not; who it was is not kept: { text, stack?, page? }. */
  app.post('/api/problems', async (c) => {
    limit(reportLimit(ip(c), now()));
    const b = await body<{ text?: unknown; stack?: unknown; page?: unknown }>(c);
    const text = isStr(b.text, 1, 10_000) ? cleanText(b.text) : '';
    const page = typeof b.page === 'string' ? b.page : '';
    await keepProblem({ where: 'browser', at: pagePattern(page), text: text || '?', code: typeof b.stack === 'string' ? codePlaces(b.stack) : undefined });
    return c.json({ ok: true });
  });
}
