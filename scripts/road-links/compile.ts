/**
 * Turns mapped roads into the links src/world/road-links.ts draws: every ramp of an interchange,
 * the crossroads its ramps meet, and whatever passes over or under Highway 1.
 * Used by scripts/road-links.mjs. Works on plain way records, so tests can feed it made-up maps.
 */
import { highwaySide, LINK_LANE_M, type LinkCarriageway, type LinkKind, type RoadLinkGroup, type RoadLinkSpec } from '../../src/world/road-links';
import type { WorldRoute } from '../../src/world/route';

export interface MappedWay {
  id: number;
  tags: Readonly<Record<string, string>>;
  nodes: readonly number[];
  /** [latitude, longitude, height of the land above sea level]. */
  points: ReadonlyArray<readonly [number, number, number]>;
}
export interface MappedNode { id: number; tags: Readonly<Record<string, string>> }
export interface CompileInput { ways: readonly MappedWay[]; nodes: readonly MappedNode[]; }
export interface MappedCrossing { s: number; name: string; kind: LinkKind; over: boolean; mainBridge: boolean }
export interface CompileReport { mainKm: [number, number]; links: number; ramps: number; notes: string[]; crossings: MappedCrossing[]; /** Stretches of the highway that have to stand on a bridge the route's own data lacks. */ bridges: Array<[number, number]> }

/** Mapped things farther than this from the highway are not looked at. */
const REACH_M = 650;
/** Ramps and side roads end this far from the middle of the highway: beyond it the game's ground is coarse. */
const OUT_M = 380;
/** A crossroad goes on this far past its last ramp or the highway. */
const ROAD_TAIL_M = 130;
/** A link shorter than this at a crossing on the level only turns the corner. */
const TURN_LANE_M = 160;
/** Where a road that really passes under stops short of the highway's middle. */
const UNDER_GAP_M = 24;
const LANE_M = LINK_LANE_M;

interface P { lat: number; lon: number; h: number; x: number; z: number; s: number; d: number; node: number }
interface Way { id: number; tags: Readonly<Record<string, string>>; kind: LinkKind; main: boolean; oneway: boolean; lanes: number; layer: number; bridge: boolean; name: string; cls: string; p: P[] }
interface Chain { id: string; kind: LinkKind; ways: Way[]; p: P[]; oneway: boolean; lanes: number; name: string; bridges: Array<[number, number]>; level: number; leaves?: LinkCarriageway; joins?: LinkCarriageway; startsOn?: string; endsOn?: string; exit?: string; meets?: 'start' | 'end' }

const ROADS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'track']);
const PATHS = new Set(['cycleway', 'footway', 'path', 'pedestrian', 'bridleway']);
const number = (t: string | undefined): number | undefined => { const n = Number.parseFloat((t ?? '').split(';')[0]!); return Number.isFinite(n) ? n : undefined; };
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[s.length >> 1]! : 0; };
const lengthOf = (p: readonly P[]) => p.reduce((n, q, i) => i ? n + dist(p[i - 1]!, q) : 0, 0);

function isMain(tags: Readonly<Record<string, string>>): boolean {
  return /^(motorway|trunk|primary)$/.test(tags.highway ?? '') && (tags.ref ?? '').split(/[;,/]/).some(r => /^(TCH |BC |AB )?1$/.test(r.trim()));
}
function kindOf(tags: Readonly<Record<string, string>>): LinkKind | null {
  const h = tags.highway ?? '';
  if (tags.railway && tags.railway !== 'abandoned' && tags.railway !== 'razed' && tags.railway !== 'disused' && tags.bridge && tags.bridge !== 'no') return 'rail';
  if (h.endsWith('_link')) return 'ramp';
  if (ROADS.has(h)) return 'road';
  return PATHS.has(h) ? 'path' : null;
}

/** Two roads near enough for their pavements to run together, though their lines never cross. */
function touches(a: Chain, b: Chain): boolean {
  const near = (LANE_REACH_M * (a.lanes + b.lanes)) / 2;
  const one = (p: Chain['p'], q: Chain['p']) => p.some(v => { for (let k = 1; k < q.length; k++) { const c = q[k - 1]!, d = q[k]!, dx = d.x - c.x, dz = d.z - c.z, t = Math.max(0, Math.min(1, ((v.x - c.x) * dx + (v.z - c.z) * dz) / (dx * dx + dz * dz || 1))); if (Math.hypot(v.x - c.x - dx * t, v.z - c.z - dz * t) < near) return true; } return false; });
  return a.kind !== 'path' && b.kind !== 'path' && a.kind !== 'rail' && b.kind !== 'rail' && (one(a.p, b.p) || one(b.p, a.p));
}
/** Distance of a point from a stretch of road. */
function segment(a: { x: number; z: number }, b: { x: number; z: number }, x: number, z: number): number {
  const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
}
/** Half of this for each lane is how far a pavement reaches from its line. */
const LANE_REACH_M = 3.4;

