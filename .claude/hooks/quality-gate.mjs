// A munka lezárásának ellenőrzése, két eseményre:
//   start – SessionStart: megjegyzi, milyen volt a kód a munkamenet elején.
//   stop  – Stop: ha a kód azóta változott, lefuttatja a típusellenőrzést és az érintett vitest-teszteket.
// Hibánál visszaküldi Claude-ot javítani, kérésenként legfeljebb MAX_BLOCKS alkalommal, és ugyanarra a kódra
// csak egyszer: végtelen ciklus nem lehet belőle. A hook saját hibája nem tart fel senkit.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { answer, git, readInput, rootOf } from './lib.mjs';

const MAX_BLOCKS = 2;
const TEST_TIMEOUT = 90_000;
const DAY = 24 * 60 * 60_000;
/** Ami a fordítást vagy a teszteket befolyásolja. */
const CODE = /^((src|server|shared|tests|public)\/|index\.html$|package(-lock)?\.json$|tsconfig\.json$|(vite|playwright)\.config\.ts$)/;

const input = readInput();
const root = rootOf(input);
const sha = (x) => createHash('sha1').update(x).digest('hex');
const dir = join(tmpdir(), `claude-play-macsok-${process.getuid?.() ?? 'user'}`);
const file = join(dir, `${sha(`${root} ${input.session_id}`)}.json`);
const head = () => git(root, 'rev-parse', 'HEAD').trim();

/** A kódfájlok, amelyek a kiinduló commithoz képest mások, és a tartalmuk lenyomata (a commitolt változás is ide tartozik). */
function snapshot(base) {
  const names = [...git(root, 'diff', '--name-only', '--no-renames', '-z', base).split('\0'), ...git(root, 'ls-files', '--others', '--exclude-standard', '-z').split('\0')];
  const files = {};
  for (const f of names) if (f && CODE.test(f)) files[f] = existsSync(join(root, f)) ? sha(readFileSync(join(root, f))) : 'törölve';
  return files;
}

const save = (state) => {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(file, JSON.stringify(state));
};
const load = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);

/** Az ellenőrzött állapotok közül a régiek (csak a saját mappából, csak a saját nevűek). */
function clearOld() {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) if (/^[0-9a-f]{40}(-tests)?\.json$/.test(f) && statSync(join(dir, f)).mtimeMs < Date.now() - 7 * DAY) rmSync(join(dir, f), { force: true });
}

/** Mit kell futtatni ezekhez a fájlokhoz. null: semmit; üres lista: mindent. Ugyanez a térkép a regression-check skillben. */
function testsFor(changed) {
  const run = new Set();
  for (const f of changed) {
    if (/^tests\/e2e\/|^playwright\.config/.test(f)) continue;
    if (/^(src|public)\/|^index\.html$/.test(f)) run.add('tests/ui');
    else if (/^tests\/.*\.test\.ts$/.test(f)) existsSync(join(root, f)) && run.add(f);
    else return []; // shared, server, a tesztek közös segédei, beállítások: minden
  }
  return run.size ? [...run] : null;
}

