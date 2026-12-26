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
    stdin: { contents: `export { loadRaceWorld } from './src/world/race-world.ts';`, resolveDir: ROOT, loader: 'ts' },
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
const connectors = new Set([402743065, 379462010, 479260234, 479260238]);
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
const rows = [];
for (const sec of await sections(m)) {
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
            if (!same || d < same.d) same = { d, lat, w: e.w, one };
          }
          if (one && dir < 0) {
            if (!opp || d < opp.d) opp = { d, lat, w: e.w };
          }
        }
    rows.push({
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
writeFileSync('rows.json', JSON.stringify(rows));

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
