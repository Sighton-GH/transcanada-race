/**
 * Shared pieces of the surroundings compiler (docs/SURROUNDINGS.md): reading the OpenStreetMap
 * extract, the seven road sections in their own frames, and cutting shapes into land cells.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join, resolve } from 'node:path';
import { LocalFrame } from '../../src/world/geodesy.ts';
import { ROOT, loadJson } from '../osm/roadside-common.mjs';

/** The sections of the race, their packages and their short names. */
export const SECTIONS = [
  ['hope', 'hope-drive'], ['hope-cache-creek', 'hwy1-hope-cache-creek'], ['cache-creek-kamloops', 'hwy1-cache-creek-kamloops'], ['kamloops-salmon-arm', 'hwy1-kamloops-salmon-arm'],
  ['salmon-arm-revelstoke', 'hwy1-salmon-arm-revelstoke'], ['revelstoke-golden', 'hwy1-revelstoke-golden'], ['golden-banff', 'hwy1-golden-banff'],
].map(([id, folder]) => ({ id, folder, world: `assets/geodata/${folder}/world` }));

/** An item of the extract: `outlines` are lists of [lat, lon]; `roles` has 'i' for an inner outline. */
function unpackItem([id, tags, outlines, roles = '', lost = 0]) {
  return { id, tags, roles, lost, outlines: outlines.map(steps => { const out = []; let a = 0, b = 0; for (let i = 0; i < steps.length; i += 2) { a += steps[i]; b += steps[i + 1]; out.push([a / 1e6, b / 1e6]); } return out; }) };
}

/** Reads the surroundings extract (`tcr-surroundings/1`, xz or gzip compressed JSON or plain JSON). */
export function readExtract(path) {
  const bytes = readFileSync(resolve(ROOT, path));
  const text = bytes[0] === 0xfd && bytes[1] === 0x37 ? execFileSync('python3', ['-I', '-c', 'import lzma,sys;sys.stdout.buffer.write(lzma.open(sys.argv[1]).read())', resolve(ROOT, path)], { maxBuffer: 2 ** 31 - 1 }) : bytes[0] === 0x1f ? gunzipSync(bytes) : bytes;
  const data = JSON.parse(text.toString('utf8'));
  // The roadside file (poles, wires, fences, lamps) has one outline to an item and marks which points of a wire carry a pole.
  if (data.schema === 'tcr-roadside/1') return { made: data.made, source: data.source, groups: Object.fromEntries(Object.entries(data.groups).map(([k, list]) => [k, list.map(([id, tags, outline, digits]) => ({ ...unpackItem([id, tags, [outline]]), digits }))])) };
  if (data.schema !== 'tcr-surroundings/1') throw new Error(`${path} is not a tcr-surroundings/1 file`);
  return { made: data.made, source: data.source, groups: Object.fromEntries(Object.entries(data.groups).map(([k, list]) => [k, list.map(unpackItem)])) };
}

/** The Overpass answers already in the repository (docs/OSM-ROADSIDE.md, 450 m either side), in the same shape. */
export function readRoadsideAnswers(folder = 'assets/geodata/osm-roadside') {
  const groups = { land: new Map(), water: new Map(), rail: new Map(), streets: new Map(), buildings: new Map(), power: new Map(), points: new Map() };
  for (const section of readdirSync(resolve(ROOT, folder))) for (const file of readdirSync(resolve(ROOT, folder, section, 'raw')).sort()) {
    const { elements } = JSON.parse(gunzipSync(readFileSync(resolve(ROOT, folder, section, 'raw', file))));
    for (const e of elements) {
      const id = e.type[0] + e.id, tags = e.tags ?? {}, line = g => g.filter(Boolean).map(p => [p.lat, p.lon]);
      if (e.type === 'node') { if (tags.amenity) groups.points.set(id, { id, tags, outlines: [[[e.lat, e.lon]]], roles: '', lost: 0 }); continue; }
      const members = e.type === 'relation' ? e.members.filter(m => m.type === 'way' && m.geometry) : null;
      const item = { id, tags, outlines: members ? members.map(m => line(m.geometry)) : [line(e.geometry ?? [])], roles: members ? members.map(m => m.role === 'inner' ? 'i' : 'o').join('') : '', lost: 0 };
      if (item.outlines.every(o => o.length > 1)) groups[tags.building ? 'buildings' : 'land'].set(id, item);
    }
  }
  return { made: '2026-12-22', source: ['Overpass answers in ' + folder], groups: Object.fromEntries(Object.entries(groups).map(([k, m]) => [k, [...m.values()]])) };
}

