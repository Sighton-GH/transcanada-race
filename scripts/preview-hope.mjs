// Local development only. Keep the default distribution and saved journeys separate.
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build, preview } from 'vite';

const source = 'assets/geodata/hope-opening/fixture-hope-opening/world';
async function checked(path, hash) {
  const bytes = await readFile(join(source, path));
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error('Unexpected Hope preview asset ' + path);
  return bytes;
}
const world = JSON.parse(await checked('route-manifest.json', 'ce4bafde4ae8575d2b9850ebcb1df17d7bab37b3017ba7b840244e79dfdba095'));
const stream = JSON.parse(await checked('stream-pilot/manifest.json', '12fe586516047d51000a3de751354875a6ed459c4b82dd61b116fd59e57b474f'));
for (const asset of [world.route, world.terrain]) await checked(asset.url.slice('/world/'.length), asset.sha256);
for (const tile of stream.tiles) await checked(tile.path.slice('world/'.length), tile.sha256);

await mkdir('artifacts/temp', {recursive: true});
const outDir = await mkdtemp('artifacts/temp/hope-preview-');
process.env.VITE_TCR_ENABLE_WORLD_PILOT = 'handoff';
process.env.TCR_BROWSER_DIST = outDir;
await build({build: {outDir}, logLevel: 'warn'});
await cp(source, join(outDir, 'world'), {recursive: true});
await import('./build-manifest.mjs');
console.log('Hope development build in ' + outDir);
if (!process.argv.includes('--build-only')) {
  const server = await preview({build: {outDir}, preview: {host: '127.0.0.1', port: 4178, strictPort: true}});
  console.log('Horseshoe Bay • 15.403 km development preview\nhttp://127.0.0.1:4178/?stream-pilot');
  server.bindCLIShortcuts();
}
