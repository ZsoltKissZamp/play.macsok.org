import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/',
  plugins: [react()],
  // npm run dev:server runs the API on 3002.
  server: { port: 5174, proxy: { '/api': 'http://localhost:3002' } },
});
