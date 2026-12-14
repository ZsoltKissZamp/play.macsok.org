// Entry point. On Plesk this is bundled into app.js (npm run build:server) and started by
// Phusion Passenger; the built app sits next to it in public/.
//
// Environment:
//   DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD – MySQL/MariaDB (production)
//   DATA_FILE      – without DB_NAME: keep data in this JSON file (development)
//   SESSION_SECRET – signs the login cookies (required in production; long and random)
//   PUBLIC_URL     – default https://play.macsok.org (links in emails and QR codes)
//   ADMIN_EMAILS   – comma-separated: these users administer everything
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, MAIL_FROM – outgoing mail
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET – "Continue with Google" (Google Cloud: OAuth client,
//                    redirect URI <PUBLIC_URL>/api/auth/google/callback); without them it is off
//   PUSH           – 'log': print the notifications' addresses instead of sending them (the tests)
//   PORT           – default 3002 (Passenger sets its own)
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from './app';
import { createMailer } from './mail';
import { memoryStorage, mysqlStorage, type Storage } from './storage';

async function main() {
  const env = process.env;
  let storage: Storage;
  const production = !!env.DB_NAME;
  if (production) {
    storage = await mysqlStorage({
      host: env.DB_HOST ?? 'localhost',
      port: Number(env.DB_PORT ?? 3306),
      database: env.DB_NAME,
      user: env.DB_USER,
      password: env.DB_PASSWORD,
    });
    console.log(`play: MySQL ${env.DB_HOST ?? 'localhost'}/${env.DB_NAME}`);
  } else {
    storage = memoryStorage(env.DATA_FILE);
    console.warn(`play: no DB_NAME, keeping data in ${env.DATA_FILE ?? 'memory'}`);
  }

  let secret = env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    if (production) throw new Error('SESSION_SECRET is missing or too short (at least 16 characters)');
    secret = env.DATA_FILE ? `dev:${env.DATA_FILE}` : randomBytes(32).toString('hex');
  }

  const here = typeof __dirname === 'undefined' ? process.cwd() : __dirname;
  // Written beside app.js by the release (.github/workflows/deploy.yml).
  const versionFile = join(here, 'version.txt');
  const version = existsSync(versionFile) ? readFileSync(versionFile, 'utf8').trim().slice(0, 40) : undefined;

  const app = createApp({
    version,
    storage,
    secret,
    mailer: createMailer(env),
    push: env.PUSH === 'log' ? async (r) => (console.log(`play: push to ${r.url}`), 201) : undefined,
    every: (ms, fn) => void setInterval(fn, ms).unref(),
    publicUrl: (env.PUBLIC_URL ?? (production ? 'https://play.macsok.org' : 'http://localhost:5174')).replace(/\/$/, ''),
    adminEmails: (env.ADMIN_EMAILS ?? '').split(','),
    secureCookies: production && env.COOKIE_SECURE !== '0',
    cronSecret: env.CRON_SECRET && env.CRON_SECRET.length >= 16 ? env.CRON_SECRET : undefined,
    timeZone: env.TIME_ZONE,
    google:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? { clientId: env.GOOGLE_CLIENT_ID.trim(), clientSecret: env.GOOGLE_CLIENT_SECRET.trim() }
        : undefined,
  });

  // The web server normally serves public/ itself; this is the fallback.
  const publicDir = join(here, 'public');
  if (existsSync(join(publicDir, 'index.html'))) {
    const root = relative(process.cwd(), publicDir) || '.';
    // The built files' names change with their content. One that is gone (a page opened before an
    // update asks for it) is "not found", not the start page.
    app.use(
      '/assets/*',
      serveStatic({ root, onFound: (_path, c) => c.header('Cache-Control', 'public, max-age=31536000, immutable') }),
    );
    app.all('/assets/*', (c) => c.text('Not found', 404));
    app.use('/*', serveStatic({ root }));
    app.get('*', serveStatic({ path: join(root, 'index.html') }));
  }

  const port = Number(env.PORT ?? 3002);
  serve({ fetch: app.fetch, port }, () => console.log(`play: listening on ${port}`));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
