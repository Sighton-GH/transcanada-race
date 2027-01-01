#!/usr/bin/env node
// Sample each loaded section against © OpenStreetMap contributors, ODbL 1.0.
// Run from the root, then python3 scripts/audit-report.py.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { build as esbuild } from 'esbuild';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'),
  EXTRACT = join(ROOT, 'tools/road-links/highway-1-roads.json.gz');
async function game() {
  const result = await esbuild({
    stdin: { contents: `export { eastHasExtra } from './src/world/lane-survey.ts';
      export { westboundAt } from './src/world/westbound.ts';
      export { carriagewayLayout, twoWayLaneCentres } from './src/world/carriageway.ts';
      export { loadRaceWorld } from './src/world/race-world.ts';
      export { tunnelStructureGaps } from './src/world/tunnel-lining.ts';`, resolveDir: ROOT, loader: 'ts' },
    absWorkingDir: ROOT,
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    logLevel: 'error',
  });
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'));
}
/** The seven sections as the game loads them. */
async function sections(m) {
  const legs = JSON.parse(readFileSync(join(ROOT, 'tools/legs/highway-1-legs.json'), 'utf8'))
    .legs.map((l) => ({ prefix: l.servedAt, folder: join(ROOT, l.world) }))
    .sort((a, b) => b.prefix.length - a.prefix.length);
  const fetcher = async (input) => {
    const path = String(input),
      leg = legs.find((l) => path.startsWith(l.prefix));
    return new globalThis.Response(Uint8Array.from(readFileSync(join(leg.folder, path.slice(leg.prefix.length)))));
  };
  globalThis.fetch = fetcher;
  return (await m.loadRaceWorld(fetcher)).sections;
}

const data = JSON.parse(gunzipSync(readFileSync(EXTRACT))),
  m = await game();
const is1 = (t) =>
  /^(motorway|trunk|primary)$/.test(t.highway ?? '') &&
  (t.ref ?? '').split(/[;,/]/).some((r) => /^(TCH |BC |AB )?1$/.test(r.trim()));
// The through movement at the BC 5 merge is classified as two motorway links.
// Two BC 97C-only ways carry the shared through road at Campbell Hill Drive.
// The race leaves Highway 1 at Hope on the exit to Water Avenue (Highway 3).
const connectors = new Set([402743065, 379462010, 479260234, 479260238, 30689324, 479250320]);
const ways = data.ways.filter((w) => is1(w.tags) || connectors.has(w.id));
console.log('main ways', ways.length);
const cells = new Map(),
  K = (a, b) => `${Math.floor(a / 0.01)},${Math.floor(b / 0.016)}`;
for (const w of ways)
  for (let i = 1; i < w.points.length; i++) {
    const a = w.points[i - 1],
      b = w.points[i];
    const e = { w, a, b };
    for (const k of new Set([K(a[0], a[1]), K(b[0], b[1])])) {
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(e);
    }
  }
const rows = [], allSections = await sections(m);
for (const sec of allSections) {
  const r = sec.world.route,
    o = sec.offsetM;
  for (let s = 0; s <= r.length; s += 50) {
    const p = r.sample(s),
      q = r.sample(Math.min(r.length, s + 5)),
      q0 = r.sample(Math.max(0, s - 5)),
      g = r.frame.toGlobal(p),
      g1 = r.frame.toGlobal(q),
      g0 = r.frame.toGlobal(q0);
    const cx = 111320 * Math.cos((g.lat * Math.PI) / 180),
      cy = 111200;
    let hx = (g1.lon - g0.lon) * cx,
      hy = (g1.lat - g0.lat) * cy;
    const hl = Math.hypot(hx, hy);
    hx /= hl;
    hy /= hl;
    const other = m.westboundAt(r, s);
    const wg = other && r.frame.toGlobal(other);
    let westD = Infinity, westLanes;
    let same = null,
      opp = null;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const e of cells.get(K(g.lat + i * 0.01, g.lon + j * 0.016)) ?? []) {
          const ax = (e.a[1] - g.lon) * cx,
            ay = (e.a[0] - g.lat) * cy,
            bx = (e.b[1] - g.lon) * cx,
            by = (e.b[0] - g.lat) * cy,
            dx = bx - ax,
            dy = by - ay,
            L = dx * dx + dy * dy;
          if (!L) continue;
          const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)),
            x = ax + t * dx,
            y = ay + t * dy,
            d = Math.hypot(x, y);
          const dir = (dx * hx + dy * hy) / Math.sqrt(L);
          if (Math.abs(dir) < 0.5) continue;
          const one = e.w.tags.oneway === 'yes' || e.w.tags.highway === 'motorway';
          const lat = x * hy - y * hx;
          if (!one || dir > 0) {
            if (!same || d < same.d) same = { d, lat, w: e.w, one, dir };
          }
          if (one && dir < 0) {
            if (wg) {
              // Measure the actual modelled point against the entire opposing
              // line, not the distance from the eastbound centre to a node.
              const wx = (e.a[1] - wg.lon) * cx, wy = (e.a[0] - wg.lat) * cy;
              const f = Math.max(0, Math.min(1, -(wx * dx + wy * dy) / L));
              const err = Math.hypot(wx + dx*f, wy + dy*f);
              if (err < westD) { westD = err; westLanes = e.w.tags.lanes; }
            }
            if (!opp || d < opp.d) opp = { d, lat, w: e.w };
          }
        }
    const divided = !r.undividedAt(s);
    const split = m.twoWayLaneCentres(p.width, m.eastHasExtra(r,s));
    const count = divided ? m.carriagewayLayout(p.width).lanes : split.ours.length + split.theirs.length;
    const eastTag = same?.w.tags[same.dir > 0 ? 'lanes:forward' : 'lanes:backward'];
    rows.push({
      opening: o === 0, way: same?.w.id, count, eastTag, east: divided ? count : split.ours.length,
      ...(wg ? {westD, westLanes, westCount:m.carriagewayLayout(other.width).lanes, westWidth:other.width, westBlend:other.blend, westTight:other.gapM < 1.11, westBridged:other.bridged === true, wg, rise:wg.height-g.height} : {}),
      km: Math.round(o + s) / 1000,
      g,
      d: same?.d ?? 999,
      one: same?.one,
      lanes: same?.w.tags.lanes,
      br: same?.w.tags.bridge,
      gap: opp && same?.one ? same.lat - opp.lat : null,
      und: r.undividedAt(s),
      st: p.structure,
      wid: p.width,
      tun: same?.w.tags.tunnel,
    });
  }
}
if (!process.argv.includes('--no-output')) writeFileSync('rows.json', JSON.stringify(rows));