export function compileLinks(route: WorldRoute, input: CompileInput): { groups: RoadLinkGroup[]; report: CompileReport } {
  const notes: string[] = [], tagsOf = new Map(input.nodes.map(n => [n.id, n.tags]));
  // Where every mapped point lies beside the route.
  const ways: Way[] = [];
  let hint = 0;
  for (const w of input.ways) {
    const main = isMain(w.tags), kind = main ? 'road' : kindOf(w.tags);
    if (!kind || w.points.length < 2) continue;
    const raw = w.points.map(([lat, lon, h], i) => ({ lat, lon, h, node: w.nodes[i] ?? -1, ...flat(route, lat, lon) }));
    const first = coarse(route, raw[0]!); if (first === null) continue; hint = first;
    const p: P[] = raw.map(q => { const at = route.project(q.x, q.z, hint, 900); hint = at.chainage; return { ...q, s: at.chainage, d: at.lateral }; });
    if (Math.min(...p.map(q => off(route, q))) > REACH_M) continue;
    const reversed = w.tags.oneway === '-1';
    if (reversed) p.reverse();
    const oneway = reversed || w.tags.oneway === 'yes' || w.tags.oneway === '1' || w.tags.junction === 'roundabout' || ((w.tags.highway === 'motorway' || w.tags.highway === 'motorway_link') && w.tags.oneway !== 'no');
    const bridge = !!w.tags.bridge && w.tags.bridge !== 'no', tunnel = !!w.tags.tunnel && w.tags.tunnel !== 'no', layer = number(w.tags.layer) ?? (bridge ? 1 : tunnel ? -1 : 0);
    const lanes = Math.max(1, Math.min(8, Math.round(number(w.tags.lanes) ?? (kind === 'ramp' ? 1 : 2))));
    ways.push({ id: w.id, tags: w.tags, kind, main, oneway, lanes: kind === 'path' || kind === 'rail' ? 1 : lanes, layer, bridge, name: w.tags.name ?? w.tags.ref ?? '', cls: (w.tags.highway ?? 'rail').replace('_link', ''), p });
  }
  const mains = ways.filter(w => w.main && median(w.p.map(q => Math.abs(q.d))) < 120), rest = ways.filter(w => !w.main);
  if (!mains.length) return { groups: [], report: { mainKm: [0, 0], links: 0, ramps: 0, notes: ['no Highway 1 on the map here'], crossings: [], bridges: [] } };
  const carriagewayOf = (w: Way): LinkCarriageway | null => !w.oneway ? null : w.p.at(-1)!.s >= w.p[0]!.s ? 'with' : 'against';
  const mainNodes = new Map<number, { way: Way; at: number }>();
  for (const way of mains) way.p.forEach((q, at) => { if (q.node >= 0) mainNodes.set(q.node, { way, at }); });

  // Ramps that hang together and touch the highway.
  const links = rest.filter(w => w.kind === 'ramp'), linkAt = new Map<number, Way[]>();
  for (const w of links) for (const q of w.p) if (q.node >= 0) push(linkAt, q.node, w);
  const wanted = new Set<Way>();
  const spread = (w: Way) => { const queue = [w]; while (queue.length) { const c = queue.pop()!; if (wanted.has(c)) continue; wanted.add(c); for (const q of c.p) if (!mainNodes.has(q.node)) for (const n of linkAt.get(q.node) ?? []) if (!wanted.has(n)) queue.push(n); } };
  for (const w of links) if (w.p.some(q => mainNodes.has(q.node))) spread(w);
  // What crosses the highway without meeting it.
  const crossers = new Set<Way>();
  for (const w of rest) if (!w.p.some(q => mainNodes.has(q.node)) && mains.some(m => crosses(w.p, m.p))) crossers.add(w);
  for (const w of crossers) if (w.kind === 'ramp') spread(w);
  const touched = new Set<number>(); for (const w of wanted) for (const q of w.p) if (q.node >= 0) touched.add(q.node);
  // Roads are followed through the ways that carry them on.
  const roads = rest.filter(w => w.kind === 'road' && (w.cls !== 'track' && w.cls !== 'service' || crossers.has(w)));
  const seeds = roads.filter(w => crossers.has(w) || w.p.some(q => touched.has(q.node)));
  const extra = rest.filter(w => (w.kind === 'path' || w.kind === 'rail') && crossers.has(w));

  // A ramp ends where it meets a road, even when another carries straight on beyond it.
  const roadNodes = new Map<number, unknown>(mainNodes); for (const w of roads) for (const q of w.p) if (q.node >= 0) roadNodes.set(q.node, w);
  const chains = [...chain(splitAt([...wanted], roadNodes), 'r', roadNodes), ...chain(roads, 'c', mainNodes).filter(c => c.ways.some(w => seeds.includes(w))), ...footpaths(extra, rest, notes)];
  // Roads reach only a little past the last thing they are here for.
  const kept: Chain[] = [];
  for (const c of chains) {
    if (c.kind !== 'ramp') {
      const us = distances(c.p), why: number[] = [];
      c.p.forEach((q, i) => { if (touched.has(q.node)) why.push(us[i]!); });
      for (const m of mains) for (const u of crossingsOf(c.p, us, m.p)) why.push(u);
      if (!why.length) continue;
      // A road that comes near again far away is another crossing: keep the parts apart.
      why.sort((a, b) => a - b);
      const spans: Array<[number, number]> = [];
      for (const u of why) { const last = spans.at(-1); if (last && u - last[1] < 700) last[1] = u; else spans.push([u, u]); }
      spans.forEach(([a, b], i) => { const part = cut(c, us, a - ROAD_TAIL_M, b + ROAD_TAIL_M, spans.length > 1 ? `${c.id}.${i}` : c.id); if (part) kept.push(part); });
    } else kept.push(c);
  }
  // Nothing past the ground the game shapes.
  const near: Chain[] = [];
  for (const c of kept) {
    const us = distances(c.p), out = c.p.map(q => off(route, q) > OUT_M);
    if (!out.some(Boolean)) { near.push(c); continue; }
    let from = -1;
    for (let i = 0, k = 0; i <= c.p.length; i++) {
      if (i < c.p.length && !out[i]) { if (from < 0) from = i; continue; }
      if (from >= 0 && i - from > 1) { const part = cut(c, us, us[from]!, us[i - 1]!, k ? `${c.id}~${k}` : c.id); k++; if (part) near.push(part); }
      from = -1;
    }
    notes.push(`${c.name || c.id} at km ${km(c.p[0]!.s)} is cut where it runs more than ${OUT_M} m from the highway`);
  }

  // Under the highway only where it stands on a bridge, its own or one made for the road here: elsewhere a footpath is left
  // out, and a road stops at the foot of the embankment on either side.
  const open: Chain[] = [], bridges: Array<[number, number]> = [];
  for (const c of near) {
    const us = distances(c.p), shut: number[] = [];
    for (const m of mains) for (const u of crossingsOf(c.p, us, m.p)) {
      const over = c.bridges.some(([a, b]) => u >= a - 2 && u <= b + 2) || !m.bridge && c.level > m.layer; let i = 1; while (i < us.length - 1 && us[i]! < u) i++;
      if (!over && ![-10, -5, 0, 5, 10].some(d => { const at = route.sample(Math.max(0, Math.min(route.length, c.p[i]!.s + d))).structure; return at === 'bridge' || at === 'tunnel'; })) {
        // A road that the map takes under the highway gets a bridge over it, long enough for its width and slant.
        const s = c.p[i]!.s, f = route.sample(s), dx = c.p[i]!.x - c.p[i - 1]!.x, dz = c.p[i]!.z - c.p[i - 1]!.z, across = Math.abs(dx * Math.cos(f.heading) - dz * Math.sin(f.heading)) / (Math.hypot(dx, dz) || 1);
        const half = Math.max(13, (c.lanes * LANE_M / 2 + 1.2) / Math.max(.5, across) + Math.min(14, 9 * Math.sqrt(1 - across * across) / Math.max(.5, across)) + 5);
        if ((c.kind === 'road' || c.kind === 'ramp') && (m.bridge || c.level < m.layer) && s > 60 && s < route.length - 60) bridges.push([Math.round(s - half), Math.round(s + half)]); else shut.push(u);
      }
    }
    if (!shut.length) { open.push(c); continue; }
    notes.push(`${c.name || c.id} passes under at km ${km(c.p[0]!.s)}, where the game's highway has no bridge`);
    if (c.kind === 'path' || c.kind === 'rail') continue;
    const a = Math.min(...shut) - UNDER_GAP_M, b = Math.max(...shut) + UNDER_GAP_M;
    for (const part of [cut(c, us, 0, a, c.id), cut(c, us, b, us.at(-1)!, `${c.id}'`)]) if (part && (part.kind !== 'ramp' || lengthOf(part.p) > 60)) open.push(part);
  }

  // Ends: on the highway, on another link.
  for (const c of open) {
    const [a, b] = [c.p[0]!, c.p.at(-1)!];
    if (c.kind === 'ramp') {
      const end = (q: P, inner: P): LinkCarriageway | undefined => {
        const m = mainNodes.get(q.node); if (!m) return undefined;
        const way = carriagewayOf(m.way) ?? (inner.d > m.way.p[m.at]!.d ? 'with' : 'against');
        // A two-way road far over on the wrong side: one that shares the highway's number for a while (Hope), not the highway drawn here.
        return !m.way.oneway && (way === 'with' ? 1 : -1) * q.d < -45 ? undefined : way;
      };
      const far = (from: 0 | 1) => { const us = distances(c.p), want = from ? us.at(-1)! - 60 : 60; let i = 0; while (i < us.length - 1 && us[i]! < want) i++; return c.p[i]!; };
      const l = end(a, far(0)), j = end(b, far(1));
      if (l && c.oneway) { c.leaves = l; c.exit = tagsOf.get(a.node)?.ref; }
      if (j && c.oneway) c.joins = j;
      if ((l || j) && !c.oneway) notes.push(`two-way ramp ${c.id} at km ${km((l ? a : b).s)} meets the highway`);
    }
  }
  const usable = open.filter(c => {
    // Ramps on the median side (the HOV lanes' own exits) have no place to leave from yet.
    for (const [where, i, k] of [[c.leaves, 0, 1], [c.joins, c.p.length - 1, -1]] as const) {
      if (!where) continue;
      const side = where === 'with' ? 1 : -1, m = mainNodes.get(c.p[i]!.node)!, us = distances(c.p), base = us[i]!;
      const probe = c.p.filter((_, n) => { const u = (us[n]! - base) * k; return u > 40 && u < 260; });
      const line = m.way.p[m.at]!.d, inward = probe.filter(q => side * (q.d - line) < -2).length;
      if (probe.length && inward > probe.length * .6) { notes.push(`left-hand ramp ${c.name || c.id} at km ${km(c.p[i]!.s)} is left out`); return false; }
    }
    return lengthOf(c.p) > 25;
  });
  // Turning lanes at a crossing on the level are a few metres of curve, not ramps with a merge of
  // their own. A short link counts as a ramp only where a road passes over or under the highway near it.
  const separated = usable.flatMap(c => { const us = distances(c.p); return mains.some(m => crossingsOf(c.p, us, m.p).length) ? [c.p.reduce((x, y) => Math.abs(y.d) < Math.abs(x.d) ? y : x).s] : []; });
  const turning = usable.filter(c => c.kind === 'ramp' && (c.leaves || c.joins) && (c.leaves && c.joins ? lengthOf(c.p) < 260 : lengthOf(c.p) < TURN_LANE_M && !separated.some(at => Math.abs(at - c.p[c.leaves ? 0 : c.p.length - 1]!.s) < 700)));
  if (turning.length) { notes.push(`${turning.length} turning lanes at crossings on the level are left out`); for (const c of turning) usable.splice(usable.indexOf(c), 1); }
  // What is left must hang together with something that touches or crosses the highway.
  {
    const at = new Map<number, Chain[]>(); for (const c of usable) for (const q of c.p) if (q.node >= 0) push(at, q.node, c);
    const seen = new Set(usable.filter(c => c.leaves || c.joins || mains.some(m => crosses(c.p, m.p)))), queue = [...seen];
    while (queue.length) for (const q of queue.pop()!.p) for (const n of at.get(q.node) ?? []) if (!seen.has(n)) { seen.add(n); queue.push(n); }
    for (const c of [...usable]) if (!seen.has(c)) usable.splice(usable.indexOf(c), 1);
  }
  // A road that meets the highway at a junction on the level stops at its edge; a one-way road that runs into it there would be a merge from the left, which the drawn highway has no place for.
  for (const c of [...usable]) if (c.kind === 'road') for (const [q, end] of [[c.p[0]!, 'start'], [c.p.at(-1)!, 'end']] as const) {
    const m = mainNodes.get(q.node); if (!m || q.s <= 0 || q.s >= route.length) continue;
    if (!c.oneway) { c.meets = end; continue; }
    const side = (carriagewayOf(m.way) ?? 'with') === 'with' ? 1 : -1, probe = c.p.filter(v => dist(v, q) > 40 && dist(v, q) < 200), line = m.way.p[m.at]!.d;
    if (probe.length && probe.filter(v => side * (v.d - line) < -2).length > probe.length * .6 && usable.includes(c)) { notes.push(`${c.name || c.id} at km ${km(q.s)} left out: it runs into the highway from its middle`); usable.splice(usable.indexOf(c), 1); }
  }
  let beside = 0;
  for (const c of [...usable]) if (c.kind === 'path' && /wildlife/i.test(c.name)) usable.splice(usable.indexOf(c), 1); // drawn as an overpass of its own (highway-structures.ts)
  // The footpath along a road that crosses by a bridge is part of that road.
  for (const c of [...usable]) if (c.kind === 'path' && c.bridges.length) {
    const own = c.ways[0]!.p, road = usable.find(o => o.kind === 'road' && o.bridges.length && own.filter(v => o.p.some((q, i) => i > 0 && segment(o.p[i - 1]!, q, v.x, v.z) < 11)).length > own.length * .7);
    if (road) { beside++; usable.splice(usable.indexOf(c), 1); }
  }
  if (beside) notes.push(`${beside} footpaths along a road's own bridge are left out`);
  let lengthened = 0; const hosts = new Map<number, Chain[]>();
  for (const c of usable) for (const q of c.p) if (q.node >= 0) push(hosts, q.node, c);
  const rank = (c: Chain) => (c.kind === 'road' ? 0 : 20) - c.lanes;
  for (const c of usable) for (const end of ['startsOn', 'endsOn'] as const) {
    if (end === 'startsOn' ? c.leaves : c.joins) continue;
    const q = end === 'startsOn' ? c.p[0]! : c.p.at(-1)!;
    const host = (hosts.get(q.node) ?? []).filter(h => h !== c).sort((a, b) => Number(isEnd(a, q.node)) - Number(isEnd(b, q.node)) || rank(a) - rank(b))[0];
    // Two that only meet end to end: the later one rests on the earlier.
    if (host && !(host.startsOn === c.id || host.endsOn === c.id)) c[end] = host.id;
  }

  // The map's piece of a footbridge, railway or road may stop on the bridge itself: it goes on in the same direction until it can be down on the ground.
  for (const c of usable) for (const start of [true, false]) {
    const us = distances(c.p), end = us.at(-1)!, tip = start ? c.p[0]! : c.p.at(-1)!, u = start ? 0 : end;
    if (c.kind === 'path' && rest.some(w => w.kind === 'road' && w.p.some(q => q.node >= 0 && q.node === tip.node))) continue; // On a street already.
    if ((start ? c.startsOn || c.leaves : c.endsOn || c.joins) || !c.bridges.some(([a, b]) => u >= a - 3 && u <= b + 3) || (hosts.get(tip.node)?.length ?? 0) > 1) continue;
    const inner = (start ? c.p : [...c.p].reverse()).find(q => dist(q, tip) > 12) ?? tip, l = dist(tip, inner); if (l < 2) continue;
    const dir = { x: (tip.x - inner.x) / l, z: (tip.z - inner.z) / l }, out: P[] = [];
    const sky = /SkyTrain|Line$/.test(c.name), length = c.kind === 'path' ? 75 : c.kind === 'rail' ? 240 : 90;
    for (let d = 15; d <= length; d += 15) {
      const x = tip.x + dir.x * d, z = tip.z + dir.z * d;
      if (c.kind !== 'rail' && usable.some(o => o !== c && o.kind !== 'path' && o.p.some((v, i) => i > 0 && segment(o.p[i - 1]!, v, x, z) < 9))) break;
      const at = route.frame.toGlobal({ x, y: 0, z }), q = route.project(x, z, tip.s, 900); if (Math.abs(q.lateral) < Math.max(18, Math.abs(tip.d) - 1)) break;
      out.push({ lat: at.lat, lon: at.lon, h: tip.h, x, z, s: q.chainage, d: q.lateral, node: -1 });
    }
    if (!out.length) continue;
    if (c.kind === 'path') { const kerb = toStreet(out.at(-1)!, rest.filter(w => w.kind === 'road'), GAP_M * 1.5); if (kerb) out.push(kerb); }
    const added = lengthOf([tip, ...out]); if (start) { c.p = [...out.reverse(), ...c.p]; c.bridges = c.bridges.map(([a, b]) => [a + added, b + added]); }
    else c.p = [...c.p, ...out];
    if (sky) c.bridges = c.bridges.map(([a, b]) => start && a <= added + 3 ? [0, b] : !start && b >= end - 3 ? [a, end + added] : [a, b]);
    lengthened++;
  }
  if (lengthened) notes.push(`${lengthened} ends of bridges run on to the ground`);

  // A footpath to a street that is not one of these stops at its kerb, not in the middle of it.
  for (const c of usable) if (c.kind === 'path') for (const start of [true, false]) {
    if (start ? c.startsOn : c.endsOn) continue;
    const tip = start ? c.p[0]! : c.p.at(-1)!, street = rest.find(w => w.kind === 'road' && w.p.some((q, i) => i > 0 && segment(w.p[i - 1]!, q, tip.x, tip.z) < .5)); if (!street) continue;
    const us = distances(c.p), back = street.lanes * LANE_M / 2 + .5, part = cut(c, us, start ? back : 0, us.at(-1)! - (start ? 0 : back), c.id); if (part) { c.p = part.p; c.bridges = part.bridges; }
  }

  // Interchanges: what touches or crosses.
  const parent = new Map<Chain, Chain>(usable.map(c => [c, c])), root = (c: Chain): Chain => { while (parent.get(c) !== c) c = parent.get(c)!; return c; };
  const byId = new Map(usable.map(c => [c.id, c]));
  for (const c of usable) for (const id of [c.startsOn, c.endsOn]) if (id) parent.set(root(c), root(byId.get(id)!));
  for (let i = 0; i < usable.length; i++) for (let j = i + 1; j < usable.length; j++) if (root(usable[i]!) !== root(usable[j]!) && (crosses(usable[i]!.p, usable[j]!.p) || touches(usable[i]!, usable[j]!))) parent.set(root(usable[i]!), root(usable[j]!));
  const clusters = new Map<Chain, Chain[]>(); for (const c of usable) push(clusters, root(c), c);

  // Which side of the highway each of them passes, by the map.
  const crossings: MappedCrossing[] = [];
  for (const c of usable) {
    const us = distances(c.p);
    for (const m of mains) for (const u of crossingsOf(c.p, us, m.p)) {
      const onBridge = c.bridges.some(([a, b]) => u >= a - 2 && u <= b + 2); let i = 1; while (i < us.length - 1 && us[i]! < u) i++;
      crossings.push({ s: c.p[i]!.s, name: c.name || c.id, kind: c.kind, over: onBridge || !m.bridge && c.level > m.layer, mainBridge: m.bridge });
    }
  }
  const profile = edgesAlong(route, mains);
  const groups: RoadLinkGroup[] = [...clusters.values()].map(list => {
    const ss = list.flatMap(c => c.p.map(q => q.s)), fromM = Math.max(0, Math.min(...ss)), toM = Math.min(route.length, Math.max(...ss));
    const exits = list.filter(c => c.exit).sort((a, b) => Number(a.leaves !== 'with') - Number(b.leaves !== 'with') || a.p[0]!.s - b.p[0]!.s), road = list.filter(c => c.kind === 'road').sort((a, b) => rank(a) - rank(b))[0];
    const exit = exits[0]?.exit ?? '', name = road?.name || exits[0]?.name || '';
    return { id: `${exit || 'x'}-${Math.round((fromM + toM) / 2)}`, exit, name, fromM: Math.round(fromM), toM: Math.round(toM), edges: profile(fromM - 250, toM + 250), links: list.map(specOf) };
  }).sort((a, b) => a.fromM - b.fromM);
  const joined: Array<[number, number]> = [];
  for (const [a, b] of bridges.sort((x, y) => x[0] - y[0])) { const last = joined.at(-1); if (last && a < last[1] + 12) last[1] = Math.max(last[1], b); else joined.push([a, b]); }
  return { groups, report: { mainKm: [Math.min(...mains.flatMap(m => m.p.map(q => q.s))) / 1000, Math.max(...mains.flatMap(m => m.p.map(q => q.s))) / 1000], links: usable.length, ramps: usable.filter(c => c.kind === 'ramp').length, notes, crossings, bridges: joined } };
}

