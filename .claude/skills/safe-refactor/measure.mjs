// Megméri, melyik függvény és fájl lépi túl az olvashatósági küszöböket (.claude/rules/code-style.md).
// Alapból csak azt mutatja, ami a kiinduló commithoz képest új vagy romlott, a meglévő adósságot nem.
// Csak olvas, és találatnál is 0-val lép ki: az átnézendő hely nem hiba. A Vite elemzőjét használja, új csomag nem kell hozzá.
//
//   node .claude/skills/safe-refactor/measure.mjs                    az origin/main ághoz képest
//   node .claude/skills/safe-refactor/measure.mjs --base HEAD        a nem commitolt módosítás
//   node .claude/skills/safe-refactor/measure.mjs --all [útvonal …]  a teljes mai állapot
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { parseSync } from 'vite';

const LIMITS = { lines: 40, complexity: 10, depth: 3, params: 3 };
const FILE_LINES = 300;
const LABELS = { lines: 'sor', complexity: 'bonyolultság', depth: 'mélység', params: 'paraméter' };
/** A fordítások és a jogi szövegek hossza nem kódminőség. */
const MEASURED = /^(src|server|shared)\/(?!i18n\/|legal\/).*\.tsx?$/;

const FUNCTION = /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/;
const LOOP = /^(ForStatement|ForInStatement|ForOfStatement|WhileStatement|DoWhileStatement)$/;

const { values: opts, positionals: paths } = parseArgs({
  allowPositionals: true,
  options: { all: { type: 'boolean' }, base: { type: 'string' } },
});
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });

/** A csomópont gyerekei, a forrás sorrendjében. */
const childrenOf = (node) => Object.values(node).flat().filter((x) => x && typeof x.type === 'string');

/** A függvény neve: a sajátja, a változóé, vagy a hívásé, amelynek átadják (`app.get('/api/me')`, `useEffect()`). */
function nameOf(fn, parent) {
  if (fn.id) return fn.id.name;
  if (parent.type === 'VariableDeclarator') return parent.id.name ?? '(minta)';
  if (parent.type === 'Property' || parent.type === 'MethodDefinition') return parent.key.name ?? String(parent.key.value);
  if (parent.type !== 'CallExpression') return '(névtelen)';
  const callee = parent.callee.property?.name ?? parent.callee.name ?? 'hívás';
  const first = parent.arguments[0];
  return typeof first?.value === 'string' ? `${callee}('${first.value}')` : `${callee}()`;
}

/**
 * Egy függvény saját bonyolultsága (a Sonar kognitív mértéke szerint) és mélysége. A benne lévő
 * függvényeket nem számolja bele: azok külön sort kapnak, különben a végpontokat összefogó
 * függvények mindig túllépnék a küszöböt.
 */
function weigh(fn) {
  let complexity = 0;
  let depth = 0;
  const nested = [];

  const visitAll = (nodes, level) => nodes.forEach((n) => n && visit(n, level, fn));
  const branch = (level) => {
    complexity += 1 + level;
  };
  const deeper = (level) => {
    depth = Math.max(depth, level + 1);
    return level + 1;
  };

  function visitIf(node, level, isElseIf) {
    if (isElseIf) complexity += 1;
    else branch(level);
    const inside = deeper(level);
    visit(node.test, level, node);
    visit(node.consequent, inside, node);
    if (node.alternate?.type === 'IfStatement') visitIf(node.alternate, level, true);
    else if (node.alternate) {
      complexity += 1;
      visit(node.alternate, inside, node);
    }
  }

  function visit(node, level, parent) {
    if (FUNCTION.test(node.type)) return void nested.push({ fn: node, parent });
    if (node.type === 'IfStatement') return visitIf(node, level, false);
    if (LOOP.test(node.type) || node.type === 'SwitchStatement' || node.type === 'CatchClause') {
      branch(level);
      const inside = deeper(level);
      return childrenOf(node).forEach((n) => visit(n, inside, node));
    }
    if (node.type === 'ConditionalExpression') {
      branch(level);
      visit(node.test, level, node);
      return visitAll([node.consequent, node.alternate], level + 1);
    }
    // Az azonos műveletek sora (a && b && c) egynek számít; a JSX-beli `van && <Elem/>` nem elágazás.
    if (node.type === 'LogicalExpression' && parent.operator !== node.operator && parent.type !== 'JSXExpressionContainer') complexity += 1;
    childrenOf(node).forEach((n) => visit(n, level, node));
  }

  childrenOf(fn.body.type === 'BlockStatement' ? fn.body : { body: fn.body }).forEach((n) => visit(n, 0, fn));
  return { complexity, depth, nested };
}

