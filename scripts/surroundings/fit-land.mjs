#!/usr/bin/env node
import {config,legsFile} from '../route-input.mjs';
/**
 * Fits the mapped land to the highway as the game draws it (land-fit.ts; docs/SURROUNDINGS.md).
 *
 *   node scripts/surroundings/fit-land.mjs build     writes the land cells the game reads and their index
 *   node scripts/surroundings/fit-land.mjs check     fails when those are out of date
 *   node scripts/surroundings/fit-land.mjs keep      keeps the cells now in the world folders as the mapped ones
 *
 * The cells as mapped are in tools/surroundings/land-cells.json.gz: `npm run surroundings:build` puts them there.
 * Run it after road-links:build, since streets give way to the roads that builds.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { build as esbuild } from 'esbuild';
import { ROOT } from '../osm/roadside-common.mjs';
import { SECTIONS, clampOutline, clipLine } from './land-common.mjs';
import { supplementWaterways } from './waterway-supplements.mjs';
import { supplementWaterRelations } from './water-relation-supplements.mjs';
import { supplementThingStyles } from './thing-style-supplements.mjs';

const MAPPED = resolve(ROOT, config.mappedCells??'tools/surroundings/land-cells.json.gz'), INDEX = resolve(ROOT, 'src/world/generated/land-cells.ts'), ROADS = resolve(ROOT, config.roads);
const fileOf = (key, sha256) => `cell-${key.replace(',', '_').replaceAll('-', 'm')}-${sha256.slice(0, 12)}.json`;

/** Keeps cells as mapped: { routeId: { 'i,j': cell } }. */
export function keepMapped(cells) { writeFileSync(MAPPED, gzipSync(JSON.stringify(cells), { level: 9 })); }
async function game() {
  const result = await esbuild({ stdin: { contents: `export { fitLand } from './scripts/surroundings/land-fit.ts'; export { loadRaceWorld } from './src/world/race-world.ts'; export { LAND_CELLS } from './src/world/generated/land-cells.ts';`, resolveDir: ROOT, loader: 'ts' }, absWorkingDir: ROOT, bundle: true, write: false, format: 'esm', platform: 'node', target: 'node22', logLevel: 'error' });
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'));
}
async function sectionsOf(m) {
  const legs = JSON.parse(readFileSync(join(ROOT, legsFile), 'utf8')).legs.map(l => ({ prefix: l.servedAt, folder: join(ROOT, l.world) })).sort((a, b) => b.prefix.length - a.prefix.length);
  const fetcher = async input => { const path = String(input), leg = legs.find(l => path.startsWith(l.prefix)); return new globalThis.Response(Uint8Array.from(readFileSync(join(leg.folder, path.slice(leg.prefix.length))))); };
  globalThis.fetch = fetcher; return (await m.loadRaceWorld(fetcher)).sections.map(s => s.world.route);
}
/** Every section's fitted cells as files: { folder, routeId, files: Map(key, { name, text, sha256 }) }. */
export async function fitAll(log = () => {}, only) {
  const m = await game(), routes = await sectionsOf(m), mapped = JSON.parse(gunzipSync(readFileSync(MAPPED))), roads = JSON.parse(gunzipSync(readFileSync(ROADS))).ways, supplements = JSON.parse(readFileSync(resolve(ROOT, 'tools/surroundings/waterway-supplements.json'), 'utf8')), styles = JSON.parse(readFileSync(resolve(ROOT,'tools/surroundings/thing-style-supplements.json'),'utf8')), waterRelations=JSON.parse(readFileSync(resolve(ROOT,'tools/surroundings/water-relation-supplements.json'),'utf8')), out = [];
  for (const [n, route] of routes.entries()) {
    if (only && !only.includes(SECTIONS[n].id)) continue;
    const box = [Infinity, -Infinity, Infinity, -Infinity]; for (let s = 0; s <= route.length; s += 500) { const g = route.frame.toGlobal(route.sample(s)); box[0] = Math.min(box[0], g.lat); box[1] = Math.max(box[1], g.lat); box[2] = Math.min(box[2], g.lon); box[3] = Math.max(box[3], g.lon); }
    const near = roads.filter(w => w.points.some(p => p[0] > box[0] - .02 && p[0] < box[1] + .02 && p[1] > box[2] - .03 && p[1] < box[3] + .03));
    const cellsAsMapped=mapped[route.id];
    for(const q of supplementWaterRelations(route,cellsAsMapped,waterRelations))log(`Mapped water relation ${q.relation}: restored ${q.rings} closed rings in ${q.key}`);
    const additions=supplementWaterways(route,cellsAsMapped,supplements);
    for(const q of additions) log(`Mapped waterway ${q.way}: ${q.count} missing runs in ${q.key}, ${q.metres.toFixed(1)} m`);
    for(const style of supplementThingStyles(route,cellsAsMapped,styles))log(`Mapped object ${style.way}: source-supported exterior style in ${style.key}`);
    const { cells, counts } = m.fitLand(route, cellsAsMapped, near, { clamp: clampOutline, clipLine }), files = new Map();
    for (const [key, cell] of Object.entries(cells)) { const text = JSON.stringify(cell), sha256 = createHash('sha256').update(text).digest('hex'); files.set(key, { name: fileOf(key, sha256), text, sha256 }); }
    out.push({ routeId: route.id, folder: resolve(ROOT, SECTIONS[n].world, 'land'), files });
    log(`${SECTIONS[n].id.padEnd(24)} ${files.size} cells, ${([...files.values()].reduce((a, f) => a + f.text.length, 0) / 1e6).toFixed(2)} MB; ${counts.moved} lines moved, up to ${counts.most.toFixed(0)} m; ${(counts.hidden / 1000).toFixed(1)} km of streets under built roads, ${(counts.added / 1000).toFixed(1)} km of roads added, ${counts.joined} ends joined`);
  }
  return out;
}
const indexed = list => JSON.stringify(Object.fromEntries(list.map(s => [s.routeId, Object.fromEntries([...s.files].map(([key, f]) => [key, [f.sha256, Buffer.byteLength(f.text)]]))]))).replaceAll('},"', '},\n "');
const CELLS = /(export const LAND_CELLS: [^=]*= )[\s\S]*?;\n(?=\/\*\*)/;