const km = (s: number) => (s / 1000).toFixed(1);
const isEnd = (c: Chain, node: number) => c.p[0]!.node === node || c.p.at(-1)!.node === node;
function push<K, V>(map: Map<K, V[]>, key: K, value: V): void { const list = map.get(key); if (!list) map.set(key, [value]); else if (!list.includes(value)) list.push(value); }
function flat(route: WorldRoute, lat: number, lon: number): { x: number; z: number } { const p = route.frame.toLocal({ lat, lon, height: 0 }); return { x: p.x, z: p.z }; }
/** Distance from the nearest edge of the road (0 between the carriageways). */
function off(route: WorldRoute, q: { x: number; z: number; s: number; d: number }): number {
  const end = q.s <= 0 || q.s >= route.length ? 1e3 : 0;
  return Math.max(0, Math.abs(q.d)) + end;
}
const coarseCache = new WeakMap<WorldRoute, Array<{ s: number; x: number; z: number }>>();
function coarse(route: WorldRoute, q: { x: number; z: number }): number | null {
  let at = coarseCache.get(route);
  if (!at) { at = []; for (let s = 0; s <= route.length; s += 250) { const p = route.sample(s); at.push({ s, x: p.x, z: p.z }); } coarseCache.set(route, at); }
  let best = Infinity, s = 0; for (const p of at) { const d = (p.x - q.x) ** 2 + (p.z - q.z) ** 2; if (d < best) { best = d; s = p.s; } }
  return best < 2500 ** 2 ? s : null;
}
function distances(p: readonly P[]): number[] { const u = [0]; for (let i = 1; i < p.length; i++) u.push(u[i - 1]! + dist(p[i - 1]!, p[i]!)); return u; }
/** Distances along `p` at which it crosses `q` without sharing a node there. */
function crossingsOf(p: readonly P[], us: readonly number[], q: readonly P[]): number[] {
  const out: number[] = [];
  const box = (v: readonly P[]) => [Math.min(...v.map(a => a.x)), Math.max(...v.map(a => a.x)), Math.min(...v.map(a => a.z)), Math.max(...v.map(a => a.z))] as const, a = box(p), b = box(q);
  if (a[0] > b[1] || a[1] < b[0] || a[2] > b[3] || a[3] < b[2]) return out;
  for (let i = 1; i < p.length; i++) for (let j = 1; j < q.length; j++) {
    const p0 = p[i - 1]!, p1 = p[i]!, q0 = q[j - 1]!, q1 = q[j]!, rx = p1.x - p0.x, rz = p1.z - p0.z, sx = q1.x - q0.x, sz = q1.z - q0.z, den = rx * sz - rz * sx;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((q0.x - p0.x) * sz - (q0.z - p0.z) * sx) / den, v = ((q0.x - p0.x) * rz - (q0.z - p0.z) * rx) / den;
    if (t < 0 || t > 1 || v < 0 || v > 1) continue;
    if ([p0, p1].some(m => m.node >= 0 && (m.node === q0.node || m.node === q1.node))) continue;
    out.push(us[i - 1]! + (us[i]! - us[i - 1]!) * t);
  }
  return out;
}
const crosses = (p: readonly P[], q: readonly P[]) => crossingsOf(p, distances(p), q).length > 0;

