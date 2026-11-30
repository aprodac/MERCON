import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

export default defineConfig({
  root: path.resolve(__dirname),
  plugins: [react(), tailwindcss()],
  // shared-types is built as CommonJS for the API; the web app bundles its TypeScript source instead.
  resolve: { alias: { '@mercon/shared-types': path.resolve(__dirname, '../../../packages/shared-types/src/index.ts') } },
  build: { outDir: path.resolve(__dirname, '../dist/web'), emptyOutDir: true },
  server: { port: 5180, proxy: { '/api': 'http://localhost:3070' } },
});
