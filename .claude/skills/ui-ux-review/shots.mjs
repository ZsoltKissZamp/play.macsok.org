// Képek az app oldalairól egy eldobható szerverről, a seed adataival (tests/e2e/server.mjs).
// A fejlesztői szerverhez és a server-data.json fájlhoz nem ér. Előtte kell: npm run build && npm run build:server
//   npx tsx .claude/skills/ui-ux-review/shots.mjs [--who guest|jatekos|pult|admin|user] [--width 390] [--theme light] [--lang hu] [--out mappa] <útvonal>…
//   például: npx tsx .claude/skills/ui-ux-review/shots.mjs --who jatekos --theme dark --lang de / /profile
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { TERMS_VERSION } from '../../../shared/account/legal';

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    who: { type: 'string', default: 'guest' },
    width: { type: 'string', default: '390' },
    theme: { type: 'string', default: 'light' },
    lang: { type: 'string', default: 'hu' },
    out: { type: 'string' },
  },
});
const paths = positionals.length ? positionals : ['/'];
const root = fileURLToPath(new URL('../../../', import.meta.url));
const out = o.out ? resolve(o.out) : mkdtempSync(join(tmpdir(), 'play-kepek-'));
mkdirSync(out, { recursive: true });
const port = process.env.PORT ?? '3978';
const base = `http://localhost:${port}`;

const server = spawn(process.execPath, ['tests/e2e/server.mjs'], { cwd: root, env: { ...process.env, PORT: port }, stdio: ['ignore', 'pipe', 'inherit'] });
const stop = () => server.kill('SIGTERM');
process.on('SIGINT', stop);
let browser;
try {
  await new Promise((ready, failed) => {
    server.stdout.on('data', (x) => /listening on \d+/.test(String(x)) && ready());
    server.on('exit', () => failed(new Error('a szerver nem indult el (van build? szabad a port?)')));
    setTimeout(() => failed(new Error('a szerver 20 mp alatt nem indult el')), 20_000).unref();
  });
  browser = await chromium.launch();
  const context = await browser.newContext({ baseURL: base, locale: 'hu-HU', timezoneId: 'Europe/Budapest', viewport: { width: Number(o.width), height: 850 }, deviceScaleFactor: 2 });
  await context.addInitScript(
    ([theme, lang]) => {
      localStorage.setItem('play_theme', theme);
      localStorage.setItem('play-lang', lang);
      localStorage.setItem('play_notice', '99');
    },
    [o.theme, o.lang],
  );
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('response', (r) => r.status() >= 500 && problems.push(`${r.status()} ${r.url()}`));
  if (o.who !== 'guest') {
    for (const [path, data] of [
      ['/api/auth/login', { email: `${o.who}@example.com`, password: 'jelszo123' }],
      ['/api/terms/accept', { version: TERMS_VERSION, ageOk: true }],
    ]) {
      const r = await page.request.post(path, { data });
      if (!r.ok()) throw new Error(`${path}: ${r.status()}`);
    }
  }
  for (const path of paths) {
    await page.goto('/#/rules');
    await page.goto(`/#${path}`);
    await page.locator('main').locator('h1, h2').first().waitFor();
    await page.locator('main .loading').first().waitFor({ state: 'detached' });
    const file = join(out, `${o.who}-${o.lang}-${o.theme}-${o.width}${path.replace(/[^a-z0-9]+/gi, '_')}.png`);
    await page.screenshot({ path: file, fullPage: true, animations: 'disabled' });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    console.log(`${path}  ${file}${wide > 0 ? `  SZÉLESEBB a képernyőnél ${wide} képponttal` : ''}`);
  }
  if (problems.length) console.log(`Hibák az oldalakon:\n${problems.join('\n')}`);
} catch (e) {
  console.error('shots:', e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  stop();
}