function fromWays(id: string, ways: Way[], p: P[]): Chain {
  const weigh = (pick: (w: Way) => number) => { const v = ways.flatMap(w => new Array<number>(Math.max(1, Math.round(lengthOf(w.p) / 10))).fill(pick(w))); return median(v); };
  const bridges: Array<[number, number]> = []; let u = 0;
  for (const w of ways) { const l = lengthOf(w.p); if (w.bridge) { const last = bridges.at(-1); if (last && u - last[1] < 1) last[1] = u + l; else bridges.push([u, u + l]); } u += l; }
  const layers = ways.map(w => w.layer), level = layers.reduce((a, b) => Math.abs(b) > Math.abs(a) ? b : a, 0);
  const names = new Map<string, number>(); for (const w of ways) if (w.name) names.set(w.name, (names.get(w.name) ?? 0) + lengthOf(w.p));
  return { id, kind: ways[0]!.kind, ways, p, oneway: ways[0]!.oneway, lanes: weigh(w => w.lanes), name: [...names].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '', bridges, level };
}

/** Joins ways end to end where a driver would say it is the same road, and ends them where they meet another. */
function chain(list: readonly Way[], prefix: string, stop: ReadonlyMap<number, unknown>): Chain[] {
  const ends = new Map<number, Array<{ way: Way; start: boolean }>>(), through = new Set<number>();
  for (const way of list) {
    way.p.forEach((q, i) => { if (q.node >= 0 && i > 0 && i < way.p.length - 1) through.add(q.node); });
    for (const start of [true, false]) { const node = (start ? way.p[0]! : way.p.at(-1)!).node; if (node >= 0) (ends.get(node) ?? ends.set(node, []).get(node)!).push({ way, start }); }
  }
  /** Direction of a way as it leaves the node. */
  const heading = (e: { way: Way; start: boolean }) => { const p = e.start ? e.way.p : [...e.way.p].reverse(); let i = 1; while (i < p.length - 1 && dist(p[0]!, p[i]!) < 15) i++; return Math.atan2(p[i]!.x - p[0]!.x, p[i]!.z - p[0]!.z); };
  const next = new Map<Way, { start?: Way; end?: Way }>(), slot = (w: Way) => next.get(w) ?? next.set(w, {}).get(w)!;
  for (const [node, at] of ends) {
    if (stop.has(node) || through.has(node) || at.length < 2) continue;
    const pairs: Array<{ a: typeof at[number]; b: typeof at[number]; cost: number }> = [];
    for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) {
      const a = at[i]!, b = at[j]!;
      if (a.way === b.way || a.way.oneway !== b.way.oneway || (a.way.oneway && a.start === b.start)) continue;
      let bend = Math.abs(heading(a) - heading(b)); bend = Math.abs(Math.PI - (bend > Math.PI ? 2 * Math.PI - bend : bend)) * 180 / Math.PI;
      const cost = bend + (a.way.name && b.way.name && a.way.name !== b.way.name ? 25 : 0) + (a.way.cls !== b.way.cls ? 15 : 0) + Math.abs(a.way.lanes - b.way.lanes) * 2;
      if (bend < (at.length === 2 ? 100 : 60)) pairs.push({ a, b, cost });
    }
    const used = new Set<object>();
    for (const { a, b } of pairs.sort((p, q) => p.cost - q.cost)) { if (used.has(a) || used.has(b)) continue; used.add(a); used.add(b); slot(a.way)[a.start ? 'start' : 'end'] = b.way; slot(b.way)[b.start ? 'start' : 'end'] = a.way; }
  }
  const out: Chain[] = [], done = new Set<Way>();
  const walk = (first: Way, forward: boolean) => {
    const ways: Way[] = [], points: P[] = []; let w: Way | undefined = first, ahead = forward;
    while (w && !done.has(w)) {
      done.add(w); const p: P[] = ahead ? w.p : [...w.p].reverse(); ways.push(ahead ? w : { ...w, p }); points.push(...(points.length ? p.slice(1) : p));
      const n: Way | undefined = slot(w)[ahead ? 'end' : 'start']; if (!n) break;
      ahead = slot(n).start === w && (slot(n).end !== w || n.p[0]!.node === points.at(-1)!.node); w = n;
    }
    // The original ways keep their identity for "is this one of the wanted".
    const c = fromWays(`${prefix}${out.length}`, ways, points); c.ways = ways.map(v => list.find(o => o.id === v.id) ?? v); out.push(c);
  };
  for (const w of list) { if (done.has(w)) continue; const n = next.get(w); if (!n?.start) walk(w, true); else if (!n.end && !w.oneway) walk(w, false); }
  for (const w of list) if (!done.has(w)) walk(w, true); // closed loops
  return out;
}

