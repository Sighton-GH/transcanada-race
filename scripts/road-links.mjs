#!/usr/bin/env node
import {repairHeights} from './leg-guard.mjs';
import {legsFile,config,roadModule} from './route-input.mjs';
/**
 * Real ramps, crossroads and overpasses of Highway 1, from OpenStreetMap to the game.
 *
 *   node scripts/road-links.mjs import tcr-highway-data.bin   keeps the roads near the highway in tools/road-links/highway-1-roads.json.gz
 *   node scripts/road-links.mjs build                         writes src/world/generated/road-links/*.ts
 *   node scripts/road-links.mjs check                         fails when those are out of date
 *
 * The compiler is scripts/road-links/compile.ts; the runtime is src/world/road-links.ts.
 * Data: © OpenStreetMap contributors, ODbL 1.0 (docs/DATA-PROVENANCE.md).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { build as esbuild } from 'esbuild';
import { readHighwayData } from './highway-data.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), EXTRACT = join(ROOT, config.roads), OUT = join(ROOT, 'src/world/generated/road-links');
const LICENCE = 'Open Database License 1.0, © OpenStreetMap contributors';
const TAGS = ['highway', 'ref', 'name', 'oneway', 'lanes', 'lanes:forward', 'lanes:backward', 'bridge', 'tunnel', 'layer', 'junction', 'railway', 'hov', 'hov:lanes', 'access', 'maxspeed', 'man_made', 'destination', 'destination:ref', 'construction', 'surface'];

/** A crest that lifts a car this high at 100 km/h is a fault in the data or the heights. */
const THROWN_M = 1.5;

async function game() {
  const result = await esbuild({
    stdin: { contents: `export {pack7,select as select7} from './src/trials/pack-7'; export { launch } from './src/world/link-profile'; export { compileLinks } from './scripts/road-links/compile.ts'; export { medianConflict, planGroup, crossingsOver, gorePlaces, rowsInTheWay, highwayBridgeAt, groupIndex } from './src/world/road-links.ts'; export { WorldRoute, prepareHopeCorridor } from './src/world/route.ts'; export { loadRaceWorld } from './src/world/race-world.ts'; export { LocalFrame } from './src/world/geodesy.ts'; export { MeshHeights, NaturalGround } from './src/world/natural-ground.ts';`, resolveDir: ROOT, loader: 'ts' },
    absWorkingDir: ROOT, bundle: true, write: false, format: 'esm', platform: 'node', target: 'node22', logLevel: 'error',
  });
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'));
}
/** The seven sections as the game loads them. */
async function sections(m) {
  const legs = JSON.parse(readFileSync(join(ROOT, legsFile), 'utf8')).legs.map(l => ({ prefix: l.servedAt, folder: join(ROOT, l.world) })).sort((a, b) => b.prefix.length - a.prefix.length);
  const fetcher = async input => { const path = String(input), leg = legs.find(l => path.startsWith(l.prefix)); return new globalThis.Response(Uint8Array.from(readFileSync(join(leg.folder, path.slice(leg.prefix.length))))); };
  globalThis.fetch = fetcher;
  return (await m.loadRaceWorld(fetcher)).sections;
}

