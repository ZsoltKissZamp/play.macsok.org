// PreToolUse, Bash: az éles kiadást, az éles adatot és a titkokat érintő parancsok.
// Véletlen ellen véd, nem szándékos megkerülés ellen: a parancs szövegét nézi, nem azt, amit futás közben tesz.
import { readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { decide, findSecrets, git, isEnvFile, readInput, rootOf } from './lib.mjs';

/** Ezekre az ágakra kerülő commit éles kiadás (.github/workflows/deploy.yml). */
const LIVE_BRANCHES = ['main', 'master', 'deploy'];
const LIVE_HOST = 'play.macsok.org';

/** A beágyazott szöveg (heredoc) nem parancs, kivéve, ha egy shell kapja meg. */
function withoutHeredocs(command) {
  return command.replace(/([^\n]*)<<-?\s*(["']?)(\w+)\2([^\n]*)\n(?:[\s\S]*?\n)?[ \t]*\3(?=\s|\)|"|$)/g, (all, before, _q, _word, rest) =>
    /(^|[\s;|&(])(ba|z|da|k|s)?sh(\s|$)/.test(`${before}\n${rest}`) ? all : `${before}${rest}`,
  );
}

/** Parancsokra, azokat szavakra bontja; az idézőjelek közti szöveg egy szó. A $(…) és a `…` tartalma külön parancs. */
function commandsIn(text) {
  const commands = [];
  let words = [];
  let word = null;
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length) commands.push(words);
    words = [];
  };
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote === "'") {
      if (c === "'") quote = '';
      else word += c;
      continue;
    }
    if (c === '\\' && i + 1 < text.length) {
      if (text[i + 1] !== '\n') word = (word ?? '') + text[i + 1];
      i++;
      continue;
    }
    if ((c === '$' && text[i + 1] === '(' && text[i + 2] !== '(') || c === '`') {
      // A párja: a beágyazott zárójeleket számolva.
      let end = i + 1;
      if (c === '`') end = text.indexOf('`', i + 1);
      else for (let depth = 0; end < text.length; end++) if (text[end] === '(') depth++;
        else if (text[end] === ')' && --depth === 0) break;
      if (end < 0) end = text.length;
      commands.push(...commandsIn(text.slice(c === '`' ? i + 1 : i + 2, end)));
      word = `${word ?? ''}$()`;
      i = end;
      continue;
    }
    if (quote) {
      if (c === quote) quote = '';
      else word += c;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      word ??= '';
    } else if (c === '#' && word === null) {
      while (i + 1 < text.length && text[i + 1] !== '\n') i++;
    } else if (/\s/.test(c) && c !== '\n') endWord();
    else if (/[\n;&|()]/.test(c) && !(c === '&' && /[<>]/.test(text[i - 1] ?? ''))) endCommand();
    else word = (word ?? '') + c;
  }
  endCommand();
  return commands;
}

const WRAPPERS = new Set(['time', 'nice', 'nohup', 'command', 'builtin', 'exec', 'sudo', 'stdbuf', 'env', 'export', 'if', 'then', 'do', 'else', 'while', '!', '{']);

/** A parancs a burkolók (env, timeout…) nélkül, és az elé írt változók. */
function unwrap(words) {
  const vars = [];
  let i = 0;
  for (; i < words.length; i++) {
    if (/^\w+=/.test(words[i])) vars.push(words[i].split('=')[0]);
    else if (words[i] === 'timeout') i++;
    else if (!WRAPPERS.has(words[i]) && !(i > 0 && words[i].startsWith('-'))) break;
  }
  return { vars, program: basename(words[i] ?? ''), args: words.slice(i + 1) };
}