// First reviewed corridor. Two samples at each bridge end can straddle a
// station boundary. A width taper may extend 180 m beyond the third lane.
if (process.argv.includes('--check')) {
  for (const [a,b] of JSON.parse(readFileSync(join(ROOT,'scripts/hwy1/alignments.json'),'utf8'))) {
    const sample = rows.filter(r => r.km >= a && r.km <= b);
    if (sample.length < (b-a)*20-4) throw Error('Missing stations near km '+a);
    for (const r of sample) if (r.d > 12) throw Error('Alignment drift '+JSON.stringify(r));
  }
  const canyon = rows.filter((r) => r.km >= 806.286 && r.km < 822.73);
  if (canyon.length !== 329) throw Error('Missing Golden samples');
  for (const [i, r] of canyon.entries()) {
    const near = canyon.slice(Math.max(0, i - 1), i + 2);
    const taper = canyon.slice(Math.max(0, i - 4), i + 5).some((q) => q.lanes === '3');
    const width = 1.8 + 3.6 * Number(r.lanes);
    if (
      r.d > 5 ||
      !r.one ||
      r.und ||
      !(r.gap > 0 && r.gap < 30) ||
      !['2', '3'].includes(r.lanes) ||
      r.wid < width - 0.01 ||
      r.wid > (taper ? 12.61 : width + 0.01) ||
      !near.some((q) => (q.br === 'yes') === (r.st === 'bridge'))
    ) {
      throw Error('Canyon alignment drift: ' + JSON.stringify(r));
    }
  }
}

// Count through lanes. The corridor survey separates HOV and exit-only
// lanes on the first leg. OSM supplies the rest of the reference.
// The checked carriageway layout: a span the survey calls two-lane is two-way, whatever a
// single one-way map way says.
const CORRIDOR = JSON.parse(readFileSync(join(ROOT, 'tools/corridor/hope-calgary-highway-1.json'), 'utf8'));
const SURVEY_START_M = 171274.7337128037;
const twoLane = (km) => CORRIDOR.carriageways.some((c) => km * 1000 - SURVEY_START_M >= c.fromM && km * 1000 - SURVEY_START_M <= c.toM && c.layout === 'two-lane');