/** The land of a section as its tiles have it, before any road shapes it (src/world/natural-ground.ts), in heights above the ellipsoid as the links' points have them. */
function landOf(m, section) {
  const route = section.world.route, folder = join(ROOT, JSON.parse(readFileSync(join(ROOT, legsFile), 'utf8')).legs.find(l => l.servedAt === section.leg.servedAt).world), tiles = JSON.parse(readFileSync(join(folder, 'stream-pilot/manifest.json'), 'utf8')).tiles, made = new Map();
  const mesh = i => {
    if (!tiles[i]) return undefined; if (made.has(i)) return made.get(i);
    const data = JSON.parse(gunzipSync(readFileSync(join(folder, 'stream-pilot', tiles[i].path.split('/').at(-1))))), o = data.pilotMeshOrigin, t = data.pilotSurfaces.find(p => p.kind === 'terrain'), place = new m.LocalFrame(o).transformTo(route.frame), positions = new Float32Array(t.positions.length);
    for (let k = 0; k < positions.length; k += 3) { const p = place.point({ x: t.positions[k], y: t.positions[k + 1], z: t.positions[k + 2] }); positions[k] = p.x; positions[k + 1] = p.y; positions[k + 2] = p.z; }
    const own = { positions, indices: t.indices, anchor: { x: 0, y: 0, z: 0 } }, out = { own, heights: new m.MeshHeights(own) }; made.set(i, out); return out;
  };
  const grounds = new Map();
  return (x, z, s) => {
    let i = tiles.findIndex(t => s < t.endChainage); if (i < 0) i = tiles.length - 1;
    if (!grounds.has(i)) grounds.set(i, new m.NaturalGround(mesh(i).heights, mesh(i).own, [mesh(i - 1), mesh(i + 1)].filter(Boolean).map(t => t.heights), (a, b) => section.world.terrain.sampleHeight(a, b)));
    const y = grounds.get(i).at(x, z)?.height; return y === undefined ? undefined : route.frame.toGlobal({ x, y, z }).height;
  };
}

