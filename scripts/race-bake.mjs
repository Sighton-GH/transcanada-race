#!/usr/bin/env node
/**
 * Bakes the whole race road into what the game reads at its start (src/race/bake.ts):
 *
 *   npm run race:bake     writes assets/geodata/race/line-<sha16>.bin, tiles-<sha16>.json and
 *                         src/race/generated/race-index.ts
 *   npm run race:check    works it out again and says whether they are current
 *
 * Saves name the road by its identity (the routeHash of the index). Before the bake gives the road another one it
 * wants the present one in src/race/older-routes.ts, and writes nothing until it is there. A road that was never
 * online has no saves: `npm run race:bake -- --unreleased` replaces it without.
 *
 * Run it after anything it is made from has changed: a section package, a companions-*.json or water-*.json file
 * beside one, tools/legs/highway-1-legs.json (npm run legs:build), or the frame, easing or join code. A section
 * whose companion file is missing is baked without it (the index says null) and takes it up in the next run.
 */
/* global Response */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { build } from 'esbuild';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const RACE_FOLDER = 'assets/geodata/race';
export const INDEX_MODULE = 'src/race/generated/race-index.ts';
export const OLDER_ROUTES = 'src/race/older-routes.ts';
const sha256 = data => createHash('sha256').update(data).digest('hex');

/** Every leg of the race with the folder of its package, in road order. */
export function legFolders(spec = 'tools/legs/highway-1-legs.json') {
  return JSON.parse(readFileSync(resolve(ROOT, spec), 'utf8')).legs.map(leg => ({ id: leg.id, servedAt: leg.servedAt, folder: resolve(ROOT, leg.world) }));
}
/** A section's companions-<sha16>.json or water-<sha16>.json: { url, bytes }, or null while there is none. */
export function besideFile(folder, kind) {
  const found = readdirSync(folder).filter(name => new RegExp(`^${kind}-[0-9a-f]{16}\\.json$`).test(name));
  if (found.length > 1) throw new Error(`${folder} has ${found.length} ${kind} files; run the builder of that file to clear the old ones`);
  if (!found.length) return null;
  const bytes = readFileSync(join(folder, found[0]));
  if (!found[0].includes(sha256(bytes).slice(0, 16))) throw new Error(`${join(folder, found[0])} does not match the checksum in its name`);
  return { url: `/world/${found[0]}`, bytes: new Uint8Array(bytes) };
}
/** Reads /world/... from the package folders, as the built game serves it. */
export function worldFetch(legs) {
  const folders = [...legs].sort((a, b) => b.servedAt.length - a.servedAt.length);
  return async input => {
    const path = String(input), leg = folders.find(l => path.startsWith(l.servedAt));
    if (!leg || path.includes('..')) throw new Error(`Unexpected world URL ${path}`);
    return new Response(new Uint8Array(readFileSync(join(leg.folder, path.slice(leg.servedAt.length)))));
  };
}
/** Compressed the same way on every system. */
export function gzip(bytes) { const out = gzipSync(bytes, { level: 9 }); out[9] = 255; return new Uint8Array(out); }

/** Bundles the game's own bake code and runs it over the packages. */
export async function bake() {
  const out = mkdtempSync(join(tmpdir(), 'race-bake-'));
  try {
    const file = join(out, 'bake.mjs');
    await build({ stdin: { contents: "export { bakeRace, indexModule } from './src/race/bake'; export { loadRaceWorld } from './src/world/race-world';", resolveDir: ROOT, loader: 'ts' },
      bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: file, logLevel: 'error', define: { 'import.meta.env': '{}' },
      banner: { js: "import { createRequire as __r } from 'node:module'; const require = __r(import.meta.url);" } });
    const { bakeRace, indexModule, loadRaceWorld } = await import(pathToFileURL(file).href);
    const legs = legFolders(), folders = new Map(legs.map(leg => [leg.id, leg.folder]));
    const made = await bakeRace(await loadRaceWorld(worldFetch(legs)), { beside: async (id, kind) => besideFile(folders.get(id), kind), gzip });
    return { ...made, module: indexModule(made.index) };
  } finally { rmSync(out, { recursive: true, force: true }); }
}