if (process.argv.includes('--check')) {
  const {laneSections} = JSON.parse(readFileSync(join(ROOT,'tools/corridor/hope-highway-1.json'),'utf8'));
  const checked = r => r.opening && laneSections.find(t => r.km*1000 >= t.fromM && r.km*1000 < t.toM)?.lanes;
  const expected = r => checked(r) || Number(r.lanes);
  const west = rows.filter(r=>r.wg);
  // 7,906 westbound samples: 7,874 with a stretch of their own road plus the 32 across the gap
  // at the Highway 5 merge, bridged in src/world/westbound.ts.
  if (rows.length !== 18885 || west.length !== 7906 || !west.some(r=>r.rise < -5) || !west.some(r=>r.rise > 1))
    throw Error('Missing highway stations or independent westbound grade');
  for(const [i,r] of rows.entries()){
    const fail = reason => {throw Error(reason+' at '+JSON.stringify(r))};
    if (!(r.d <= 12)) fail('Eastbound drift');
    if (r.opening && r.km>=170.05) continue; // Water Avenue finish and handoff
    // A short one-way way with no opposite way beside it is treated as two-way (lane-survey.ts);
    // there the corridor survey is the checked layout, not the map's oneway tag.
    if (r.und === r.one && !(r.und && twoLane(r.km))) fail('Divided road mismatch');
    // A two-lane width change needs 360 m of taper plus sampling tolerance.
    const near = rows.slice(Math.max(0,i-8),i+9);
    if(expected(r) && expected(r)!==r.count && near.every(q=>expected(q)===expected(r)&&q.one===r.one))
      fail('Through lane count');
    // Way 159417409 has lanes=2 but the directional tags sum to three.
    if(r.und && r.way!==159417409 && r.eastTag && Number(r.eastTag)!==r.east &&
       near.every(q=>q.lanes===r.lanes&&q.eastTag===r.eastTag)) fail('Passing direction');
    if(r.wg && r.und) fail('Westbound extent');
    if(!r.wg) continue;
    // Across the Highway 5 merge the other carriageway is bridged between two stretches, because
    // the map has no line of its own for it there: the nearest mapped one is Highway 5, up to
    // 300 m off. None of the westbound comparisons below can be measured against the map there.
    if(r.km >= 435 && r.km <= 436.7) continue;
    // Each stretch ties in over 200 m. Where the map's two lines are closer than two
    // pavements and a barrier are wide, the drawn roads stand beside each other instead.
    // A bridged sample is interpolated between two stretches, so it is held to the tie-in
    // tolerance rather than the 3 m of a stretch that has a mapped line of its own.
    if(!(r.westD <= (r.westBridged || r.westBlend<1 || r.westTight ? 14 : 3) && Math.abs(r.rise)<21))
      fail('Opposing line or grade');
    const west = q => checked(q) || Number(q.westLanes);
    if(!r.westBridged && r.westLanes && r.westBlend===1 && r.westCount!==west(r) && near.every(q=>q.westLanes===r.westLanes && west(q)===west(r) && q.westBlend===1))
      fail('Westbound lane count');
  }
  console.log('Checked',rows.length,'highway samples and',west.length,'westbound samples');
}

// A divided stretch with no opposite carriageway beside it is a hole in the road: the pavement
// drops to one lane and nothing is drawn for the other direction. Two places are deliberate: the
// start approach at Horseshoe Bay and the handoff at Hope, where the opposite direction begins.
if (process.argv.includes('--check')) {
  // Allowed: the start approach and the Hope handoff, where the opposite direction deliberately
  // begins. A gap in the middle of a divided stretch is bridged (src/world/westbound.ts), so it does
  // not belong here.
  // A covered structure (a Rogers Pass snow shed) carries both carriageways in one bore, so a
  // divided sample inside it has no westbound line of its own and is not a hole in the road. It also
  // ends a run: the open approaches either side of it are single samples, not a gap.
  const allowed = (r) => r.st === 'tunnel' || r.km <= 1.95 || (r.km >= 169.6 && r.km <= 171.4);
  for (let i = 0; i < rows.length; i++) {
    if (!(rows[i].und === false && !rows[i].wg) || allowed(rows[i])) continue;
    let j = i;
    while (j + 1 < rows.length && rows[j + 1].und === false && !rows[j + 1].wg && !allowed(rows[j + 1]) && rows[j + 1].km - rows[j].km < 0.06) j++;
    // A sample at either end of a westbound stretch can miss it by a row or two.
    if (j - i + 1 >= 3) throw Error('Divided with no westbound carriageway ' + JSON.stringify({ from: rows[i].km, to: rows[j].km }));
    i = j;
  }
}

// A lined tunnel whose stations are not flagged as tunnel is a bore drawn through open ground: the
// lining, the corridor grading and the crown follow the lined span, while the terrain cover
// (scripts/hwy1/build-leg.mjs), signs, scenes, rock pieces and passing zones follow the station
// structure. src/world/tunnel-lining.ts holds the bar at 70% of the span.
if (process.argv.includes('--check')) {
  // China Bar Tunnel: the corridor survey's NRN extent stopped 385 m short of the bore the MOT
  // structure record gives (637.12 m), so the leg built from it flags 222 m of 635. The survey
  // entry is corrected (tools/corridor/hope-calgary-highway-1.json); this allowance goes when the
  // hope-cache-creek leg is rebuilt from it.
  const rebuildPending = (km) => km >= 227.6 && km <= 228.4;
  const gaps = allSections.flatMap((sec) => m.tunnelStructureGaps(sec.world.route)
    .map((g) => ({ ...g, from: (g.from + sec.offsetM) / 1000, to: (g.to + sec.offsetM) / 1000 })));
  for (const g of gaps) {
    const at = `km ${g.from.toFixed(3)}-${g.to.toFixed(3)} (${Math.round(g.covered * 100)}% flagged)`;
    if (rebuildPending(g.from) && rebuildPending(g.to)) { console.log('Tunnel structure flags pending the rebuilt leg:', at); continue; }
    throw Error('Tunnel structure flags stop short of the lining at ' + at);
  }
}
