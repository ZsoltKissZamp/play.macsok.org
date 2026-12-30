// The server for the browser tests: the built app, as it is released (app.js next to public/),
// in a temporary folder with freshly seeded data. Started by playwright.config.ts.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// npm run coverage:e2e has its own.
const dist = process.env.E2E_DIST ?? 'dist';
if (!existsSync(join(dist, 'index.html')) || !existsSync('dist-server/app.js')) {
  console.error('e2e: no built app. Run "npm run e2e", or npm run build and npm run build:server first.');
  process.exit(1);
}

const port = process.env.PORT ?? '3977';
// What the server says, the emails too: without a mail server it prints them (fixtures.ts, mailTo).
const log = join(tmpdir(), `play-e2e-${port}.log`);
writeFileSync(log, '');
const dir = mkdtempSync(join(tmpdir(), 'play-e2e-'));
const clean = () => rmSync(dir, { recursive: true, force: true });
const data = join(dir, 'data.json');

cpSync(dist, join(dir, 'public'), { recursive: true });
// .cjs: no package.json next to it here that says what kind of module it is.
cpSync('dist-server/app.js', join(dir, 'app.cjs'));
const seed = spawnSync(process.execPath, ['--import', 'tsx', 'server/seed.ts'], {
  env: { ...process.env, DATA_FILE: data, APP_URL: `http://localhost:${port}` },
  stdio: ['ignore', 'ignore', 'inherit'],
});
if (seed.status !== 0) {
  clean();
  process.exit(1);
}

// Only what it needs: a database or mail server set in this shell must not be used.
const app = spawn(process.execPath, ['app.cjs'], {
  cwd: dir,
  env: {
    PATH: process.env.PATH,
    PUSH: 'log',
    PORT: port,
    DATA_FILE: data,
    PUBLIC_URL: `http://localhost:${port}`,
    ADMIN_EMAILS: 'admin@example.com',
    // The browsers' own (playwright.config.ts): the tests read the times as they are.
    TIME_ZONE: 'Europe/Budapest',
  },
  stdio: ['inherit', 'pipe', 'inherit'],
});
app.stdout.on('data', (x) => {
  appendFileSync(log, x);
  // The mails only there.
  if (!String(x).startsWith('play: mail to')) process.stdout.write(x);
});
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => app.kill());
app.on('exit', (code) => {
  clean();
  rmSync(log, { force: true });
  process.exit(code ?? 0);
});