/** A git alparancsa, az elé írt kapcsolók (-C mappa, -c beállítás) nélkül. */
function gitCommand(args) {
  let i = 0;
  let dir = null;
  while (args[i]?.startsWith('-')) {
    if (args[i] === '-C') dir = args[i + 1];
    i += ['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(args[i]) ? 2 : 1;
  }
  return { sub: args[i], rest: args.slice(i + 1), dir };
}

const deny = (reason) => ({ decision: 'deny', reason });
const ask = (reason) => ({ decision: 'ask', reason });

function checkPush(rest, dir) {
  const has = (...flags) => rest.some((x) => flags.some((f) => x === f || x.startsWith(`${f}=`)));
  if (has('--dry-run', '-n')) return null;
  const live = (b) => deny(`A(z) ${b} ágra kerülő commit éles kiadást indít. Ezt a felhasználó teszi meg: pusholj külön ágra, és javasolj PR-t.`);
  const refs = rest.filter((x) => !x.startsWith('-')).slice(1);
  if (has('--all', '--mirror', '--branches') || refs.some((r) => r.includes('*'))) return live('main');
  const here = git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').trim();
  const targets = (refs.length ? refs : [here]).map((r) => r.replace(/^\+/, '').split(':').pop().replace(/^refs\/heads\//, '')).map((b) => (b === 'HEAD' || b === '@' ? here : b));
  const hit = targets.find((b) => LIVE_BRANCHES.includes(b));
  if (hit) return live(hit);
  const force = has('-f', '--force', '--force-with-lease', '--delete', '-d') || refs.some((r) => /^[+:]/.test(r));
  return ask(`Push ide: ${targets.join(', ')}${force ? ' – FIGYELEM: felülírja vagy törli a távoli ágat' : ''}.`);
}

/** Commit előtt a változások új sorai: ami titoknak látszik, az nem kerülhet a git-történetbe. */
function checkCommit(dir) {
  const hits = [];
  const root = git(dir, 'rev-parse', '--show-toplevel').trim();
  let file = '';
  let line = 0;
  const diff = git(root, 'diff', 'HEAD', '--unified=0', '--no-color', '--no-ext-diff', '--', '.', ':!package-lock.json');
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) file = l.slice(6);
    else if (l.startsWith('@@')) line = Number(l.match(/\+(\d+)/)?.[1] ?? 0);
    else if (l.startsWith('+')) {
      for (const s of findSecrets(l.slice(1))) hits.push(`${file}:${line} (${s.kind})`);
      line++;
    }
  }
  for (const f of git(root, 'ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean)) {
    if (isEnvFile(f)) hits.push(`${f} (titkos beállítások fájlja)`);
    const path = join(root, f);
    try {
      if (statSync(path).size < 1024 * 1024) for (const s of findSecrets(readFileSync(path, 'utf8'))) hits.push(`${f}:${s.line} (${s.kind})`);
    } catch {
      /* közben eltűnt */
    }
  }
  if (hits.length) return deny(`Titoknak látszó érték van a változások között: ${hits.slice(0, 5).join('; ')}. Vedd ki a commit előtt.`);
  const branch = git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').trim();
  return ask(LIVE_BRANCHES.includes(branch) ? `Commit közvetlenül a(z) ${branch} ágra. Itt külön ág és PR a szokás.` : `Commit a(z) ${branch} ágra.`);
}

/** Ezek a nevét használják egy fájlnak, nem a tartalmát. */
const NAME_ONLY = new Set(['echo', 'printf', 'ls', 'test', '[', 'stat']);

/** Olvas vagy ír-e a parancs .env fájlt. A keresett szöveg (grep) és a fájlnév említése nem számít. */
function touchesEnv(program, args) {
  const isEnv = (x) => isEnvFile(x.split(/[=:]/).pop().replace(/\*+$/, ''));
  let pattern = /^(e|f)?grep$|^rg$/.test(program) && !args.some((x) => /^(-e|--regexp)/.test(x));
  return args.some((x, i) => {
    const redirect = x.match(/^[\d&]*[<>]+(.*)$/);
    if (redirect) return isEnv(redirect[1] || (args[i + 1] ?? ''));
    if (pattern && !x.startsWith('-')) return (pattern = false);
    return !NAME_ONLY.has(program) && !(program === 'git' && args.includes('check-ignore')) && isEnv(x);
  });
}

/** Egy parancs megítélése; null: nincs vele dolgunk, a szokásos engedélyezés dönt. */
function check(words, dir) {
  const { vars, program, args } = unwrap(words);
  if (vars.some((v) => /^DB_(HOST|PORT|NAME|USER|PASSWORD)$/.test(v)))
    return deny('A DB_* változóktól a szerver valódi MySQL-adatbázisra kapcsol (server/main.ts). Adatbázisos teszthez: npm run test:db.');
  if (isEnvFile(program) || touchesEnv(program, args)) return deny('A .env fájlok titkos beállításokat tartalmaznak, Claude nem olvassa és nem írja őket.');
  if (/^(ba|z|da|k)?sh$/.test(program) || program === 'eval') {
    const script = program === 'eval' ? args.join(' ') : args[args.findIndex((x) => /^-\w*c$/.test(x)) + 1];
    return args.some((x) => /^-\w*c$/.test(x)) || program === 'eval' ? worst(script, dir) : null;
  }
  if (program === 'git') {
    const g = gitCommand(args);
    const where = g.dir ? resolve(dir, g.dir) : dir;
    if (g.sub === 'push') return checkPush(g.rest, where);
    if (g.sub === 'commit') return checkCommit(where);
  }
  if (program === 'gh') {
    const what = args.filter((x) => !x.startsWith('-')).slice(0, 2).join(' ');
    if (/^(pr merge|workflow (run|enable|disable)|run rerun)$/.test(what)) return deny(`A „gh ${what}” éles kiadást indíthat. Ezt a felhasználó teszi meg.`);
  }
  if (/^(curl|wget|http|https|xh)$/.test(program) && args.some((x) => x.includes(LIVE_HOST))) {
    const writes = args.some(
      (x, i) =>
        /^(-d|--data.*|-F|--form.*|--json|-T|--upload-file|--post-(data|file).*|--body-(data|file).*)$/.test(x) ||
        /^-[dFT]./.test(x) ||
        /^(-[a-zA-Z]*X|--request=|--method=)(?!GET|HEAD)[A-Z]+$/.test(x) ||
        (/^(-X|--request|--method)$/.test(x) && !/^(GET|HEAD)$/.test(args[i + 1] ?? '')) ||
        /^(POST|PUT|PATCH|DELETE)$/.test(x),
    );
    if (writes || args.some((x) => x.includes('/api/cron'))) return deny('Az élő oldalt csak olvasni szabad. Próbáld ki helyi szerveren (npm run dev:server).');
  }
  return null;
}

/** A parancssor legszigorúbb megítélése. */
function worst(text, dir) {
  let result = null;
  for (const words of commandsIn(withoutHeredocs(text ?? ''))) {
    const r = check(words, dir);
    if (r?.decision === 'deny') return r;
    result ??= r;
  }
  return result;
}

const input = readInput();
const command = input.tool_input?.command;
if (typeof command !== 'string') throw new Error('guard-bash: hiányzik a parancs');
const verdict = worst(command, input.cwd ?? rootOf(input));
if (verdict) decide(verdict.decision, verdict.reason);