/** A path over or under the highway is followed this far along the map's paths to the nearest street. */
const PATH_REACH_M = 320, /** ... this far where they reach none, a trail into the woods, */ TRAIL_M = 120, /** and this far straight to a street beside its end where the map goes no further. */ GAP_M = 45;
/** The nearest point of a street on the same side of the highway. */
function toStreet(end: P, streets: readonly Way[], reach: number): P | undefined {
  let best: P | undefined, least = reach;
  for (const w of streets) for (let i = 1; i < w.p.length; i++) {
    const a = w.p[i - 1]!, b = w.p[i]!, dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((end.x - a.x) * dx + (end.z - a.z) * dz) / (dx * dx + dz * dz || 1))), mix = (m: number, n: number) => m + (n - m) * t, x = mix(a.x, b.x), z = mix(a.z, b.z), away = Math.hypot(end.x - x, end.z - z);
    if (away > 1 && away < least && mix(a.d, b.d) * end.d > 0) { least = away; best = { lat: mix(a.lat, b.lat), lon: mix(a.lon, b.lon), h: mix(a.h, b.h), x, z, s: mix(a.s, b.s), d: mix(a.d, b.d), node: -1 }; }
  }
  return best;
}
/**
 * The map cuts a path into pieces at every change (a bridge, a surface), so the piece that crosses the highway begins and
 * ends in the grass. Each is carried on over the pieces that join it, to the street or trail that people walk there from.
 */