/** A fájl minden függvénye a méreteivel. A kulcs a befoglaló függvények nevéből áll, ezért sorok beszúrása nem változtatja meg. */
function functionsOf(file, source) {
  const { program, errors } = parseSync(file, source);
  if (errors.length) throw new Error(`${file}: ${errors[0].message}`);
  const lineStarts = [0, ...[...source.matchAll(/\n/g)].map((m) => m.index + 1)];
  const lineAt = (offset) => lineStarts.findLastIndex((start) => start <= offset) + 1;
  const found = new Map();

  function add({ fn, parent }, prefix) {
    const { complexity, depth, nested } = weigh(fn);
    const base = [...prefix, nameOf(fn, parent)].join(' › ');
    let key = base;
    for (let n = 2; found.has(key); n++) key = `${base} #${n}`;
    const from = lineAt(fn.start);
    const total = lineAt(fn.end) - from + 1;
    // A többsoros belső függvények sorai a saját bejegyzésükben szerepelnek.
    const inner = nested.reduce((sum, x) => sum + lineAt(x.fn.end) - lineAt(x.fn.start), 0);
    found.set(key, { line: from, lines: total - inner, complexity, depth, params: fn.params.length });
    nested.forEach((x) => add(x, [key]));
  }

  const top = weigh({ body: { type: 'BlockStatement', body: program.body } });
  top.nested.forEach((x) => add(x, []));
  return found;
}

/** A küszöb feletti értékek; ha van korábbi állapot, csak a nála rosszabbak. */
function findings(file, source, before) {
  const list = [];
  const count = (text) => text.trimEnd().split('\n').length;
  const lines = count(source);
  const linesBefore = before === undefined ? 0 : count(before);
  if (lines > FILE_LINES && lines > linesBefore) list.push({ where: file, what: `fájl ${lines} sor${linesBefore ? ` (volt: ${linesBefore})` : ''}`, weight: lines / FILE_LINES });

  const old = before === undefined ? new Map() : functionsOf(file, before);
  for (const [name, now] of functionsOf(file, source)) {
    const was = old.get(name);
    const over = Object.keys(LIMITS).filter((k) => now[k] > LIMITS[k] && now[k] > (was?.[k] ?? 0));
    if (!over.length) continue;
    const what = over.map((k) => `${LABELS[k]} ${now[k]}${was ? ` (volt: ${was[k]})` : ''}`).join(', ');
    list.push({ where: `${file}:${now.line}`, name, what, weight: Math.max(...over.map((k) => now[k] / LIMITS[k])) });
  }
  return list;
}

/** Ahol ez a munka elágazott. A távoli main az első, mert a helyi gyakran elmarad tőle. */
function startingPoint() {
  for (const ref of opts.base ? [opts.base] : ['origin/main', 'main']) {
    try {
      return git('merge-base', ref, 'HEAD').trim();
    } catch {
      // Nincs ilyen ág vagy commit: jön a következő.
    }
  }
  console.error('Nincs mihez hasonlítani. Add meg: --base <commit>, vagy használd a --all kapcsolót.');
  process.exit(1);
}

const wanted = (file) => MEASURED.test(file) && (!paths.length || paths.some((p) => file.startsWith(p.replace(/^\.\//, ''))));
const untracked = () => git('ls-files', '--others', '--exclude-standard').split('\n');

process.chdir(git('rev-parse', '--show-toplevel').trim());
let base = null;
let files;
if (opts.all) files = [...git('ls-files').split('\n'), ...untracked()];
else {
  base = startingPoint();
  files = [...git('diff', '--name-only', '--no-renames', base).split('\n'), ...untracked()];
}
files = files.filter((f) => wanted(f) && existsSync(f));

function sourceAtBase(file) {
  if (!base) return undefined;
  try {
    return git('show', `${base}:${file}`);
  } catch {
    return undefined; // Új fájl.
  }
}

const list = files.flatMap((f) => findings(f, readFileSync(f, 'utf8'), sourceAtBase(f))).sort((a, b) => b.weight - a.weight);
console.log(`${files.length} fájl, ${opts.all ? 'teljes állapot' : `a(z) ${base.slice(0, 7)} commithoz képest új vagy romlott`}: ${list.length} átnézendő hely`);
for (const { where, name, what } of list) console.log(`${where}  ${name ? `${name}: ` : ''}${what}`);
