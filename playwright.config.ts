// Browser tests of the built app (npm run e2e). They start their own server with fresh data in a
// temporary folder: the dev server and its server-data.json are not touched.
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 3977);
const URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: 'tests/e2e',
  // Not *.test.ts: those are vitest's.
  testMatch: '*.e2e.ts',
  // One server and one set of data for all of them.
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 8_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: URL,
    locale: 'hu-HU',
    timezoneId: 'Europe/Budapest',
    viewport: { width: 390, height: 850 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // To watch a test with --headed: E2E_SLOWMO=500 waits this many ms before each step.
    launchOptions: { slowMo: Number(process.env.E2E_SLOWMO ?? 0) },
  },
  projects: [
    { name: 'chromium' },
    // The iPhones' browser, for what a player and the bar do most. Not the scanner: the pretended
    // camera's picture stops now and then there. It needs system libraries
    // (npx playwright install --with-deps webkit), so here only when asked for: E2E_WEBKIT=1.
    ...(process.env.CI || process.env.E2E_WEBKIT
      ? [{ name: 'webkit', testMatch: /(booking|bar|game|signup|events)\.e2e\.ts/, use: { ...devices['iPhone 14'], viewport: { width: 390, height: 850 } } }]
      : []),
  ],
  webServer: {
    command: 'node tests/e2e/server.mjs',
    env: { PORT: String(PORT) },
    // Its own word, not a look at the port: under WSL a connection to a closed port can hang.
    wait: { stdout: /listening on \d+/ },
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
  },
});
