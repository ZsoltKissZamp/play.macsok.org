// PostToolBatch: ha Claude TypeScript-fájlt szerkesztett, a típushibák azonnal visszajutnak hozzá.
// Csak a most szerkesztett fájlok hibáit mutatja: egy több fájlos átalakítás közben a többi hiba még természetes.
// A csomag (batch) végén egyszer fut, nem fájlonként. Hibája soha nem állítja meg a munkát.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { answer, inProject, readInput, rootOf } from './lib.mjs';

/** Átmeneti állapot: az importot és a használatát gyakran két lépésben írja meg. A lezáró hook ezt is ellenőrzi. */
const UNUSED = /error TS(6133|6192|6196|6198|6205)\b/;
const MAX = 8;

try {
  const input = readInput();
  const root = rootOf(input);
  const edited = new Set(
    (input.tool_calls ?? [])
      .filter((c) => ['Edit', 'Write'].includes(c.tool_name) && typeof c.tool_input?.file_path === 'string')
      .map((c) => inProject(root, c.tool_input.file_path))
      .filter((p) => /^(src|server|shared|tests)\/.*\.tsx?$/.test(p)),
  );
  const tsc = join(root, 'node_modules/typescript/bin/tsc');
  if (edited.size && existsSync(tsc)) {
    // --noEmit, a tsbuildinfo írása nélkül: nem akad össze egy közben futó npm run typecheck paranccsal.
    const run = spawnSync(process.execPath, [tsc, '-p', '.', '--noEmit', '--pretty', 'false'], { cwd: root, encoding: 'utf8', timeout: 30_000 });
    const errors = (run.stdout ?? '').split('\n').filter((l) => /error TS\d+/.test(l) && !UNUSED.test(l));
    const here = errors.filter((l) => edited.has(l.replace(/\(\d+,\d+\).*/, '')));
    if (here.length) {
      const more = errors.length - Math.min(here.length, MAX);
      answer({
        hookSpecificOutput: {
          hookEventName: 'PostToolBatch',
          additionalContext: `Típushibák a most szerkesztett fájlokban:\n${here.slice(0, MAX).join('\n')}${more > 0 ? `\n(és további ${more} hiba)` : ''}`,
        },
      });
    }
  }
} catch (e) {
  console.error('typecheck:', e instanceof Error ? e.message : e);
}
