#!/usr/bin/env node
/**
 * Highway 1 structures from the BC Ministry of Transportation and Transit road structure
 * inventory (WHSE_IMAGERY_AND_BASE_MAPS.MOT_ROAD_STRUCTURE_SP, Open Government Licence -
 * British Columbia): the bridges that carry roads, paths and railways over the highway, and
 * the Cassiar Tunnel.
 *
 *   node scripts/highway-structures.mjs fetch   (needs openmaps.gov.bc.ca; writes the source file)
 *   node scripts/highway-structures.mjs build   (source file + route -> generated module)
 *   node scripts/highway-structures.mjs check   (fails when the generated module is out of date)
 *
 * The source file keeps every inventory record within SOURCE_BUFFER_M of the Horseshoe Bay to
 * Hope route, unchanged. `build` reads it with the packaged route and writes
 * src/world/generated/hope-highway-1-structures.ts. See docs/HIGHWAY-STRUCTURES.md.
 *
 * How a record becomes a structure:
 *  - The inventory draws each structure on every road it touches. A structure over Highway 1
 *    has records on the highway's carriageway lines (running along the route) and on the
 *    road it carries (running across it). The along-route records give where the deck
 *    crosses and how wide it is along the highway; each across record longer than
 *    MIN_DECK_M gives a deck's line, skew and length.
 *  - Records running across the route that have no along-route record are roads under a
 *    Highway 1 bridge, and are left out (the highway's own bridges come from the route).
 *  - Tunnels on the route at least MIN_TUNNEL_M long become covered spans.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { basename, join } from 'node:path';
import { ROOT, routeProjector } from './corridor-sections.mjs';
import { correctedRoute } from './hwy1/corrected-route.mjs';
import { RouteLine } from './osm/roadside-common.mjs';
import {LocalFrame} from '../src/world/geodesy.ts';

export const SOURCE = 'assets/geodata/bc-mot-road-structures-hope-source.geojson.gz';
const world = 'assets/geodata/hope-drive/world';
const hope = JSON.parse(readFileSync(join(ROOT,world,'route-manifest.json'),'utf8'));
export const ROUTE = join(world,basename(hope.route.url));
/** The first leg on the mapped line, which is where the game draws the road. */
export const hopeRoute = () => correctedRoute(JSON.parse(readFileSync(join(ROOT, ROUTE), 'utf8')));
export const OUTPUT = 'src/world/generated/hope-highway-1-structures.ts';
const WFS = 'https://openmaps.gov.bc.ca/geo/pub/wfs?service=WFS&version=2.0.0&request=GetFeature&outputFormat=json&srsName=EPSG:4326'
  + '&typeName=pub:WHSE_IMAGERY_AND_BASE_MAPS.MOT_ROAD_STRUCTURE_SP&count=20000&bbox=49.0,-123.35,49.45,-121.35,urn:ogc:def:crs:EPSG::4326';
export const SOURCE_BUFFER_M = 120;
/** A record within this angle of the route's direction runs along it. */
const ALONG_DEG = 25;
/** Shortest record taken as a deck across the highway. */
const MIN_DECK_M = 18;
const MIN_TUNNEL_M = 100;
/** Crossings the inventory has no record across the highway for, modelled from public imagery (direction only). */
const MODELLED_CROSSINGS = {
  '01578': { skewDeg: 137, widthM: 8, note: 'Southern Railway of BC single track; skew modelled from aerial imagery, width modelled.' },
};
const LICENCE = 'Contains information licensed under the Open Government Licence - British Columbia (BC Ministry of Transportation and Transit road structures, MOT_ROAD_STRUCTURE_SP).';

const deg = r => r * 180 / Math.PI;
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const lines = g => g.type === 'LineString' ? [g.coordinates] : g.coordinates;
const points = g => lines(g).flat();

/** Kind of the thing a bridge over the highway carries, from its inventory name. */
export function overpassKind(name) {
  if (/PED|PEDESTRIAN|WALKWAY/.test(name)) return 'pedestrian';
  if (/SKYTRAIN|TRANSIT/.test(name) && !/RAMP/.test(name)) return 'transit';
  if (/BNSF|CPR\b|\bCP\b|CNR\b|RAILWAY|SOUTHERN R|BCR\b|RLY/.test(name)) return 'rail';
  if (/GANTRY/.test(name)) return 'gantry';
  return 'road';
}

