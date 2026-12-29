// A hookok öntesztje: node --test .claude/hooks/selftest.mjs
// Ideiglenes, kitalált projektben futtatja őket, ahogy a Claude Code: JSON a bemeneten, döntés a kimeneten.
// A neve szándékosan nem *.test.mjs, különben az npm test is felvenné.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const HOOKS = dirname(fileURLToPath(import.meta.url));
const box = realpathSync(mkdtempSync(join(tmpdir(), 'macsok-hooks-')));
const root = join(box, 'projekt');
const git = (...args) => execFileSync('git', ['-c', 'user.name=teszt', '-c', 'user.email=teszt@example.com', ...args], { cwd: root, stdio: 'pipe', encoding: 'utf8' });
const put = (file, text) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};

/** Darabokból, hogy a titokkeresők ezt a fájlt ne jelezzék. */
const TOKEN = `ghp_${'a1B2'.repeat(9)}`;
const SECRET = 'q7Zr' + '9Lw2' + 'Xk4M';

/** Hook futtatása. A TMPDIR is a dobozban van, hogy a valódi munkamenetek állapotához ne érjen. */
function run(hook, input, args = []) {
  const p = spawnSync(process.execPath, [join(HOOKS, hook), ...args], {
    input: typeof input === 'string' ? input : JSON.stringify({ session_id: 's1', prompt_id: 'p1', cwd: root, ...input }),
    encoding: 'utf8',
    cwd: root,
    env: { ...process.env, TMPDIR: box, TEMP: box, TMP: box, CLAUDE_PROJECT_DIR: root },
  });
  return { code: p.status, err: p.stderr, out: p.stdout ? JSON.parse(p.stdout) : null };
}
const verdict = (r) => r.out?.hookSpecificOutput?.permissionDecision ?? 'nincs';
const bash = (command, cwd = root) => run('guard-bash.mjs', { tool_name: 'Bash', tool_input: { command }, cwd });
const write = (file, content = 'x') => run('protect-files.mjs', { tool_name: 'Write', tool_input: { file_path: join(root, file), content } });

before(() => {
  mkdirSync(root);
  git('init', '-q', '-b', 'main');
  put('.gitignore', 'node_modules/\n');
  put('src/app.ts', 'export const a = 1;\n');
  put('shared/rule.ts', 'export const b = 1;\n');
  // A valódi eszközök helyett: a hibát egy-egy jelzőfájl kapcsolja be, a futást a naplo.txt jegyzi.
  const log = `require('fs').appendFileSync(${JSON.stringify(join(box, 'naplo.txt'))}, `;
  put(
    'node_modules/typescript/bin/tsc',
    `${log}'tsc\\n'); if (require('fs').existsSync('node_modules/tipushiba')) { console.log("src/app.ts(1,1): error TS2322: rossz\\nshared/rule.ts(1,1): error TS2322: masik\\nsrc/app.ts(2,1): error TS6133: 'x' unused"); process.exit(2); }`,
  );
  put(
    'node_modules/vitest/vitest.mjs',
    `import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(3);
appendFileSync(${JSON.stringify(join(box, 'naplo.txt'))}, 'vitest ' + args.filter((a) => !a.startsWith('-')).join(' ') + '\\n');
const bad = existsSync('node_modules/teszthiba');
writeFileSync(args.find((a) => a.startsWith('--outputFile=')).slice(13), JSON.stringify({ success: !bad, numPassedTests: 7, testResults: bad ? [{ name: '/x/tests/logic/a.test.ts', status: 'failed', assertionResults: [{ status: 'failed', fullName: 'szabály', failureMessages: ['várt 1, kapott 2'] }] }] : [] }));`,
  );
  git('add', '-A');
  git('commit', '-qm', 'kezdet');
});
after(() => rmSync(box, { recursive: true, force: true }));