const exec = (args, timeout) =>
  new Promise((done) => {
    const p = spawn(process.execPath, args, { cwd: root, timeout, env: { ...process.env, NO_COLOR: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (x) => (out += x));
    p.stderr.on('data', (x) => (out += x));
    p.on('error', () => done({ code: null, out }));
    p.on('close', (code) => done({ code, out }));
  });

async function typecheck() {
  const { code, out } = await exec([join(root, 'node_modules/typescript/bin/tsc'), '-p', '.', '--noEmit', '--pretty', 'false'], 60_000);
  if (code === 0) return { ok: true, text: 'típusok rendben' };
  const errors = out.split('\n').filter((l) => /error TS\d+/.test(l));
  if (!errors.length) return { ok: true, text: 'a típusellenőrzés nem futott le' };
  return { ok: false, text: `Típushibák (npm run typecheck), összesen ${errors.length}:\n${errors.slice(0, 10).join('\n')}` };
}

async function tests(which) {
  if (!which) return { ok: true, text: 'vitest-teszt nem érintett' };
  const report = file.replace('.json', '-tests.json');
  rmSync(report, { force: true });
  await exec([join(root, 'node_modules/vitest/vitest.mjs'), 'run', ...which, '--reporter=json', `--outputFile=${report}`], TEST_TIMEOUT);
  // Nem készült el az időkorlátig, vagy el sem indult: ezt mondjuk, de nem állítjuk, hogy hibás.
  if (!existsSync(report)) return { ok: true, text: 'a tesztek nem futottak végig, futtasd kézzel: npm test' };
  const r = JSON.parse(readFileSync(report, 'utf8'));
  rmSync(report, { force: true });
  if (r.success) return { ok: true, text: `${r.numPassedTests} teszt sikeres` };
  const failed = r.testResults.flatMap((t) => {
    const name = t.name.replaceAll('\\', '/').split('/tests/').pop();
    const bad = t.assertionResults.filter((a) => a.status === 'failed').map((a) => `tests/${name}: ${a.fullName} – ${(a.failureMessages[0] ?? '').split('\n')[0].slice(0, 300)}`);
    return bad.length || t.status !== 'failed' ? bad : [`tests/${name}: ${(t.message ?? 'nem indult el').split('\n')[0].slice(0, 300)}`];
  });
  return { ok: false, text: `Elbukott tesztek (${which.length ? `npx vitest run ${which.join(' ')}` : 'npm test'}), összesen ${failed.length}:\n${failed.slice(0, 10).join('\n')}` };
}

/** Amit ez a hook nem futtat, mert lassú vagy Docker kell hozzá. */
function notRun(changed) {
  const rest = [];
  if (changed.some((f) => /^(server\/storage\/|server\/docCache|tests\/storage\/)/.test(f))) rest.push('npm run test:db');
  if (changed.some((f) => /^(src\/(app|api|ui)\/|tests\/e2e\/|index\.html)/.test(f))) rest.push('böngészős tesztek (npm run e2e)');
  return rest.length ? ` Külön kell futtatni: ${rest.join(', ')}.` : '';
}

async function stop() {
  // Alügynök még dolgozik: a munkának nincs vége, a befejezésekor újra ide jutunk.
  if (input.background_tasks?.some((t) => ['subagent', 'workflow', 'teammate'].includes(t.type))) return;
  const state = load();
  // A munkamenet eleje nem ismert (a hook később került be): innentől figyelünk.
  if (!state) return save({ base: head(), ok: snapshot(head()) });
  if (!git(root, 'cat-file', '-t', state.base)) state.base = head();
  const now = snapshot(state.base);
  const changed = [...new Set([...Object.keys(now), ...Object.keys(state.ok)])].filter((f) => now[f] !== state.ok[f]);
  if (!changed.length || !existsSync(join(root, 'node_modules/vitest'))) return;

  const print = sha(JSON.stringify(now));
  const blocks = state.prompt === input.prompt_id ? (state.blocks ?? 0) : 0;
  // Ugyanez a kód már elbukott, és Claude így fejezte be: újra nem futtatjuk, és nem küldjük vissza.
  if (state.failed === print) return input.stop_hook_active ? answer({ systemMessage: 'A lezáró ellenőrzés hibái megmaradtak (npm run typecheck, npm test).' }) : undefined;

  const results = await Promise.all([typecheck(), tests(testsFor(changed))]);
  const bad = results.filter((r) => !r.ok);
  if (!bad.length) {
    save({ base: state.base, ok: now });
    return answer({ systemMessage: `Lezáró ellenőrzés: ${results.map((r) => r.text).join(', ')}.${notRun(changed)}` });
  }
  if (blocks >= MAX_BLOCKS) {
    save({ ...state, failed: print });
    return answer({ systemMessage: `A lezáró ellenőrzés ${blocks} javítás után is hibát talált (npm run typecheck, npm test).` });
  }
  save({ ...state, prompt: input.prompt_id, blocks: blocks + 1, failed: print });
  answer({
    decision: 'block',
    reason:
      `${bad.map((r) => r.text).join('\n\n')}\n\n` +
      'A munkamenetben változott a kód, és ezek az ellenőrzések hibát adnak. Javítsd az okot, a tesztet csak akkor, ha a szabály szándékosan változott. ' +
      'Ha a hiba nem a te módosításodból ered, vagy a felhasználó döntése kell hozzá, írd le, és fejezd be a választ.',
  });
}

try {
  if (process.argv[2] === 'start') {
    clearOld();
    // Folytatáskor és tömörítés után az eredeti kiindulás marad érvényben.
    if (!load()) save({ base: head(), ok: snapshot(head()) });
  } else await stop();
} catch (e) {
  console.error('quality-gate:', e instanceof Error ? e.message : e);
}