function footpaths(crossing: readonly Way[], rest: readonly Way[], notes: string[]): Chain[] {
  const streets = rest.filter(w => w.kind === 'road' || w.kind === 'ramp'), street = new Set(streets.flatMap(w => w.p.map(q => q.node)).filter(n => n >= 0)), at = new Map<number, Array<{ way: Way; i: number }>>(), used = new Set<Way>(), out: Chain[] = [];
  for (const way of rest) if (way.kind === 'path') way.p.forEach((q, i) => { if (q.node >= 0) { const list = at.get(q.node); if (list) list.push({ way, i }); else at.set(q.node, [{ way, i }]); } });
  /** The way on from an end, as pieces of ways that begin there. */
  const onward = (own: Way, tip: P, back: P): Way[] => {
    if (street.has(tip.node)) return [];
    const reached = new Map<number, { u: number; p: P; from?: number; way?: Way; i?: number; k?: number }>([[tip.node, { u: 0, p: tip }]]), open = [tip.node], done = new Set<number>(); let goal: number | undefined;
    while (open.length) {
      open.sort((a, b) => reached.get(a)!.u - reached.get(b)!.u); const node = open.shift()!, here = reached.get(node)!; if (done.has(node)) continue; done.add(node);
      if (street.has(node)) { goal = node; break; }
      for (const { way, i } of at.get(node) ?? []) for (const step of [-1, 1]) {
        // On to the way's next point that the map itself names: those between only carry the height of the land.
        let k = i + step, u = here.u; if (way === own) continue; for (; way.p[k]; k += step) { u += dist(way.p[k - step]!, way.p[k]!); if (way.p[k]!.node >= 0) break; }
        const q = way.p[k]; if (!q || done.has(q.node)) continue;
        // Not back over the highway or along its edge, and not beyond the ground the game shapes.
        if (u > PATH_REACH_M || Math.abs(q.d) > OUT_M || Math.abs(tip.d) > 18 && (q.d * tip.d <= 0 || Math.abs(q.d) < 17) || (reached.get(q.node)?.u ?? Infinity) <= u) continue;
        reached.set(q.node, { u, p: q, from: node, way, i, k }); open.push(q.node);
      }
    }
    // No street: along the trail that leads on the straightest and the longest.
    if (goal === undefined) {
      const l = dist(tip, back) || 1, score = (e: { u: number; p: P }) => e.u > TRAIL_M ? -Infinity : Math.min(e.u, 60) + ((e.p.x - tip.x) * (tip.x - back.x) + (e.p.z - tip.z) * (tip.z - back.z)) / l;
      goal = [...reached].filter(([, e]) => e.u > 5).sort((a, b) => score(b[1]) - score(a[1]))[0]?.[0]; if (goal !== undefined && score(reached.get(goal)!) < 0) goal = undefined;
    }
    const steps: Way[] = [];
    for (let n = goal; n !== undefined && reached.get(n)!.way; n = reached.get(n)!.from) { const e = reached.get(n)!, p = e.i! < e.k! ? e.way!.p.slice(e.i!, e.k! + 1) : e.way!.p.slice(e.k!, e.i! + 1).reverse(), last = steps[0]; if (last && last.id === e.way!.id) steps[0] = { ...last, p: [...p, ...last.p.slice(1)] }; else steps.unshift({ ...e.way!, p }); used.add(e.way!); }
    const end = steps.at(-1)?.p.at(-1) ?? tip, kerb = street.has(end.node) || Math.abs(end.d) < 18 ? undefined : toStreet(end, streets, GAP_M);
    if (kerb) steps.push({ ...(steps.at(-1) ?? own), bridge: false, p: [end, kerb] });
    return steps;
  };
  let joined = 0, loose = 0;
  for (const [n, w] of crossing.entries()) {
    if (w.kind !== 'path') { out.push(fromWays(`p${n}`, [w], w.p)); continue; }
    if (used.has(w)) continue; used.add(w);
    const after = onward(w, w.p.at(-1)!, w.p.at(-2)!), before = onward(w, w.p[0]!, w.p[1]!).reverse().map(v => ({ ...v, p: [...v.p].reverse() })), ways = [...before, w, ...after], p = ways.flatMap((v, i) => i ? v.p.slice(1) : v.p);
    if (street.has(p[0]!.node) || p[0]!.node < 0) joined++; else loose++; if (street.has(p.at(-1)!.node) || p.at(-1)!.node < 0) joined++; else loose++;
    const c = fromWays(`p${n}`, ways, p); c.level = w.layer; c.ways = [w]; out.push(c);
  }
  if (joined + loose) notes.push(`footpaths over or under the highway: ${joined} ends at a street, ${loose} on a trail`);
  return out;
}

