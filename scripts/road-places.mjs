#!/usr/bin/env node
import {legsFile} from './route-input.mjs';
/**
 * Works out what the game would otherwise work out from every ramp of a section while driving:
 * where each road sign stands, which overpasses the mapped roads replace, how far those roads run from the highway and
 * where a ramp's lane lies on the highway's shoulder.
 *
 *   node scripts/road-places.mjs build   writes src/world/generated/road-places.ts (after road-links.mjs build)
 *   node scripts/road-places.mjs check   fails when it is out of date
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), OUT = join(ROOT, 'src/world/generated/road-places.ts'), HEAD = 'export const PLACES: Readonly<Record<string, { readonly reach: ReadonlyArray<readonly [number, number]>; readonly overpasses: readonly number[]; readonly beside: ReadonlyArray<readonly [number, number, number]>; readonly mouths: ReadonlyArray<readonly [number, number, number]>; readonly signs: string }>> = ';

/** The game with an empty file of places, so that it works everything out itself. */
async function game() {
  const result = await esbuild({
    stdin: { contents: `export { placeRoadSigns } from './src/world/road-signs.ts'; export { highwaySide, linkPavementAt, linkPlans } from './src/world/road-links.ts'; export { replacedOverpasses } from './src/world/highway-structures.ts'; export { loadRaceWorld } from './src/world/race-world.ts';`, resolveDir: ROOT, loader: 'ts' },
    absWorkingDir: ROOT, bundle: true, write: false, format: 'esm', platform: 'node', target: 'node22', logLevel: 'error',
    plugins: [{ name: 'no-places', setup(b) { b.onLoad({ filter: /generated[\\/]road-places\.ts$/ }, () => ({ contents: 'export const PLACES = {};', loader: 'ts' })); } }],
  });
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'));
}
async function work() {
  const m = await game(), legs = JSON.parse(readFileSync(join(ROOT, legsFile), 'utf8')).legs.map(l => ({ prefix: l.servedAt, folder: join(ROOT, l.world) })).sort((a, b) => b.prefix.length - a.prefix.length);
  const fetcher = async input => { const path = String(input), leg = legs.find(l => path.startsWith(l.prefix)); return new globalThis.Response(Uint8Array.from(readFileSync(join(leg.folder, path.slice(leg.prefix.length))))); };
  globalThis.fetch = fetcher;
  const parts = [];
  for (const { world: { route } } of (await m.loadRaceWorld(fetcher)).sections) {
    const signs = new Map(); m.placeRoadSigns(route, undefined, signs);
    // Where a drivable link runs far from the highway: how far, for each 100 m, beyond 200 m.
    const reach = new Map(); for (const g of m.linkPlans(route)) for (const l of g.links) if (l.spec.kind === 'ramp' || l.spec.kind === 'road') for (const r of l.rows) { const near = route.project(r.x, r.z, r.s, 900), k = Math.round(near.chainage / 100) * 100; if (near.distance > 200) reach.set(k, Math.max(reach.get(k) ?? 0, Math.ceil(near.distance))); }
    // Pavement of a ramp or road on either shoulder (the left one of a two-way road), as [chainage, side, its far edge from the route's line], every 20 m.
    const beside = [];
    if (m.linkPlans(route).length) for (let at = 0; at < route.length; at += 20) for (const side of route.twoWayAt(at) ? [1, -1] : [1]) {
      const p = route.sample(at), paved = Math.abs(m.highwaySide(route, at, side).paved), on = d => m.linkPavementAt(route, p.x + Math.cos(p.heading) * d * side, p.z - Math.sin(p.heading) * d * side, at).some(h => Math.abs(h.y - p.y) < 1.5 && !h.plan.spec.meets && h.plan.spec.kind !== 'path' && h.plan.spec.kind !== 'rail');
      if (!on(paved + .6)) continue;
      let far = paved + .6; while (far < paved + 14 && on(far + .2)) far += .2;
      beside.push([at, side, Math.round(far * 10) / 10]);
    }
    // Where a road meets the highway on the level: chainage of its middle there, side, and half its width along the highway, corners included.
    const mouths = m.linkPlans(route).flatMap(g => g.links).filter(l => l.spec.meets).map(l => {
      const rows = l.spec.meets === 'start' ? l.rows : [...l.rows].reverse(), paved = r => [r.left, r.right].map(o => { const q = route.project(r.x + r.nx * o, r.z + r.nz * o, r.s, 60); return [q.chainage, q.lateral]; }), at = [];
      for (const r of rows) { const e = paved(r), side = Math.sign((e[0][1] + e[1][1]) / 2), edge = Math.abs(m.highwaySide(route, r.s, side).paved); if (Math.min(...e.map(q => Math.abs(q[1]))) > edge + 3.5) break; at.push(...e.map(q => q[0])); }
      const low = Math.min(...at), high = Math.max(...at), side = Math.sign(route.project(rows.at(-1).x, rows.at(-1).z, rows.at(-1).s, 200).lateral); return [Math.round((low + high) / 2 * 10) / 10, side, Math.round((high - low) / 2 * 10) / 10];
    }).filter(q => Number.isFinite(q[0]) && q[2] < 60).sort((a, b) => a[0] - b[0]);
    parts.push(`  '${route.id}': { reach: ${JSON.stringify([...reach].sort((a, b) => a[0] - b[0]))}, overpasses: ${JSON.stringify(m.replacedOverpasses(route))}, beside: ${JSON.stringify(beside)}, mouths: ${JSON.stringify(mouths)}, signs: '${JSON.stringify(Object.fromEntries(signs)).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' },`);
    console.log(route.id, signs.size, 'signs', beside.length, 'spots beside ramps', mouths.length, 'roads that meet it');
  }
  return `// Generated by scripts/road-places.mjs from the mapped roads and the sign data. Do not edit.\n${HEAD}{\n${parts.join('\n')}\n};\n`;
}
const command = process.argv[2];
if (command === 'build') writeFileSync(OUT, await work());
else if (command === 'check') { if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== await work()) { console.error('Out of date. Run node scripts/road-places.mjs build'); process.exit(1); } console.log('Places are up to date'); }
else { console.error('Use: node scripts/road-places.mjs build | check'); process.exit(2); }
