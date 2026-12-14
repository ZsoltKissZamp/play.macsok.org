// The built app, where no web server stands in front.
import { join, relative } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Hono } from 'hono';

export function serveBuilt(app: Hono, publicDir: string) {
  const root = relative(process.cwd(), publicDir) || '.';
  // The built files' names change with their content. One that is gone (a page opened before an
  // update asks for it) is "not found", not the start page.
  app.use('/assets/*', async (c, next) => {
    await next();
    if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable');
  });
  app.use('/assets/*', serveStatic({ root }));
  app.all('/assets/*', (c) => c.text('Not found', 404));
  app.use('/*', serveStatic({ root }));
  app.get('*', serveStatic({ path: join(root, 'index.html') }));
}