/** Ways cut in two at the nodes named. */
function splitAt(list: readonly Way[], stop: ReadonlyMap<number, unknown>): Way[] {
  return list.flatMap(w => {
    const out: Way[] = []; let from = 0;
    for (let i = 1; i < w.p.length; i++) if (i === w.p.length - 1 || stop.has(w.p[i]!.node)) { out.push({ ...w, id: out.length ? w.id + out.length / 1000 : w.id, p: w.p.slice(from, i + 1) }); from = i; }
    return out;
  });
}

/** Part of a chain between two distances along it. */
function cut(c: Chain, us: readonly number[], from: number, to: number, id: string): Chain | null {
  const total = us.at(-1)!, a = Math.max(0, from), b = Math.min(total, to); if (b - a < 20) return null;
  const at = (u: number): P => { let i = 1; while (i < us.length - 1 && us[i]! < u) i++; const p = c.p[i - 1]!, q = c.p[i]!, t = Math.max(0, Math.min(1, (u - us[i - 1]!) / Math.max(1e-6, us[i]! - us[i - 1]!))), mix = (m: number, n: number) => m + (n - m) * t; return { lat: mix(p.lat, q.lat), lon: mix(p.lon, q.lon), h: mix(p.h, q.h), x: mix(p.x, q.x), z: mix(p.z, q.z), s: mix(p.s, q.s), d: mix(p.d, q.d), node: t <= 0 ? p.node : t >= 1 ? q.node : -1 }; };
  const p = [at(a), ...c.p.filter((_, i) => us[i]! > a + .5 && us[i]! < b - .5), at(b)];
  return { ...c, id, p, bridges: c.bridges.map(([x, y]): [number, number] => [Math.max(0, x - a), Math.min(b - a, y - a)]).filter(([x, y]) => y > x) };
}

