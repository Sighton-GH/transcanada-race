import { defineConfig } from 'vitest/config';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { availableParallelism } from 'node:os';
import type { Plugin } from 'vite';
import { siteMetadata } from './scripts/site-metadata.mjs';
/** Every name a module exports, following its `export *` lines. */
function exportedNames(file: string): string[] {
  const code = readFileSync(file, 'utf8');
  const listed = [...code.matchAll(/^export \{([^}]*)\}/gm)].flatMap(match => match[1]!.split(',').map(name => name.trim().split(/\s+as\s+/).at(-1)!).filter(Boolean));
  const declared = [...code.matchAll(/^export (?:abstract )?(?:class|function|const|let|var) (\w+)/gm)].map(match => match[1]!);
  const passedOn = [...code.matchAll(/^export \* from ["']([^"']+)["']/gm)].flatMap(match => exportedNames(resolve(dirname(file), match[1]!)));
  return [...new Set([...listed, ...declared, ...passedOn])];
}
/**
 * The road tile worker (src/app/tile-workshop.worker.ts) runs the page's tile preparation, whose modules also hold a
 * few drawing helpers. It never draws, so Babylon's drawing modules are left out of its bundle (about 1.5 MB): every
 * name they export is an empty stand-in. The maths modules it does use stay.
 */
const workerWithoutDrawing: Plugin = {
  name: 'tile-worker-without-drawing', enforce: 'pre',
  load(id) {
    if (!/@babylonjs\/core\/(?!Maths\/|Misc\/|types|tslib|Engines\/performanceConfigurator|Engines\/engineStore)[^?]+\.js$/.test(id)) return null;
    return exportedNames(id).map(name => `export class ${name} {}`).join('\n') || 'export {};';
  },
};
export default defineConfig({
  plugins: [siteMetadata()],
  worker: { format: 'es', plugins: () => [workerWithoutDrawing] },
  server: { host: '127.0.0.1' },
  preview: { port: 4173, host: '127.0.0.1' },
  build: { target: 'es2022', chunkSizeWarningLimit: 700, sourcemap: true, outDir: process.env.TCR_BROWSER_DIST ?? 'dist', rollupOptions: {
    input: ['index.html', 'about.html'],
    // The physics engine keeps a file of its own: it changes far less often than the game, and one file with its source
    // map would pass the host's limit for a single file.
    // The maps name file and line; the sources themselves are public.
    output: { sourcemapExcludeSources: true, manualChunks: id => id.includes('@dimforge/rapier3d-compat') ? 'physics-engine' : undefined },
  } },
  // A fixed four workers oversubscribes a small machine: on two cores it stretched the heavy whole-route tests from 12 s
  // to 21-30 s, past the 20 s budget, and doubled the memory. A runner with four cores still gets four.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 20000, setupFiles: ['tests/support/headless-textures.ts'], maxWorkers: Math.max(1, Math.min(4, availableParallelism())), environment: 'node' },
});
