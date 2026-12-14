import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/',
  plugins: [react()],
  // npm run dev:server runs the API on 3002.
  server: { port: 5174, proxy: { '/api': 'http://localhost:3002' } },
  test: {
    // npm run coverage: the rules and the server, on a real database (PLAN.md 23.). The pages are the browser tests'.
    coverage: {
      provider: 'v8',
      include: ['shared/**/*.ts', 'server/**/*.ts'],
      exclude: ['server/seed.ts'],
      // What there is now; only ever raised.
      thresholds: { lines: 95, branches: 86, functions: 92, statements: 92 },
      reporter: ['text-summary', 'html', 'json-summary'],
    },
  },
});