/** Outside lane edges of the mapped carriageways along the highway. */
function edgesAlong(route: WorldRoute, mains: readonly Way[]): (from: number, to: number) => Array<[number, number, number]> {
  const pieces: Array<{ a: P; b: P; side: 1 | -1 | 0; half: number }> = [];
  for (const w of mains) for (let i = 1; i < w.p.length; i++) {
    const a = w.p[i - 1]!, b = w.p[i]!; pieces.push({ a, b, side: !w.oneway ? 0 : w.p.at(-1)!.s >= w.p[0]!.s ? 1 : -1, half: w.lanes * LANE_M / 2 });
  }
  return (from, to) => {
    const out: Array<[number, number, number]> = [], lo = Math.max(0, from), hi = Math.min(route.length, to), n = Math.max(1, Math.round((hi - lo) / 60));
    for (let k = 0; k <= n; k++) {
      const s = lo + (hi - lo) * k / n; let left = Infinity, right = -Infinity;
      for (const { a, b, side, half } of pieces) {
        const u = Math.min(a.s, b.s), v = Math.max(a.s, b.s); if (s < u || s > v) continue;
        const d = a.d + (b.d - a.d) * (v > u ? (s - a.s) / (b.s - a.s) : 0);
        if (side >= 0) right = Math.max(right, d + half);
        if (side <= 0) left = Math.min(left, d - half);
      }
      if (!Number.isFinite(left)) left = highwaySide(route, s, -1).line; if (!Number.isFinite(right)) right = highwaySide(route, s, 1).line;
      if (right - left > 5) out.push([Math.round(s), r1(left), r1(right)]);
    }
    // Drop what a straight line between its neighbours already says.
    return out.filter((e, i) => { if (!i || i === out.length - 1) return true; const a = out[i - 1]!, b = out[i + 1]!, t = (e[0] - a[0]) / Math.max(1, b[0] - a[0]); return Math.abs(a[1] + (b[1] - a[1]) * t - e[1]) > .25 || Math.abs(a[2] + (b[2] - a[2]) * t - e[2]) > .25; });
  };
}
const r1 = (v: number) => Math.round(v * 10) / 10;

function specOf(c: Chain): RoadLinkSpec {
  // Points a line needs: within 25 cm sideways and 40 cm in height of the mapped one, never more than 120 m apart.
  const p = thin(c.p);
  return {
    id: c.id, kind: c.kind, ...(c.name ? { name: c.name } : {}), lanes: c.lanes, oneway: c.oneway, level: c.level,
    points: p.map(q => [Math.round(q.lat * 1e6) / 1e6, Math.round(q.lon * 1e6) / 1e6, r1(q.h)] as const),
    ...(c.leaves ? { leaves: c.leaves, ...(c.exit ? { exit: c.exit } : {}) } : {}), ...(c.joins ? { joins: c.joins } : {}), ...(c.meets ? { meets: c.meets } : {}), ...(c.startsOn ? { startsOn: c.startsOn } : {}), ...(c.endsOn ? { endsOn: c.endsOn } : {}),
    ...(c.bridges.length ? { bridges: c.bridges.map(([a, b]) => [Math.round(a), Math.round(b)] as const) } : {}),
  };
}
function thin(p: readonly P[]): P[] {
  const us = distances(p), keep = new Set([0, p.length - 1]);
  const split = (a: number, b: number) => {
    if (b - a < 2) return; let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const A = p[a]!, B = p[b]!, q = p[i]!, dx = B.x - A.x, dz = B.z - A.z, l = Math.hypot(dx, dz) || 1, side = Math.abs((q.x - A.x) * dz - (q.z - A.z) * dx) / l, t = (us[i]! - us[a]!) / Math.max(1e-6, us[b]! - us[a]!), up = Math.abs(A.h + (B.h - A.h) * t - q.h);
      const e = Math.max(side / .25, up / 1.2); if (e > worst) { worst = e; at = i; }
    }
    if (worst > 1 || us[b]! - us[a]! > 120 && at > 0) { keep.add(at); split(a, at); split(at, b); }
  };
  split(0, p.length - 1);
  return p.filter((_, i) => keep.has(i));
}
