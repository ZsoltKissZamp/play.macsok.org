// PreToolUse, Edit | Write | NotebookEdit: védett fájl nem szerkeszthető, és titok nem kerülhet fájlba.
// Hibás bemenetnél a hook elszáll, és ezzel tilt (a settings.json-ban onFailure: "block").
import { decide, findSecrets, readInput, rootOf, whyProtected } from './lib.mjs';

const input = readInput();
const tool = input.tool_input ?? {};
const file = tool.file_path ?? tool.notebook_path;
if (typeof file !== 'string') throw new Error('protect-files: hiányzik a fájl útvonala');

// Mindkét gyökérhez képest: a munkamenet közben másik mappába is léphetett.
const why = [rootOf(input), process.env.CLAUDE_PROJECT_DIR].reduce((found, root) => found ?? (root ? whyProtected(root, file) : null), null);
const secrets = findSecrets([tool.content, tool.new_string, tool.new_source].filter((x) => typeof x === 'string').join('\n'));

if (why) decide('deny', `Védett fájl: ${why}. Ne kerüld meg más eszközzel; ha tényleg kell a módosítás, kérd meg rá a felhasználót.`);
else if (secrets.length)
  decide(
    'deny',
    `Titoknak látszó érték kerülne a fájlba: ${[...new Set(secrets.map((s) => s.kind))].join(', ')}. ` +
      'Környezeti változóból olvasd, a dokumentációba pedig helyőrzőt írj (például <hosszú véletlen szöveg>).',
  );
