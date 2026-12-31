import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/',
  plugins: [react()],
  // npm run dev:server runs the API on 3002.
  server: { port: 5174, proxy: { '/api': 'http://localhost:3002' } },
  test: {
    // Another branch checked out beside this one has tests of its own, about its own code.
    exclude: [...configDefaults.exclude, '.claude/worktrees/**'],
    // npm run coverage: the rules and the server, on a real database (PLAN.md 23.). The pages are the browser tests'.
    coverage: {
      provider: 'v8',
      include: ['shared/**/*.ts', 'server/**/*.ts'],
      exclude: ['server/seed.ts'],
      // What there is now; only ever raised.
      thresholds: {
        lines: 99, branches: 95, functions: 99, statements: 99,
        'shared/**/*.ts': { lines: 99, branches: 96, functions: 99, statements: 99 },
        'server/**/*.ts': { lines: 99, branches: 94, functions: 98, statements: 99 },
      },
      reporter: ['text-summary', 'html', 'json-summary'],
    },
  },
});
