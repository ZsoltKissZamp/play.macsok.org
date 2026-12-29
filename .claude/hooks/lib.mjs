// A hookok közös része: bemenet, kimenet, védett fájlok, titokminták.
// Csak a Node beépített moduljait használja, hogy telepítés nélkül, minden platformon fusson.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, relative, resolve } from 'node:path';

/** A Claude Code a hook adatait JSON-ban, a szabványos bemeneten adja át. */
export const readInput = () => JSON.parse(readFileSync(0, 'utf8'));

/** A válasz: pontosan egy JSON-objektum a kimeneten. */
export const answer = (o) => process.stdout.write(JSON.stringify(o));

/** Döntés egy eszközhívásról: 'deny' (tilos) vagy 'ask' (a felhasználó dönt). */
export const decide = (permissionDecision, permissionDecisionReason) =>
  answer({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason } });

/** Git-parancs a megadott mappában; hiba esetén üres szöveg. */
export function git(cwd, ...args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return '';
  }
}

/** A projekt gyökere. A munkamenet egy munkafában (worktree) is dolgozhat, ezért a cwd az első. */
export const rootOf = (input) => git(input.cwd ?? process.cwd(), 'rev-parse', '--show-toplevel').trim() || process.env.CLAUDE_PROJECT_DIR || process.cwd();

/** Az útvonal a gyökérhez képest, mindig / jellel (Windowson is). */
export const inProject = (root, file) => relative(root, resolve(root, file)).replaceAll('\\', '/');

/** Titkos beállítást tartalmazó fájl neve. A minta (.env.example) szabad: abban nincs valódi érték. */
export const isEnvFile = (file) => /^\.env(\..+)?$/.test(basename(file.replaceAll('\\', '/'))) && !/\.(example|sample|template)$/.test(file);

/** Kézzel nem szerkeszthető fájlok, és hogy mi a helyes út. */
const PROTECTED = [
  [(p, f) => isEnvFile(f), 'titkos beállítás. Az éles értékek a Plesk környezeti változói; a szükséges változót a felhasználónak írd le, érték nélkül'],
  [(p, f) => /\.(pem|key|p12|pfx)$/i.test(f), 'kulcs- vagy tanúsítványfájl'],
  [(p, f) => /\.(sql|dump)(\.(gz|zip|xz))?$/i.test(f), 'adatbázismentés. A sémát a server/storage/mysql.ts hozza létre, külön SQL-fájl nincs'],
  [(p) => /^(dist|dist-server|coverage|node_modules|test-results|playwright-report)\//.test(p), 'generált fájl. A forrását módosítsd, és futtasd újra a buildet'],
  [(p) => p === 'package-lock.json', 'az npm írja. Függőséget az npm install módosít, a felhasználó jóváhagyásával'],
  [(p) => /^server-data(-images)?\.json$/.test(p), 'a fejlesztői szerver adatfájlja, a felhasználó helyi adataival. A futó szerver felül is írná'],
];

/** Miért védett ez a fájl; null, ha szabad szerkeszteni. */
export function whyProtected(root, file) {
  const p = inProject(root, file);
  return PROTECTED.find(([test]) => test(p, file))?.[1] ?? null;
}

/** A projekt titkainak nevei (server/main.ts), és ami értéknek látszik mögöttük. */
const NAMED = /\b(SESSION_SECRET|DB_PASSWORD|SMTP_PASSWORD|CRON_SECRET|GOOGLE_CLIENT_SECRET)["'`]?\s*[:=]\s*["'`]?([^\s"'`,;)}]{8,})/g;
/** Érték helyett hivatkozás vagy kitöltendő hely. */
const PLACEHOLDER = /^[<$[{%*]|^(process\.|env\.|import\.|secrets\.)|\.\.\.|…|xxx/i;

const PATTERNS = [
  ['privát kulcs', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/g],
  ['GitHub-token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})/g],
  ['Google-kliens titka', /\bGOCSPX-[A-Za-z0-9_-]{20,}/g],
  ['Google API-kulcs', /\bAIza[A-Za-z0-9_-]{35}/g],
  ['Anthropic- vagy OpenAI-kulcs', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/g],
  ['AWS-kulcs', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['Slack-token', /\bxox[abprs]-[A-Za-z0-9-]{20,}/g],
  ['jelszó egy kapcsolati címben', /\b[a-z][a-z+]{2,}:\/\/[^\s:@/"'`]+:[^\s:@/"'`$<{]{6,}@(?!localhost|127\.0\.0\.1)/gi],
];

/** A szövegben talált titkok fajtája és sora. Az értéket soha nem adja vissza. */
export function findSecrets(text) {
  const found = [];
  const line = (i) => text.slice(0, i).split('\n').length;
  for (const [kind, re] of PATTERNS) for (const m of text.matchAll(re)) found.push({ kind, line: line(m.index) });
  for (const m of text.matchAll(NAMED)) {
    const value = m[2];
    // Betű és szám együtt: így néz ki egy valódi érték. A tesztek beszédes szövegei („sixteen-characters”) nem.
    if (!PLACEHOLDER.test(value) && /\d/.test(value) && /[a-z]/i.test(value)) found.push({ kind: `${m[1]} értéke`, line: line(m.index) });
  }
  return found;
}
