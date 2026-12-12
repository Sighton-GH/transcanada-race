// Builds (and by default previews) the Horseshoe Bay to Hope road. scripts/build.mjs uses it for the normal build.
import { createHash } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build, preview } from 'vite';

const opening = process.argv.includes('--opening');
const port = opening ? 4178 : 4179;
const source = opening ? 'assets/geodata/hope-opening/fixture-hope-opening/world' : 'assets/geodata/hope-drive/world';
async function checked(path, hash) {
  const bytes = await readFile(join(source, path));
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error('Unexpected Hope preview asset ' + path);
  return bytes;
}
const world = JSON.parse(await checked('route-manifest.json', opening ? 'ce4bafde4ae8575d2b9850ebcb1df17d7bab37b3017ba7b840244e79dfdba095' : '57dc719195cbc8b8299c6012da892837255ebc985dcee2e04add221028fcc4b0'));
const stream = JSON.parse(await checked('stream-pilot/manifest.json', opening ? '12fe586516047d51000a3de751354875a6ed459c4b82dd61b116fd59e57b474f' : '6eb68ae80c6c8f77d385cca5375797c9e95d8d319b152b7818df0ff35081afb2'));
for (const asset of [world.route, world.terrain]) await checked(asset.url.slice('/world/'.length), asset.sha256);
for (const tile of stream.tiles) await checked(tile.path.slice('world/'.length), tile.sha256);

await mkdir('artifacts/temp', {recursive: true});
// Only the standard distribution may be emptied. Keep preview builds isolated.
const outDir = process.argv.includes('--dist') ? 'dist' : await mkdtemp('artifacts/temp/hope-preview-');
if (lstatSync(outDir, {throwIfNoEntry: false})?.isSymbolicLink()) throw new Error('Refusing to empty a linked build directory');
process.env.VITE_TCR_ENABLE_WORLD_PILOT = 'handoff';
process.env.TCR_BROWSER_DIST = outDir;
await build({build: {outDir, emptyOutDir: outDir === 'dist'}, logLevel: 'warn'});
await cp(source, join(outDir, 'world'), {recursive: true});
await import('./build-manifest.mjs');
console.log('Horseshoe Bay to Hope build in ' + outDir);
if (!process.argv.includes('--build-only')) {
  const server = await preview({build: {outDir}, preview: {host: '127.0.0.1', port, strictPort: true}});
  console.log(`${world.title}\nhttp://127.0.0.1:${port}/`);
  server.bindCLIShortcuts();
}