describe('protect-files', () => {
  for (const file of ['.env', '.env.local', 'server/.env.production', 'kulcs.pem', 'mentes.sql.gz', 'dist/index.html', 'dist-server/app.js', 'node_modules/hono/index.js', 'package-lock.json', 'server-data.json'])
    test(`tiltja: ${file}`, () => assert.equal(verdict(write(file)), 'deny'));
  for (const file of ['.env.example', 'src/app.ts', 'src/environment.ts', 'package.json', 'shared/distance.ts', 'README.md'])
    test(`engedi: ${file}`, () => assert.equal(verdict(write(file)), 'nincs'));

  test('titok tartalomban: tiltja, és az értéket nem írja ki', () => {
    for (const text of [`const t = '${TOKEN}';`, `SESSION_SECRET=${SECRET}`, `"DB_PASSWORD": "${SECRET}"`, `mysql://play:${SECRET}@db.example.com/play`]) {
      const r = write('src/app.ts', text);
      assert.equal(verdict(r), 'deny', text.slice(0, 12));
      assert.ok(!JSON.stringify(r).includes(SECRET) && !JSON.stringify(r).includes(TOKEN));
    }
  });
  test('helyőrző, hivatkozás és tesztérték: engedi', () => {
    for (const text of ['SESSION_SECRET=<hosszú véletlen szöveg>', 'password: process.env.DB_PASSWORD', "SESSION_SECRET: 'sixteen-characters'", 'CRON_SECRET=${CRON_SECRET}', 'https://user@example.com/'])
      assert.equal(verdict(write('README.md', text)), 'nincs', text);
  });
  test('szerkesztésnél az új szöveget nézi', () => {
    const r = run('protect-files.mjs', { tool_name: 'Edit', tool_input: { file_path: join(root, 'src/app.ts'), old_string: 'a', new_string: TOKEN } });
    assert.equal(verdict(r), 'deny');
  });
  test('hibás bemenetnél hibakóddal áll le, ezt az onFailure tiltásnak veszi', () => {
    assert.notEqual(run('protect-files.mjs', '{').code, 0);
    assert.notEqual(run('protect-files.mjs', { tool_name: 'Write', tool_input: {} }).code, 0);
  });
});

describe('guard-bash', () => {
  const cases = {
    deny: [
      'git push origin main',
      'git push', // a main ágon állva
      'git push origin HEAD',
      'git push origin feature:main',
      'git push --force origin +deploy',
      'git push --all',
      "git push origin 'refs/heads/*:refs/heads/*'",
      'git -C . push origin main',
      'npm test && git push origin main',
      'cd src; git push origin refs/heads/main',
      'bash -c "git push origin main"',
      'echo $(git push origin main)',
      'FOO=1 timeout 60 git push origin main',
      "bash <<'EOF'\ngit push origin main\nEOF",
      'gh pr merge 12 --squash',
      'gh workflow run deploy.yml',
      'gh run rerun 5',
      'DB_NAME=play npm run dev:server',
      'export DB_HOST=db.example.com',
      'cat .env',
      'cp .env.production /tmp/x',
      'grep SECRET .env',
      'echo x > .env',
      'node --env-file=.env dist-server/app.js',
      'curl -X POST https://play.macsok.org/api/auth/login',
      'curl -d a=1 https://play.macsok.org/api/x',
      'curl "https://play.macsok.org/api/cron?key=x"',
    ],
    ask: ['git push origin feature', 'git push -u origin HEAD:feature', 'git push origin --delete regi', 'git commit -m "Fix"', "git commit -m \"$(cat <<'EOF'\nDo not git push origin main; it's a release\nEOF\n)\""],
    nincs: [
      'git status',
      'git push --dry-run origin main',
      'git log --grep "git push origin main"',
      'echo "git push origin main"',
      'npm test',
      'TEST_DB_NAME=x npm run test:db',
      'grep -rn "DB_NAME=" server',
      "grep -n '\\.env' .gitignore",
      'git check-ignore .env',
      'echo .env',
      'cat .env.example',
      'curl -s https://play.macsok.org/api/health',
      'curl -X POST http://localhost:3002/api/auth/login',
      'gh pr view 12',
      "cat > /tmp/jegyzet.sh.txt <<'EOF'\ngit push origin main\nEOF",
      'ls # git push origin main',
    ],
  };
  for (const [want, list] of Object.entries(cases)) for (const c of list) test(`${want}: ${c.split('\n')[0]}`, () => assert.equal(verdict(bash(c)), want));

  test('más ágon a sima push csak kérdés', () => {
    git('checkout', '-qb', 'munka');
    try {
      assert.equal(verdict(bash('git push')), 'ask');
    } finally {
      git('checkout', '-q', 'main');
    }
  });
  test('titkot tartalmazó változást nem enged commitolni, almappából sem', () => {
    put('src/app.ts', `export const a = 1;\nconst t = '${TOKEN}';\n`);
    put('uj.txt', `CRON_SECRET=${SECRET}\n`);
    try {
      const r = bash('git commit -am x', join(root, 'src'));
      assert.equal(verdict(r), 'deny');
      const why = r.out.hookSpecificOutput.permissionDecisionReason;
      assert.match(why, /src\/app\.ts:2/);
      assert.match(why, /uj\.txt:1/);
      assert.ok(!why.includes(TOKEN) && !why.includes(SECRET));
    } finally {
      git('checkout', '-q', '--', 'src/app.ts');
      rmSync(join(root, 'uj.txt'));
    }
  });
  test('hibás bemenetnél hibakóddal áll le', () => assert.notEqual(run('guard-bash.mjs', 'nem json').code, 0));
});

