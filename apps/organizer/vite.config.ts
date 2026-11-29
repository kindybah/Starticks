import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = process.env.API_URL ?? 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
  server: { port: 5174, proxy: { '/api': api } },
  preview: { port: 5174, proxy: { '/api': api } },
  build: { sourcemap: true },
});