async function importData(file) {
  const data = readHighwayData(file), m = await game(), near = [];
  for (const section of await sections(m)) { const r = section.world.route; for (let s = 0; s <= r.length; s += 150) { const p = r.sample(s), g = r.frame.toGlobal(p); near.push([g.lat, g.lon]); } }
  const cells = new Map(), key = (a, b) => `${Math.floor(a / .01)},${Math.floor(b / .016)}`; for (const p of near) { const k = key(...p); cells.set(k, [...(cells.get(k) ?? []), p]); }
  const distance = (lat, lon) => { let best = Infinity; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of cells.get(key(lat + i * .01, lon + j * .016)) ?? []) best = Math.min(best, Math.hypot((p[0] - lat) * 111200, (p[1] - lon) * 111320 * Math.cos(lat * Math.PI / 180))); return best; };
  const ways = [], nodes = [], seen = new Set(), missing = { height: 0 };
  for (const e of data.elements('roads')) {
    const k = `${e.type}${e.id}`; if (seen.has(k)) continue; seen.add(k);
    const tags = Object.fromEntries(TAGS.filter(t => e.tags?.[t] !== undefined).map(t => [t, String(e.tags[t])]));
    if (e.type === 'node') { if (['motorway_junction', 'stop', 'traffic_signals', 'give_way'].includes(e.tags?.highway) && distance(e.lat, e.lon) < 800) nodes.push({ id: e.id, tags, at: [r6(e.lat), r6(e.lon)] }); continue; }
    if (e.type !== 'way' || !(tags.highway || tags.railway) || !e.geometry?.length || !e.geometry.some(g => distance(g.lat, g.lon) < 800)) continue;
    const points = [], ids = [];
    e.geometry.forEach((g, i) => {
      const a = e.geometry[i - 1], n = a ? Math.ceil(Math.hypot((g.lat - a.lat) * 111200, (g.lon - a.lon) * 71000) / 40) : 1;
      for (let j = a ? 1 : n; j <= n; j++) { const t = j / n, lat = a ? a.lat + (g.lat - a.lat) * t : g.lat, lon = a ? a.lon + (g.lon - a.lon) * t : g.lon, h = data.sample(lat, lon); if (h === undefined) missing.height++; points.push([r6(lat), r6(lon), !Number.isFinite(h) ? null : Math.round(h * 10) / 10]); ids.push(j === n ? e.nodes[i] : -1); }
    });
    try{repairHeights(points);}catch(error){throw Error("Way "+e.id+": "+error.message);}
    ways.push({ id: e.id, tags, nodes: ids, points });
  }
  /** Height of the land at the road itself, every 200 m of each section, to tie the two height systems together. */
  const land = {};
  for (const section of await sections(m)) { const r = section.world.route, list = []; for (let s = 0; s <= r.length; s += 200) { const g = r.frame.toGlobal(r.sample(s)), h = data.sample(g.lat, g.lon); list.push(h === undefined ? null : Math.round(h * 10) / 10); } land[r.id] = list; }
  ways.sort((a, b) => a.id - b.id); nodes.sort((a, b) => a.id - b.id);
  mkdirSync(dirname(EXTRACT), { recursive: true });
  const text = JSON.stringify({ schema: 1, licence: LICENCE, attribution: '© OpenStreetMap contributors', made: data.made, source: data.osm.find(o => o.osm3s?.source)?.osm3s.source ?? 'Overpass API', heights: 'Terrain Tiles on AWS Open Data', land, nodes, ways });
  const bytes = gzipSync(text, { level: 9 }); writeFileSync(EXTRACT, bytes);
  console.log(`${ways.length} roads and ${nodes.length} nodes kept, ${(bytes.length / 1e6).toFixed(2)} MB; ${missing.height} points without a height`);
}
/** A string in single quotes, so the JSON's own quotes need no escapes. */
const literal = text => `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const r6 = v => Math.round(v * 1e6) / 1e6;
const middle = v => { const s = v.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };

/** The extract keeps the land's height along the road as the package drew it. From Vancouver to Hope the
 * road has moved to the other carriageway since: there the mapped way it follows gives the height. */
function landOnLine(route, data) {
  const ways = new Map(data.ways.map(w => [`OSM:way:${w.id}`, w]));
  return data.land[route.id].map((h, k) => {
    const p = route.sample(k * 200), way = ways.get(p.sourceId); if (!way) return h;
    let best = Infinity, height = h; const c = Math.cos(p.lat * Math.PI / 180);
    for (let j = 1; j < way.points.length; j++) {
      const [a, b] = [way.points[j - 1], way.points[j]], u = (b[1] - a[1]) * c, v = b[0] - a[0], x = (p.lon - a[1]) * c, y = p.lat - a[0];
      const t = Math.max(0, Math.min(1, (x * u + y * v) / (u * u + v * v || 1))), d = Math.hypot(x - t * u, y - t * v);
      if (d < best) { best = d; height = Math.round((a[2] + (b[2] - a[2]) * t) * 10) / 10; }
    }
    return height;
  });
}
async function compileAll(log = () => {}) {
  const data = JSON.parse(gunzipSync(readFileSync(EXTRACT))), m = await game(), files = new Map(), reports = [];
  for(const way of data.ways)if(way.points.some(p=>!Number.isFinite(p[2]))){
    const count=repairHeights(way.points);
    log(way.id+': interpolated '+count+' missing elevations');
  }
  if(process.env.TCR_PACK7)Object.assign(m.pack7,m.select7('?try='+process.env.TCR_PACK7));
  for (const section of await sections(m)) {
    const route = section.world.route, land = config.correctGroundLegs?.includes(section.leg.id) ? landOnLine(route,data) : data.land[route.id];
    // The route's own heights less the land's, taken over 1 km and kept near the section's usual difference.
    const diff = land.map((h, k) => h === null || route.sample(k * 200).structure !== 'road' ? NaN : route.frame.toGlobal(route.sample(k * 200)).height - h), usual = middle(diff) || 0;
    const at = diff.map((_, k) => Math.max(usual - 12, Math.min(usual + 12, middle(diff.slice(Math.max(0, k - 2), k + 3)) || usual)));
    const box = { a: Infinity, b: -Infinity, c: Infinity, d: -Infinity }; for (let s = 0; s <= route.length; s += 500) { const g = route.frame.toGlobal(route.sample(s)); box.a = Math.min(box.a, g.lat); box.b = Math.max(box.b, g.lat); box.c = Math.min(box.c, g.lon); box.d = Math.max(box.d, g.lon); }
    const ways = data.ways.filter(w => w.points.some(p => p[0] > box.a - .02 && p[0] < box.b + .02 && p[1] > box.c - .03 && p[1] < box.d + .03));
    route.addedBridges = []; // the package as it came
    const { groups, edges, report } = m.compileLinks(route, { ways, nodes: data.nodes, ground: landOf(m, section), raise: s => at[Math.max(0, Math.min(at.length - 1, Math.round(s / 200)))] });
    route.addedBridges = report.bridges;
    // Drawn once here: a short ramp that would have to be a ramp of stairs goes, and what the signs and structures ask of the whole route is kept with the data.
    /** Whether a small service road runs into another road's side with a ledge between them. */
    const stepsOnto = (plan, l) => { const others = plan.links.filter(o => o !== l), all = m.groupIndex({ ...plan, links: others }); return l.rows.some(r => all.at(r.x, r.z, 3).some(h => h.plan.spec.kind !== 'path' && h.plan.spec.kind !== 'rail' && Math.abs(h.y - r.y) > .35 && Math.abs(h.y - r.y) < 3)); };
    for (const g of groups) {
      let plan = m.planGroup(route, g);
      const steep = plan.links.filter(l => l.spec.kind === 'ramp' && (l.grade > .2 || l.grade > .16 && stepsOnto(plan, l)) && l.rows.filter(row => !row.beside).length * 5 < 160).map(l => l.spec.id);
      if (steep.length) { g.links = g.links.filter(l => !steep.includes(l.id)); report.notes.push(`${steep.join(', ')} at km ${(g.fromM / 1000).toFixed(1)} left out: a short ramp, too steep at the drawn heights or a ledge on the road it runs into`); plan = m.planGroup(route, g); }
      // So does a short road that would have to be a stair to reach the highway: it stays painted on the ground.
      const stairs = plan.links.filter(l => l.spec.meets && l.grade > .22 || l.spec.plain && !l.spec.meets && !l.spec.bridges && (l.grade > .2 || stepsOnto(plan, l))).map(l => l.spec.id);
      if (stairs.length) { g.links = g.links.filter(l => !stairs.includes(l.id)); for (const l of g.links) for (const end of ['startsOn', 'endsOn']) if (stairs.includes(l[end])) delete l[end]; report.notes.push(`${stairs.join(', ')} at km ${(g.fromM / 1000).toFixed(1)} left out: too steep between the highway and the land`); plan = m.planGroup(route, g); }
      for (let k = 0; k < 10; k++) {
        const wrong = plan.links.filter(l => m.rowsInTheWay(route, l).length); if (!wrong.length) break;
        // A road that runs into the lanes from one side at their height meets the highway there: it ends at the edge.
        const meets = wrong.filter(l => l.spec.kind === 'road' && !l.spec.meets && !l.spec.oneway && ![-25, 0, 25].some(o => m.highwayBridgeAt(route, m.rowsInTheWay(route, l)[0].s + o))).flatMap(l => { const way = m.rowsInTheWay(route, l), at = [l.rows.indexOf(way[0]), l.rows.length - 1 - l.rows.indexOf(way.at(-1))], end = at[0] <= 4 ? 'start' : at[1] <= 4 ? 'end' : ''; return end ? [[l.spec.id, end]] : []; });
        if (meets.length) { for (const [id, end] of meets) { const l = g.links.find(q => q.id === id); l.meets = end; delete l[end === 'start' ? 'startsOn' : 'endsOn']; } report.notes.push(`${meets.map(q => q[0]).join(', ')} at km ${(g.fromM / 1000).toFixed(1)} meets the highway on the level`); plan = m.planGroup(route, g); continue; }
        const bad = wrong.map(l => l.spec.id);
        g.links = g.links.filter(l => !bad.includes(l.id)); for (const l of g.links) for (const end of ['startsOn', 'endsOn']) if (bad.includes(l[end])) delete l[end];
        report.notes.push(`${bad.join(', ')} at km ${(g.fromM / 1000).toFixed(1)} left out: no room over or under the highway as drawn`); plan = m.planGroup(route, g);
      }
      // Refit after each deletion. A host removed in one round changes the
      // junction constraints of every dependant in the next.
      for(;;){
        const conflicts=new Set();
        for(const l of plan.links){
          const fault=m.medianConflict(route,l);
          if(fault){conflicts.add(l.spec.id);report.notes.push(l.spec.id+' at km '+(fault.s/1000).toFixed(3)+' '+fault.reason);}
        }
        const kept=new Set(plan.links.filter(l=>!conflicts.has(l.spec.id)).map(l=>l.spec.id));
        const lost=g.links.filter(l=>!kept.has(l.id));
        if(!lost.length)break;
        for(const l of lost)if(!conflicts.has(l.id))report.notes.push(l.id+' at km '+(g.fromM/1000).toFixed(3)+' omitted: infeasible profile, missing host or degenerate draft');
        g.links=g.links.filter(l=>kept.has(l.id));
        plan=m.planGroup(route,g);
      }
      for(const link of plan.links){
        if(!['road','ramp'].includes(link.spec.kind))continue;
        // A road that throws a car stops the build: mend its heights or leave it out by name.
        const {worst,station}=[false,true].map(back=>m.launch(link.rows,100,back)).sort((a,b)=>b.worst-a.worst)[0], km=(link.rows[station].s/1000).toFixed(3);
        if(worst>THROWN_M)throw Error(`${route.id} ${link.spec.id} at km ${km} throws a car ${worst.toFixed(1)} m into the air at 100 km/h`);
        if(worst>.3)report.notes.push(`${link.spec.id} at km ${km}: a crest that lifts a car ${worst.toFixed(1)} m at 100 km/h`);
        if(link.rows.some((r,i,a)=>r.bridge&&!a[i-1]?.bridge&&!a[i+1]?.bridge))
          report.notes.push(link.spec.id+': a bridge of one station');
      }
      g.over = m.crossingsOver(route, plan).map(v => Math.round(v)); g.noses = m.gorePlaces(route, plan).map(([exit, s, lateral, against]) => [exit, Math.round(s * 10) / 10, Math.round(lateral * 100) / 100, against]);
    }
    const leg = JSON.parse(readFileSync(join(ROOT, legsFile), 'utf8')).legs.find(l => l.servedAt === section.leg.servedAt);
    const name = roadModule(leg);
    if (!name || files.has(name+'.ts')) throw Error('Missing or duplicate road module for '+route.id);
    files.set(`${name}.ts`, `// Generated by scripts/road-links.mjs from ${config.roads}. Do not edit.\n// © OpenStreetMap contributors, Open Database License 1.0.\n/** Read when the section is first asked for (src/world/road-link-data.ts). */\nexport const LINKS = { routeId: '${route.id}', bridges: ${JSON.stringify(report.bridges)} as Array<[number, number]>, json: ${literal(JSON.stringify({ routeId: route.id, licence: LICENCE, source: 'OpenStreetMap', edges, groups: groups.map(g => ({ ...g, edges: [] })) }))} };\n`);
    reports.push({ name, route: route.id, groups, report, usual });
    log(`${name}: ${groups.length} places, ${report.ramps} ramps, ${report.links} links; heights ${usual.toFixed(1)} m apart`); for (const n of report.notes) log(`  ${n}`);
    if (process.env.TCR_CROSSINGS) for (const c of report.crossings) log(`X ${name} ${(c.s / 1000).toFixed(2)} ${c.over ? 'over' : 'under'} ${c.mainBridge ? 'main-bridge' : ''} ${route.sample(c.s).structure} ${c.kind} ${c.name}`);
  }
  return { files, reports };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [, , command, file] = process.argv;
  if (command === 'import' && file) await importData(file);
  else if (command === 'build') { const { files } = await compileAll(console.log); mkdirSync(OUT, { recursive: true }); for (const [name, text] of files) { writeFileSync(join(OUT, name), text); console.log(name, `${(text.length / 1024).toFixed(0)} KB, ${(gzipSync(text).length / 1024).toFixed(0)} KB zipped`); } }
  else if (command === 'check') {
    if (!existsSync(EXTRACT)) { console.log('No mapped roads yet'); process.exit(0); }
    const { files } = await compileAll(), have = existsSync(OUT) ? readdirSync(OUT) : [];
    const stale = [...files].filter(([name, text]) => !have.includes(name) || readFileSync(join(OUT, name), 'utf8') !== text).map(([name]) => name);
    if (stale.length) { console.error(`Out of date: ${stale.join(', ')}. Run node scripts/road-links.mjs build`); process.exit(1); } console.log('Mapped roads are up to date');
  } else { console.error('Use: node scripts/road-links.mjs import <tcr-highway-data.bin> | build | check'); process.exit(2); }
}
