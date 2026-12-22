import { defineConfig } from 'vitest/config';
import { siteMetadata } from './scripts/site-metadata.mjs';
export default defineConfig({
  plugins: [siteMetadata()],
  server: { host: '127.0.0.1' },
  preview: { port: 4173, host: '127.0.0.1' },
  build: { target: 'es2022', chunkSizeWarningLimit: 700, sourcemap: true, outDir: process.env.TCR_BROWSER_DIST ?? 'dist', rollupOptions: { input: ['index.html', 'about.html'] } },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 20000, maxWorkers: 4, environment: 'node' },
});