function summary({ index, files }) {
  const without = kind => index.sections.filter(s => !s[kind] && s.offsetM > 943_000).map(s => s.routeId.replace(/^hwy1-|-dev-v1$/g, ''));
  console.log(`${index.sections.length} sections, ${(index.lengthM / 1000).toFixed(3)} km, route ${index.routeHash.slice(0, 16)}`);
  for (const { name, bytes } of files) console.log(`  ${name}  ${(bytes.length / 1e6).toFixed(2)} MB`);
  for (const kind of ['companions', 'water']) { const missing = without(kind); console.log(missing.length ? `  no ${kind} file yet: ${missing.join(', ')}` : `  every section beyond Banff has its ${kind} file`); }
}
/** The identity the index gives the road now, if the bake is about to replace it and older-routes.ts does not have it: the saves that name it would be refused. */
export function forgottenRoad(indexModule, olderRoutes, nextHash) {
  const hash = /^ {2}routeHash: "([0-9a-f]{64})"/m.exec(indexModule)?.[1];
  return !hash || hash === nextHash || olderRoutes.includes(`'${hash}'`) ? null : hash;
}
async function main(command, option) {
  if ((command !== 'build' && command !== 'check') || (option !== undefined && (command !== 'build' || option !== '--unreleased'))) { console.error('usage: race-bake.mjs build [--unreleased] | check'); return 2; }
  const made = await bake(), folder = resolve(ROOT, RACE_FOLDER), module = resolve(ROOT, INDEX_MODULE);
  if (command === 'build') {
    const forgotten = option || !existsSync(module) ? null : forgottenRoad(readFileSync(module, 'utf8'), readFileSync(resolve(ROOT, OLDER_ROUTES), 'utf8'), made.index.routeHash);
    if (forgotten) {
      console.error(`The road gets another identity, and saved drives name the one it has now. Nothing was written.
Add it at the end of OLDER_ROUTE_HASHES in ${OLDER_ROUTES}, so that they still load, and run this again:
  '${forgotten}',
If the road as it is now was never online: npm run race:bake -- --unreleased`);
      return 1;
    }
    mkdirSync(folder, { recursive: true });
    for (const { name, bytes } of made.files) if (!existsSync(join(folder, name))) writeFileSync(join(folder, name), bytes);
    for (const name of readdirSync(folder)) if (/^(line-[0-9a-f]{16}\.bin|tiles-[0-9a-f]{16}\.json)$/.test(name) && !made.files.some(f => f.name === name)) unlinkSync(join(folder, name));
    writeFileSync(module, made.module);
    summary(made);
    return 0;
  }
  // Another zlib may pack the same line into other bytes: the line itself is compared.
  const errors = [], current = existsSync(module) ? readFileSync(module, 'utf8').replace(/\r\n/g, '\n') : '';
  const comparable = text => text.replace(/^ {2}line: .*$/m, '');
  if (comparable(current) !== comparable(made.module)) errors.push(`${INDEX_MODULE} is out of date`);
  const named = /line: (\{.*?\}),?$/m.exec(current), line = named && JSON.parse(named[1]);
  if (!line || line.contentSha256 !== made.index.line.contentSha256) errors.push('the baked line is out of date');
  else {
    const file = join(folder, line.url.split('/').at(-1));
    if (!existsSync(file) || sha256(readFileSync(file)) !== line.sha256 || sha256(gunzipSync(readFileSync(file))) !== line.contentSha256) errors.push(`${file} is missing or damaged`);
  }
  const road = join(folder, made.files[1].name);
  if (!existsSync(road) || sha256(readFileSync(road)) !== made.index.road.sha256) errors.push(`${road} is missing or out of date`);
  if (errors.length) { console.error(errors.join('\n') + '\nrun npm run race:bake'); return 1; }
  summary(made); console.log('current');
  return 0;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv[2], process.argv[3]);
