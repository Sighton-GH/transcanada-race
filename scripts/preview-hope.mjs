// Builds (and by default previews) the Horseshoe Bay to Hope road. scripts/build.mjs uses it for the normal build.
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build, preview } from 'vite';

const opening = process.argv.includes('--opening');
// --world <folder>: another development world package, e.g. a Highway 1 leg beyond Hope
// (scripts/hwy1/build-leg.mjs). Its files are checked against its own manifests.
const worldArg = process.argv.indexOf('--world'), other = worldArg > 0 ? process.argv[worldArg + 1] : undefined;
const port = opening ? 4178 : other ? 4180 : 4179;
const source = other ?? (opening ? 'assets/geodata/hope-opening/fixture-hope-opening/world' : 'assets/geodata/hope-drive/world');
async function checked(path, hash) {
  const bytes = await readFile(join(source, path));
  if (hash !== undefined && createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error('Unexpected Hope preview asset ' + path);
  return bytes;
}
const world = JSON.parse(await checked('route-manifest.json', other ? undefined : opening ? 'ce4bafde4ae8575d2b9850ebcb1df17d7bab37b3017ba7b840244e79dfdba095' : '57dc719195cbc8b8299c6012da892837255ebc985dcee2e04add221028fcc4b0'));
const stream = JSON.parse(await checked('stream-pilot/manifest.json', other ? undefined : opening ? '12fe586516047d51000a3de751354875a6ed459c4b82dd61b116fd59e57b474f' : '6eb68ae80c6c8f77d385cca5375797c9e95d8d319b152b7818df0ff35081afb2'));
for (const asset of [world.route, world.terrain]) await checked(asset.url.slice('/world/'.length), asset.sha256);
for (const tile of stream.tiles) await checked(tile.path.slice('world/'.length), tile.sha256);

await mkdir('artifacts/temp', {recursive: true});
const outDir = process.env.TCR_HOPE_OUT || await mkdtemp('artifacts/temp/hope-preview-');
process.env.VITE_TCR_ENABLE_WORLD_PILOT = 'handoff';
process.env.TCR_BROWSER_DIST = outDir;
await build({build: {outDir, emptyOutDir: true}, logLevel: 'warn'});
await cp(source, join(outDir, 'world'), {recursive: true});
await import('./build-manifest.mjs');
console.log((other ? world.title : 'Horseshoe Bay to Hope') + ' build in ' + outDir);
if (!process.argv.includes('--build-only')) {
  const server = await preview({build: {outDir}, preview: {host: '127.0.0.1', port, strictPort: true}});
  console.log(`${world.title}\nhttp://127.0.0.1:${port}/`);
  server.bindCLIShortcuts();
}