/** A section's road in its own frame, with a grid to find the nearest station. */
export class SectionRoad {
  constructor(section) {
    this.id = section.id;
    const manifest = loadJson(join(section.world, 'route-manifest.json')), route = loadJson(join(section.world, manifest.route.url.slice('/world/'.length)));
    this.routeId = route.id; this.frame = new LocalFrame(route.origin); this.length = route.points.at(-1).chainage;
    this.stations = []; this.cell = 500; this.grid = new Map();
    let last = -Infinity;
    for (const p of route.points) {
      if (p.chainage - last < 18 && p !== route.points.at(-1)) continue;
      last = p.chainage;
      const q = this.frame.toLocal(p), i = this.stations.push({ x: q.x, z: q.z, y: q.y, h: p.height, s: p.chainage, w: p.width, structure: p.structure ?? 'road' }) - 1;
      const k = `${Math.floor(q.x / this.cell)},${Math.floor(q.z / this.cell)}`, list = this.grid.get(k); if (list) list.push(i); else this.grid.set(k, [i]);
    }
  }
  /** Extra width of the other carriageway, for a point on its side of a divided highway (the Hope section). */
  otherSide(station, [x, z]) {
    if (this.id !== 'hope') return 0;
    const i = this.stations.indexOf(station), a = this.stations[Math.max(0, i - 1)], b = this.stations[Math.min(this.stations.length - 1, i + 1)];
    return (x - station.x) * (b.z - a.z) - (z - station.z) * (b.x - a.x) < 0 ? station.w + 9 : 0;
  }
  /** Nearest station within `reach` metres of a plan position, or null. */
  nearest(x, z, reach) {
    const c = this.cell, i = Math.floor(x / c), j = Math.floor(z / c), rings = Math.ceil(reach / c); let best = null, d2 = reach * reach;
    for (let r = 0; r <= rings; r++) {
      if (best && (r - 1) * c > Math.sqrt(d2)) break;
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b += Math.abs(a) === r ? 1 : 2 * r || 1) for (const k of this.grid.get(`${i + a},${j + b}`) ?? []) { const p = this.stations[k], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < d2) { d2 = d; best = p; } }
    }
    return best && { station: best, distance: Math.sqrt(d2) };
  }
  /** Plan position of a latitude and longitude: the height taken is that of the nearest road (the frame leans far from its origin). */
  place(lat, lon) {
    let p = this.frame.toLocal({ lat, lon, height: this.lastHeight ?? this.stations[0].h });
    const near = this.nearest(p.x, p.z, 6500);
    if (near && Math.abs(near.station.h - (this.lastHeight ?? this.stations[0].h)) > 5) { this.lastHeight = near.station.h; p = this.frame.toLocal({ lat, lon, height: near.station.h }); }
    return [p.x, p.z];
  }
  /** Rough box of the section for throwing out what is nowhere near, in degrees. */
  get degrees() {
    if (!this._box) { const g = this.stations.map(p => this.frame.toGlobal(p)); this._box = [Math.min(...g.map(p => p.lat)) - .06, Math.max(...g.map(p => p.lat)) + .06, Math.min(...g.map(p => p.lon)) - .09, Math.max(...g.map(p => p.lon)) + .09]; }
    return this._box;
  }
}