export async function writeFitted(log) {
  const list = await fitAll(log);
  for (const { folder, files } of list) {
    mkdirSync(folder, { recursive: true }); const wanted = new Set([...files.values()].map(f => f.name));
    for (const f of files.values()) if (!existsSync(join(folder, f.name))) writeFileSync(join(folder, f.name), f.text);
    for (const old of readdirSync(folder)) if (!wanted.has(old)) unlinkSync(join(folder, old));
  }
  writeFileSync(INDEX, readFileSync(INDEX, 'utf8').replace(CELLS, (_, head) => `${head}${indexed(list)};\n`));
}
async function main([command]) {
  if (command === 'keep') { const m = await game(), kept = {}; for (const [routeId, index] of Object.entries(m.LAND_CELLS)) { const section = SECTIONS.find(s => existsSync(join(ROOT, s.world, 'land', fileOf(...Object.entries(index).map(([k, v]) => [k, v[0]])[0])))); kept[routeId] = Object.fromEntries(Object.entries(index).map(([key, [sha]]) => [key, JSON.parse(readFileSync(join(ROOT, section.world, 'land', fileOf(key, sha)), 'utf8'))])); } keepMapped(kept); return; }
  if (command === 'build') return writeFitted(console.log);
  if (command === 'check') { const text = indexed(await fitAll()), now = CELLS.exec(readFileSync(INDEX, 'utf8'))?.[0] ?? ''; if (!now.includes(text)) { console.error('Out of date: the land cells. Run node scripts/surroundings/fit-land.mjs build'); process.exit(1); } console.log('The land fits the roads'); return; }
  console.error('Use: node scripts/surroundings/fit-land.mjs build | check | keep'); process.exit(2);
}
if (process.argv[1]?.endsWith('fit-land.mjs')) await main(process.argv.slice(2));