describe('typecheck', () => {
  const batch = (...files) => run('typecheck.mjs', { tool_calls: files.map((f) => ({ tool_name: 'Edit', tool_input: { file_path: join(root, f) } })) });
  const flag = join(root, 'node_modules/tipushiba');
  test('csak a szerkesztett fájl hibáit mutatja, a nem használt nevet nem', () => {
    writeFileSync(flag, '');
    try {
      const text = batch('src/app.ts').out.hookSpecificOutput.additionalContext;
      assert.match(text, /src\/app\.ts\(1,1\)/);
      assert.ok(!text.includes('rule.ts') && !text.includes('TS6133'));
      assert.match(text, /további 1 hiba/);
      assert.equal(batch('README.md').out, null);
    } finally {
      rmSync(flag);
    }
  });
  test('hibátlan kódnál és hibás bemenetnél csendben kilép', () => {
    assert.deepEqual([batch('src/app.ts').out, batch('src/app.ts').code, run('typecheck.mjs', '{').code], [null, 0, 0]);
  });
});

describe('quality-gate', () => {
  const log = join(box, 'naplo.txt');
  const ran = () => {
    const text = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').sort().join(', ') : '';
    rmSync(log, { force: true });
    return text;
  };
  const start = (session_id) => run('quality-gate.mjs', { session_id }, ['start']);
  const stop = (session_id, more) => {
    ran();
    return run('quality-gate.mjs', { session_id, stop_hook_active: false, ...more }, ['stop']);
  };
  const broken = join(root, 'node_modules/teszthiba');
  const reset = () => {
    git('checkout', '-q', '--', '.');
    git('clean', '-qfd');
    rmSync(broken, { force: true });
  };

  test('változás nélkül nem futtat semmit; korábbi, nem commitolt módosítást nem ró fel', () => {
    put('shared/rule.ts', 'export const b = 2;\n');
    start('a');
    assert.equal(stop('a').out, null);
    assert.equal(ran(), '');
    reset();
  });
  test('a változáshoz tartozó teszteket futtatja, egyszer', () => {
    start('b');
    put('src/app.ts', 'export const a = 2;\n');
    assert.match(stop('b').out.systemMessage, /7 teszt sikeres.*npm run e2e|7 teszt sikeres/);
    assert.equal(ran(), 'tsc, vitest tests/ui');
    assert.equal(stop('b').out, null);
    assert.equal(ran(), '');
    put('shared/rule.ts', 'export const b = 3;\n');
    stop('b');
    assert.equal(ran(), 'tsc, vitest');
    put('README.md', 'x');
    stop('b');
    assert.equal(ran(), '');
    reset();
  });
  test('a munkamenetben commitolt változást is ellenőrzi', () => {
    start('c');
    put('shared/rule.ts', 'export const b = 4;\n');
    git('commit', '-qam', 'valtozas');
    assert.ok(stop('c').out.systemMessage);
    reset();
  });
  test('hibánál visszaküld, de ugyanarra a kódra csak egyszer, és kérésenként legfeljebb kétszer', () => {
    start('d');
    writeFileSync(broken, '');
    const edit = (n) => put('shared/rule.ts', `export const b = ${n};\n`);
    edit(10);
    const first = stop('d').out;
    assert.equal(first.decision, 'block');
    assert.match(first.reason, /tests\/logic\/a\.test\.ts: szabály – várt 1, kapott 2/);
    assert.equal(stop('d', { stop_hook_active: true }).out.decision, undefined);
    assert.equal(ran(), '');
    edit(11);
    assert.equal(stop('d', { stop_hook_active: true }).out.decision, 'block');
    edit(12);
    assert.equal(stop('d', { stop_hook_active: true }).out.decision, undefined);
    assert.equal(stop('d', { prompt_id: 'p2' }).out, null);
    edit(13);
    assert.equal(stop('d', { prompt_id: 'p3' }).out.decision, 'block');
    rmSync(broken);
    edit(14);
    assert.ok(stop('d', { prompt_id: 'p3', stop_hook_active: true }).out.systemMessage);
    reset();
  });
  test('futó alügynök mellett vár, ismeretlen munkamenetnél és hibás bemenetnél nem tart fel', () => {
    start('e');
    put('shared/rule.ts', 'export const b = 20;\n');
    assert.equal(stop('e', { background_tasks: [{ type: 'subagent' }] }).out, null);
    assert.equal(stop('ismeretlen').out, null);
    assert.equal(ran(), '');
    reset();
  });
});
