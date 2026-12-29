// After a release (deploy.yml): is this build what the live site serves? Only reads. It waits until
// Plesk has pulled it. By hand: node tests/live.mjs <folder of the deploy branch> [address]
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const [dir, site = 'https://play.macsok.org'] = process.argv.slice(2);
if (!dir) {
  console.error('live: which folder? node tests/live.mjs <folder> [address]');
  process.exit(1);
}
const WAIT_MIN = Number(process.env.LIVE_WAIT_MIN ?? 15);
const get = (path, init = {}) => fetch(site + path, { redirect: 'manual', signal: AbortSignal.timeout(20_000), ...init });
const sha = (x) => createHash('sha1').update(x).digest('hex');
const problems = [];
const check = async (what, fn) => {
  let why = '';
  // Once more after a moment: one lost connection is not a bad release.
  for (let i = 0; i < 3; i++) {
    why = await fn().then((x) => x || '', (e) => String(e));
    if (!why) return;
    await new Promise((r) => setTimeout(r, 3000));
  }
  problems.push(`${what}: ${why}`);
};

const version = readFileSync(join(dir, 'version.txt'), 'utf8').trim();
const until = Date.now() + WAIT_MIN * 60_000;
for (;;) {
  const seen = await get('/api/health').then((r) => r.json()).then((r) => r.version, (e) => String(e));
  if (seen === version) break;
  if (Date.now() > until) {
    console.error(`live: after ${WAIT_MIN} minutes still ${seen}, not ${version}. Pulled in Plesk, and the app restarted there?`);
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 10_000));
}
console.log(`live: ${version} is running`);

const root = join(dir, 'public');
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && f.name !== '.htaccess')
  .map((f) => relative(root, join(f.parentPath, f.name)));
for (const f of files)
  await check(f, async () => {
    const r = await get(`/${f}`);
    if (r.status !== 200) return r.status;
    return sha(Buffer.from(await r.arrayBuffer())) === sha(readFileSync(join(root, f))) ? '' : 'not the same file';
  });
const status = (path, want, init) => check(path, async () => ((s) => (s === want ? '' : `${s}, not ${want}`))((await get(path, init)).status));
await check('/api/health', async () => ((r) => (r.ok ? '' : `${r.status}, the database does not answer`))(await get('/api/health')));
await status('/', 200);
await status('/api/me', 200);
await status('/api/locations', 200);
await status('/api/cron', 404);
for (const p of ['users', 'signups', 'locations', 'feedback']) await status(`/api/admin/${p}`, 401);

for (const p of problems) console.error(`live: ${p}`);
console.log(`live: ${files.length} files and 9 addresses looked at, ${problems.length} wrong`);
process.exit(problems.length ? 1 : 0);
