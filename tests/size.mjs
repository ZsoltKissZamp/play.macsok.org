// npm run size (after npm run build): is what the browsers download still within its limits?
// The limits are the sizes of 2026-12-30 (at the start: 2027-01-01) with 5% to spare, in kB (1000 bytes), gzipped. Raise one only
// for a reason, and write that into PLAN.md 22.6; when something gets much smaller, lower its limit.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

/** What everybody downloads first: all that index.html names, so splitting it into more files saves nothing here. */
const START = { js: 132, css: 13.2 };
/** The big ones downloaded when needed, by their names without the hash. */
const LATER = { jsQR: 48.9, tournament: 7.3, EventPage: 6.8, TournamentWizardPage: 7.3, locationTabs: 10.5 };
/** Any other file: the biggest now is the Ukrainian texts. */
const OTHER = 20.5;

const DIR = 'dist/assets';
const nameOf = (file) => file.replace(/-[\w-]{8}\.\w+$/, '');
const html = readFileSync('dist/index.html', 'utf8');
const files = readdirSync(DIR).map((file) => ({ file, type: file.split('.').at(-1), kB: gzipSync(readFileSync(`${DIR}/${file}`)).length / 1000 }));
const atStart = files.filter((f) => html.includes(`/assets/${f.file}`));
const later = files.filter((f) => !atStart.includes(f));

const rows = [
  ...Object.entries(START).map(([type, limit]) => {
    const parts = atStart.filter((f) => f.type === type);
    return { what: `at the start, ${type}`, kB: parts.reduce((sum, f) => sum + f.kB, 0), limit };
  }),
  // A limit whose file is gone (renamed, merged into another) would guard nothing: 0 kB is an error too.
  ...Object.keys(LATER).filter((name) => !later.some((f) => nameOf(f.file) === name)).map((name) => ({ what: name, kB: 0, limit: LATER[name] })),
  ...later.map((f) => ({ what: f.file, kB: f.kB, limit: LATER[nameOf(f.file)] ?? OTHER })),
];

const wrong = rows.filter((r) => !r.kB || r.kB > r.limit);
for (const r of rows.filter((x) => wrong.includes(x) || x.limit !== OTHER))
  console.log(`${wrong.includes(r) ? '✗' : '✓'} ${r.what}: ${r.kB ? `${r.kB.toFixed(1)} kB` : 'not found'}, at most ${r.limit} kB`);
if (wrong.length) {
  console.error('\nThe download has grown over its limit, or a limited file is gone. The limits and how to raise them: tests/size.mjs');
  process.exit(1);
}
console.log(`✓ ${later.length} files downloaded later are within their limits`);