export function buildStructures(source, route) {
  const project = routeProjector(route, 100);
  const groups = new Map();
  for (const f of source.features) {
    const p = f.properties;
    if (!['BRIDGE', 'TUNNEL'].includes(p.BMIS_STRUCTURE_TYPE) || p.BMIS_STRUCT_STATUS_TYPE_DESC === 'NO LONGER EXISTS') continue;
    const pts = points(f.geometry);
    if (pts.length < 2) continue;
    const ends = [pts[0], pts.at(-1)].map(([lon, lat]) => project({ lat, lon }));
    if (ends.some(e => !e || e.distance > 80)) continue;
    const [a, b] = ends, heading = Math.atan2(b.x - a.x, b.z - a.z), along = Math.abs(wrap(heading - a.heading));
    const record = { p, pts, a, b, heading, lengthM: p.FEATURE_LENGTH_M, parallel: Math.min(along, Math.PI - along) < ALONG_DEG * Math.PI / 180 };
    const key = `${p.BMIS_STRUCTURE_NUMBER}|${p.BMIS_STRUCTURE_NAME}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  const overpasses = [], tunnels = [];
  for (const [key, records] of [...groups.entries()].sort()) {
    const [number, name] = key.split('|');
    const type = records[0].p.BMIS_STRUCTURE_TYPE;
    const alongRoute = records.filter(r => r.parallel && Math.min(Math.abs(r.a.lateral), Math.abs(r.b.lateral)) < 45);
    // A bridge over the highway is drawn on the highway's lines as 'Over'; 'All Lanes' records along the route are the highway's own bridges.
    const overRoute = alongRoute.filter(r => r.p.CROSS_SECTION_POSITION === 'Over' || (type === 'TUNNEL' && overpassKind(name) === 'rail'));
    if (type === 'TUNNEL') {
      const long = alongRoute.filter(r => r.lengthM >= MIN_TUNNEL_M && Math.abs(r.a.lateral) < 6);
      if (long.length) {
        const from = Math.min(...long.map(r => Math.min(r.a.chainage, r.b.chainage))), to = Math.max(...long.map(r => Math.max(r.a.chainage, r.b.chainage)));
        tunnels.push({ id: `mot-${number}`, name: titleCase(name), structureNumber: number, fromM: round(from), toM: round(to) });
        continue;
      }
      // A short tunnel the highway runs through, named after a railway: a railway bridge over the highway.
      if (overpassKind(name) !== 'rail' || !alongRoute.length) continue;
    }
    // Bridges over the highway: along-route records on the route's own line (or the nearest one).
    if (!overRoute.length) continue;
    const nearest = Math.min(...overRoute.map(r => Math.abs(r.a.lateral)));
    const own = overRoute.filter(r => Math.abs(r.a.lateral) <= nearest + 3);
    const s0 = Math.min(...own.map(r => Math.min(r.a.chainage, r.b.chainage))), s1 = Math.max(...own.map(r => Math.max(r.a.chainage, r.b.chainage)));
    if (s1 - s0 < 1.5) continue;
    const seen = new Set();
    const decks = records.filter(r => !r.parallel && r.lengthM >= MIN_DECK_M && r.p.CROSS_SECTION_POSITION === 'All Lanes').filter(r => {
      const k = r.pts.map(q => q.map(v => v.toFixed(6)).join(',')).join(';');
      if (seen.has(k)) return false; seen.add(k); return true;
    });
    const kind = overpassKind(name);
    // Toll gantries and sign bridges are not decks; creek and canal names are the highway's own bridges.
    if (kind === 'gantry' || /\bCR\b|CREEK|RIVER|CANAL|SLOUGH/.test(name)) continue;
    const centre = (s0 + s1) / 2;
    if (decks.length) {
      // Twin decks (two long records across) split the along-route width between them.
      const used = decks.filter(d => crossingChainage(d) !== null && Math.abs(crossingChainage(d) - centre) < 60);
      for (const [i, d] of (used.length ? used : decks.slice(0, 1)).entries()) {
        const s = crossingChainage(d) ?? centre;
        const skew = wrap(d.heading - d.a.heading), sin = Math.max(.35, Math.abs(Math.sin(skew)));
        const width = clampWidth(kind, (s1 - s0) * sin / Math.max(1, used.length));
        overpasses.push({ id: `mot-${number}${used.length > 1 ? `-${i + 1}` : ''}`, name: titleCase(name), structureNumber: number, kind,
          chainageM: round(s), skewDeg: round(deg(normaliseSkew(skew)), 1), lengthM: round(d.lengthM), widthM: round(width, 1),
          alongFromM: round(s0), alongToM: round(s1), status: 'checked' });
      }
    } else if (MODELLED_CROSSINGS[number]) {
      const m = MODELLED_CROSSINGS[number];
      overpasses.push({ id: `mot-${number}`, name: titleCase(name), structureNumber: number, kind, chainageM: round(centre), skewDeg: m.skewDeg, lengthM: null,
        widthM: m.widthM, alongFromM: round(s0), alongToM: round(s1), status: 'modelled', note: m.note });
    } else {
      // No record across the highway: square to the route, as wide as the along-route extent.
      overpasses.push({ id: `mot-${number}`, name: titleCase(name), structureNumber: number, kind,
        chainageM: round(centre), skewDeg: 90, lengthM: null, widthM: round(clampWidth(kind, s1 - s0), 1), alongFromM: round(s0), alongToM: round(s1), status: 'modelled' });
    }
  }
  overpasses.sort((x, y) => x.chainageM - y.chainageM);
  tunnels.sort((x, y) => x.fromM - y.fromM);
  const signatures = route.id === hope.id ? signatureBridges(route) : [];
  return { overpasses, tunnels, signatures };

  function crossingChainage(r) {
    // Where the record's line crosses the route line (lateral changes sign).
    const proj = r.pts.map(([lon, lat]) => project({ lat, lon }));
    for (let i = 1; i < proj.length; i++) {
      const p = proj[i - 1], q = proj[i];
      if (!p || !q) continue;
      if ((p.lateral <= 0) !== (q.lateral <= 0)) { const t = p.lateral / (p.lateral - q.lateral); return p.chainage + (q.chainage - p.chainage) * t; }
    }
    return null;
  }
}
/** Skew as the angle from the route's direction to the deck's line, folded into 0..180. */
function normaliseSkew(a) { let x = a % Math.PI; if (x < 0) x += Math.PI; return x; }
function clampWidth(kind, w) {
  const [lo, hi] = kind === 'pedestrian' ? [3, 6] : kind === 'rail' || kind === 'transit' ? [6, 16] : kind === 'gantry' ? [2, 4] : [9, 40];
  return Math.max(lo, Math.min(hi, w));
}
function round(v, d = 0) { if (v === null) return null; const k = 10 ** d; return Math.round(v * k) / k; }
function titleCase(s) { return s.toLowerCase().replace(/\s+/g, ' ').replace(/\b([a-z])/g, m => m.toUpperCase()).replace(/\bU\/p\b/g, 'U/P').replace(/\bO\/p\b/g, 'O/P').replace(/\bF\/o\b/g, 'F/O').trim(); }

/** The visible tower top is not a surveyed footing (aerial parallax can
 * displace it). Preserve the official span and move the pair by the
 * smallest bounded amount towards the south side of the source railway
 * yard that clears the modeled footing and track ballast. The rail source
 * is the original pinned OSM land cell extract, not the rendered scene. */
function portRailClearMidpoint(route,centre,southWitness){
  const frame=new LocalFrame(route.origin),line=new RouteLine(route),project=routeProjector(route,250);
  const witness=project(southWitness);if(!witness)throw Error('Port Mann south tower source could not be projected');
  const origin=frame.toLocal({...southWitness,height:0}),mapped=JSON.parse(gunzipSync(readFileSync(join(ROOT,'tools/surroundings/land-cells.json.gz'))))[route.id],segments=[];
  for(const cell of Object.values(mapped)){
    const ox=cell.i*4096,oz=cell.j*4096;if(origin.x<ox-200||origin.x>ox+4296||origin.z<oz-200||origin.z>oz+4296)continue;
    for(const [,,points] of cell.rails){let x=ox,z=oz;for(let i=0;i<points.length;i+=2){const a=x,b=z;x+=points[i]*.5;z+=points[i+1]*.5;if(i&&Math.max(a,x)>origin.x-200&&Math.min(a,x)<origin.x+200&&Math.max(b,z)>origin.z-200&&Math.min(b,z)<origin.z+200)segments.push([a,b,x,z]);}}
  }
  if(!segments.length)throw Error('Port Mann railway yard is missing from mapped land source');
  const halfFoot=Math.hypot(3.2,7),clear=halfFoot+2.3+.75;
  // Sweep the strip from the mapped tower witness toward the route axis,
  // including the fitted median; the deck model is not a cadastral survey.
  const count=Math.ceil(Math.abs(witness.lateral)/2);
  for(let shift=0;shift<=12;shift+=.5){
    const s=centre+235+shift;let minimum=Infinity;
    for(let i=0;i<=count;i++){
      const at=line.offset(s,witness.lateral*(1-i/Math.max(1,count))),p=frame.toLocal({...at,height:0});
      for(const [ax,az,bx,bz] of segments){const dx=bx-ax,dz=bz-az,t=Math.max(0,Math.min(1,((p.x-ax)*dx+(p.z-az)*dz)/(dx*dx+dz*dz||1)));minimum=Math.min(minimum,Math.hypot(p.x-ax-t*dx,p.z-az-t*dz));}
    }
    if(minimum>=clear)return round(centre+shift,1);
  }
  throw Error('Port Mann source tower witness has no rail-clear footing within the bounded alignment allowance');
}

// Legacy model anchors converted to geographic positions on acff39f. Endpoints
// and main-span centres reproject independently, leaving the span lengths intact.
export function signatureBridges(route) {
  const project = routeProjector(route, 250);
  const at = (lat,lon) => {
    const match = project({lat,lon});
    if (!match || match.distance > 200) throw Error(`Bridge anchor off the highway at ${lat}, ${lon}`);
    return round(match.chainage,1);
  };
  // The original bridge was centred on the water instead of its asymmetric
  // navigation span. Approximate tower centres observed in the satellite
  // view on 1 Jan 2027: north in the river, south beside Thornton Yard.
  // The visible separation agrees with the designer's 470m main span;
  // use the observed midpoint and the published span, not pixel-derived sizes.
  const portNorth=at(49.219982,-122.813144),portSouth=at(49.215887,-122.811477);
  if(Math.abs(portSouth-portNorth-470)>12)throw Error('Port Mann tower witnesses no longer fit the published main span');
  const port=portRailClearMidpoint(route,(portNorth+portSouth)/2,{lat:49.215887,lon:-122.811477}),narrows=at(49.29644721,-123.02638913);
  const fromM = at(49.30292303,-123.02657754);
  return [
    {kind:'cable-stayed',name:'Port Mann Bridge',fromM:at(49.22721242,-122.82052076),toM:at(49.21116598,-122.80841966),
      towersM:[port-235,port+235],pylonAboveDeckM:75,mainSpanM:470,backSpanM:190,cablesPerFan:18},
    {kind:'deck-truss',name:'Ironworkers Memorial Second Narrows Crossing',fromM,toM:at(49.29103956,-123.02649417),
      trussFromM:fromM+60,mainFromM:narrows-167.5,mainToM:narrows+167.5,armM:140,panelM:15,approachDepthM:7,midDepthM:9,pierDepthM:34},
  ];
}

/** Overpasses found on the package's own line, moved along their decks to where those cross the mapped line. A deck
 * that ends before it gets there crosses the other direction only, and is left out, unless the inventory itself
 * (`found`, read beside the mapped line) has it over our direction too. */
export function onMappedLine(structures, route, moved, found) {
  const old = new RouteLine(route), line = new RouteLine(moved), overpasses = [];
  for (const o of structures.overpasses) {
    const p = old.at(o.chainageM), east = 111320 * Math.cos(p.lat * Math.PI / 180), north = 111200;
    const xz = q => [(q.lon - p.lon) * east, (q.lat - p.lat) * north], headingAt = (l, s) => { const a = xz(l.at(s - 8)), b = xz(l.at(s + 8)); return Math.atan2(b[0] - a[0], b[1] - a[1]); };
    const deck = headingAt(old, o.chainageM) + o.skewDeg * Math.PI / 180, dx = Math.sin(deck), dz = Math.cos(deck);
    let best = null, before = null;
    for (let s = o.chainageM - 250; s <= o.chainageM + 250; s += 2) {
      const [x, z] = xz(line.at(s)), off = x * dz - z * dx, along = Math.abs(x * dx + z * dz);
      if (before !== null && (before <= 0) !== (off <= 0)) { const at = s - 2 * off / (off - before); if (!best || along < best.along) best = { at, along }; }
      before = off;
    }
    if (!best || best.along > DECK_REACH_M) {
      const own = found.overpasses.find(f => f.id === o.id && f.name === o.name && Math.abs(f.chainageM - o.chainageM) < 250);
      if (own) overpasses.push(own); else console.log(`${o.id} ${o.name} at ${o.chainageM}: crosses the other direction only`);
      continue;
    }
    const by = best.at - o.chainageM;
    overpasses.push({ ...o, chainageM: round(best.at), skewDeg: round(deg(normaliseSkew(wrap(deck - headingAt(line, best.at)))), 1), alongFromM: round(o.alongFromM + by), alongToM: round(o.alongToM + by) });
  }
  return { ...structures, overpasses: overpasses.sort((a, b) => a.chainageM - b.chainageM) };
}
/** Farthest that one overpass reaches from the one direction to the other. */
const DECK_REACH_M = 90;
/** What the game reads: everything found on the package's line, on the mapped one. */
export const hopeStructures = source => { const route = JSON.parse(readFileSync(join(ROOT, ROUTE), 'utf8')), moved = correctedRoute(route); return onMappedLine(buildStructures(source, route), route, moved, buildStructures(source, moved)); };

export function moduleSource(structures) {
  return `// Generated by scripts/highway-structures.mjs from ${SOURCE}. Do not edit;
// run \`node scripts/highway-structures.mjs build\`.
// ${LICENCE}
import type { HighwayStructureData } from '../highway-structures';

export const HOPE_HIGHWAY_1_STRUCTURES: HighwayStructureData = ${JSON.stringify({ routeId: hope.id, licence: LICENCE, ...structures }, null, 2)};
`;
}

async function main() {
  const command = process.argv[2] ?? 'build';
  if (command === 'fetch') {
    const response = await fetch(WFS);
    if (!response.ok) throw new Error(`WFS ${response.status}`);
    const all = await response.json(), route = hopeRoute(), project = routeProjector(route, 200);
    const near = all.features.filter(f => points(f.geometry).some(([lon, lat]) => { const p = project({ lat, lon }); return p && p.distance < SOURCE_BUFFER_M; }));
    writeFileSync(join(ROOT, SOURCE), gzipSync(JSON.stringify({ type: 'FeatureCollection', licence: LICENCE, source: 'openmaps.gov.bc.ca WFS, layer pub:WHSE_IMAGERY_AND_BASE_MAPS.MOT_ROAD_STRUCTURE_SP', features: near })));
    console.log(`${near.length} of ${all.features.length} records within ${SOURCE_BUFFER_M} m of the route`);
    return;
  }
  const source = JSON.parse(gunzipSync(readFileSync(join(ROOT, SOURCE))).toString());
  const structures = hopeStructures(source), text = moduleSource(structures);
  if (command === 'check') {
    if (readFileSync(join(ROOT, OUTPUT), 'utf8') !== text) { console.error(`${OUTPUT} is out of date; run node scripts/highway-structures.mjs build`); process.exit(1); }
    return;
  }
  writeFileSync(join(ROOT, OUTPUT), text);
  const s = structures;
  console.log(`${s.overpasses.length} overpasses, ${s.tunnels.length} tunnels`);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