/** Side of a land cell, metres; the ground map's squares and the ground's largest cells divide it. */
export const CELL_M = 4096;
/** Cells are kept in steps of half a metre from their corner. */
export const STEP_M = .5;

/** Leaves out points that lie within `tolerance` of the line between their neighbours (Douglas-Peucker; a closed outline is split at its farthest point). */
export function thin(points, tolerance) {
  if (points.length < 4) return points;
  const keep = new Uint8Array(points.length), stack = []; keep[0] = keep[points.length - 1] = 1;
  const closed = points[0][0] === points.at(-1)[0] && points[0][1] === points.at(-1)[1];
  if (closed) { let far = 0, d = -1; points.forEach((p, i) => { const e = Math.hypot(p[0] - points[0][0], p[1] - points[0][1]); if (e > d) { d = e; far = i; } }); keep[far] = 1; stack.push([0, far], [far, points.length - 1]); } else stack.push([0, points.length - 1]);
  while (stack.length) {
    const [a, b] = stack.pop(); if (b - a < 2) continue;
    const [ax, az] = points[a], dx = points[b][0] - ax, dz = points[b][1] - az, size = Math.hypot(dx, dz); let best = -1, at = a;
    for (let k = a + 1; k < b; k++) { const px = points[k][0] - ax, pz = points[k][1] - az, d = size > 0 ? Math.abs(px * dz - pz * dx) / size : Math.hypot(px, pz); if (d > best) { best = d; at = k; } }
    if (best > tolerance) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

/**
 * An outline of an area cut to a box: points outside are moved onto its edge, with the crossings kept, so that
 * filling by the even-odd rule inside the box gives the same answer, whether or not the outline is a whole ring.
 */
export function clampOutline(points, x0, z0, x1, z1) {
  const out = [];
  const push = (x, z) => { const cx = Math.min(x1, Math.max(x0, x)), cz = Math.min(z1, Math.max(z0, z)), a = out.at(-1), b = out.at(-2); if (a && a[0] === cx && a[1] === cz) return; if (a && b && ((a[0] === b[0] && a[0] === cx && (cx === x0 || cx === x1)) || (a[1] === b[1] && a[1] === cz && (cz === z0 || cz === z1)))) out.pop(); out.push([cx, cz]); };
  push(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], cuts = [];
    for (const x of [x0, x1]) if ((ax < x) !== (bx < x)) cuts.push((x - ax) / (bx - ax));
    for (const z of [z0, z1]) if ((az < z) !== (bz < z)) cuts.push((z - az) / (bz - az));
    for (const t of cuts.sort((p, q) => p - q)) push(ax + (bx - ax) * t, az + (bz - az) * t);
    push(bx, bz);
  }
  return out;
}
/** The parts of a line inside a box. */
export function clipLine(points, x0, z0, x1, z1) {
  const out = []; let now = null;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], dx = bx - ax, dz = bz - az; let t0 = 0, t1 = 1, inside = true;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]]) { if (p === 0) { if (q < 0) inside = false; } else { const r = q / p; if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r); } }
    if (!inside || t0 > t1) { now = null; continue; }
    if (!now || t0 > 0) { now = [[ax + dx * t0, az + dz * t0]]; out.push(now); }
    now.push([ax + dx * t1, az + dz * t1]);
    if (t1 < 1) now = null;
  }
  return out.filter(l => l.length > 1);
}
/** Whole steps from the cell's corner, each point as the difference from the one before. */
export function packPoints(points, x0, z0) {
  const out = []; let a = 0, b = 0, first = true;
  for (const [x, z] of points) { const u = Math.round((x - x0) / STEP_M), v = Math.round((z - z0) / STEP_M); if (!first && u === a && v === b) continue; out.push(u - a, v - b); a = u; b = v; first = false; }
  return out;
}
export const areaOf = points => { let a = 0; for (let i = 1; i < points.length; i++) a += points[i - 1][0] * points[i][1] - points[i][0] * points[i - 1][1]; return a / 2; };
