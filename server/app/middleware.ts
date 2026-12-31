// Before and after every request: body sizes, security headers, what is due, errors.
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { matchedRoutes } from 'hono/route';
import { Fail } from '../../shared/errors';
import { MAX_FEEDBACK_IMAGES, MAX_IMAGE_BYTES, MAX_SMALL_IMAGE_BYTES } from '../../shared/types';
import type { Ctx } from './context';

const gzipAsync = promisify(gzip);

/** Shorter answers are sent as they are. */
const GZIP_FROM = 1024;

export function middleware(app: Hono, ctx: Ctx) {
  const { catchUp, pushDue, inBackground } = ctx;

  // Pictures come as base64 in JSON (a third bigger than the bytes); everything else is small.
  const smallBody = bodyLimit({ maxSize: 64 * 1024 });

  // One picture, with its small version or a few lines of text.
  const imageBody = bodyLimit({ maxSize: Math.ceil(((MAX_IMAGE_BYTES + MAX_SMALL_IMAGE_BYTES) * 4) / 3) + 8192 });

  // Feedback may bring a few pictures at once.
  const feedbackBody = bodyLimit({ maxSize: MAX_FEEDBACK_IMAGES * (Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 64) + 64 * 1024 });

  const UPLOADS = /^\/api\/(me\/avatar|locations\/[^/]+\/photos(\/[^/]+\/small)?|t\/[^/]+\/(report|book))$/;

  app.use('/api/*', (c, next) =>
    (c.req.method === 'POST' && UPLOADS.test(c.req.path) ? imageBody : c.req.method === 'POST' && c.req.path === '/api/feedback' ? feedbackBody : smallBody)(c, next),
  );

  // Cookies are SameSite=Lax, and every change needs a JSON body, which a form on another
  // site cannot send: together that keeps other sites from acting for the user. The one form
  // taken is Google's answer, which only passes code and state on (see the Google section).
  // The same security headers as public/.htaccess, for what this server answers itself (the API,
  // and the built app where no web server stands in front).
  app.use('*', async (c, next) => {
    await next();
    c.header('Strict-Transport-Security', 'max-age=15552000');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
    c.header('Cross-Origin-Opener-Policy', 'same-origin');
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
    if (!c.res.headers.has('Content-Security-Policy'))
      c.header(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; " +
          "manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      );
    c.header('X-Content-Type-Options', 'nosniff');
  });

  // The web server packs the files of public/, not these answers: a big tournament is five times smaller.
  app.use('/api/*', async (c, next) => {
    await next();
    if (!c.res.headers.get('Content-Type')?.includes('json')) return;
    c.header('Vary', 'Accept-Encoding', { append: true });
    // Pages that ask again and again say which answer they have: the same one is not sent again, only
    // the time (src/api). The clock alone does not make an answer another one.
    if (c.req.method === 'GET' && c.res.status === 200) {
      const text = await c.res.text();
      const tag = `W/"${createHash('sha1').update(text.replace(/"serverNow":\d+/g, '')).digest('base64url')}"`;
      const same = c.req.header('if-none-match') === tag;
      c.res = new Response(same ? null : text, { status: same ? 304 : 200, headers: c.res.headers });
      c.res.headers.delete('Content-Length');
      c.res.headers.set('ETag', tag);
      c.res.headers.set('Server-Now', String(ctx.now()));
      if (same) return c.res.headers.delete('Content-Type');
    }
    if (!/\bgzip\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/i.test(c.req.header('accept-encoding') ?? '')) return;
    const plain = Buffer.from(await c.res.arrayBuffer());
    const big = plain.length >= GZIP_FROM;
    c.res = new Response(big ? await gzipAsync(plain) : plain, { status: c.res.status, headers: c.res.headers });
    c.res.headers.delete('Content-Length');
    if (big) c.res.headers.set('Content-Encoding', 'gzip');
  });

  app.use('/api/*', async (c, next) => {
    const caughtUp = catchUp();
    // The health check does not wait for it: without the database it would not answer in time.
    if (c.req.path !== '/api/health') await caughtUp;
    await next();
    // After the change this request made (the bar ended a booking: the next one's turn).
    inBackground(pushDue(c.req.method !== 'GET'));
  });

  app.use('/api/*', async (c, next) => {
    const googleForm = c.req.method === 'POST' && c.req.path === '/api/auth/google/callback';
    // GET and HEAD read; every change needs a JSON body.
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && !googleForm && !(c.req.header('content-type') ?? '').includes('application/json'))
      return c.json({ error: 'err_bad_request' }, 415);
    c.header('Cache-Control', 'no-store');
    // Answers are what their Content-Type says: browsers must not guess (an upload posing as HTML).
    c.header('X-Content-Type-Options', 'nosniff');
    await next();
  });

  app.onError((err, c) => {
    // Hono's own refusals (a body over the limit: 413) keep their status; not a server error.
    if (err instanceof HTTPException) return c.json({ error: 'err_bad_request' }, err.status);
    if (err instanceof Fail) return c.json({ error: err.key, ...(err.params ? { params: err.params } : {}) }, err.status as 400);
    // The endpoint's pattern: the address itself may have a table's or an invitation's key in it.
    ctx.failed(`${c.req.method} ${matchedRoutes(c).at(-1)?.path ?? '?'}`, err);
    return c.json({ error: 'err_server' }, 500);
  });
}
