// npm run coverage:e2e – what the browser tests reach in src/ (PLAN.md 23.1). It has its own build,
// with source maps in it, next to the report in coverage/e2e: the one to be released is not touched.
// Other arguments go to Playwright: npm run coverage:e2e -- bar
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { CoverageReport } from 'monocart-coverage-reports';

const run = (args, env = {}) => spawnSync('npx', args, { stdio: 'inherit', env: { ...process.env, ...env } }).status ?? 1;
const outputDir = 'coverage/e2e';
const dist = 'coverage/e2e-build';

rmSync(outputDir, { recursive: true, force: true });
let code = run(['vite', 'build', '--outDir', dist, '--sourcemap', 'inline', '--logLevel', 'warn']) || run(['esbuild', 'server/main.ts', '--bundle', '--platform=node', '--target=node20', '--format=cjs', '--outfile=dist-server/app.js', '--log-level=warning']);
if (code === 0) {
  code = run(['playwright', 'test', '--project', 'chromium', ...process.argv.slice(2)], { E2E_DIST: dist, E2E_COVERAGE: outputDir });
  await new CoverageReport({
    name: 'MACSOK Play – src/',
    outputDir,
    // Neither the texts nor the legal pages count.
    sourceFilter: (path) => /(^|\/)src\/.*\.tsx?$/.test(path) && !/\/(i18n|legal)\//.test(path),
    reports: ['v8', 'console-summary', 'json-summary'],
  }).generate();
}
process.exit(code);
