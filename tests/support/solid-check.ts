import { ferrySolids } from '../../src/world/ferry-terminal';
import { roadsidePosts } from '../../src/world/roadside-damage';
/**
 * Looks at a tile as it is drawn and asks of every tree and wall whether it stops a car, and of everything that stops a
 * car whether it stands clear of the pavement. It goes by the drawn shapes, not by the lists the solids are made from, so a
 * new kind of thing that somebody draws beside the road is found too.
 */
import { CARD, CARD_MODE } from '../../src/world/land-scatter';
import { FACE } from '../../src/world/land-things';
import { FOREST_SPECIES, formOf } from '../../src/world/forest-mix';
import { trunkFor } from '../../src/render/roadside-trees';
import { TREE_TABLE } from '../../src/render/generated/trees';
import { THING_STRIDE, TREE_STRIDE, trunkOf } from '../../src/world/solid-land';
import { SurfaceSampler } from '../../src/world/surface-sampler';
import type { WorldRoute } from '../../src/world/route';
import type { DrawnTile } from './ground-tiles';

/** Trees at least this tall as drawn stop a car; walls at least this high and this large do. */
const TREE_M = 3, WALL_HIGH_M = 1.1, WALL_M2 = 1.2;
/** Free ground between a post and the road, metres. */
const POST_ROOM_M = .4;
const WALL_ROOM_M = .3;
/** The lowest car of the game is about this high. */
const CAR_HIGH_M = 1.1;
/** The game's hedges give way: their leaf colour and that of their tops. */
const HEDGES = new Set(['62,84,44', '84,108,58']);
export interface Fault { readonly what: string; readonly km: number; readonly lateralM: number }
export interface SolidReport { passable: Fault[]; onPavement: Fault[]; trees: number; walls: number; things: number }

/** `edgeM`: how far from the road the car may go at a chainage (src/app/map-edge.ts). */
export function checkTile(route: WorldRoute, tile: DrawnTile, beside: readonly DrawnTile[], edgeM: (chainage: number) => number): SolidReport {
  const ground = tile.ground!, solid = ground.solidLand, { anchor } = tile, middle = (tile.interval[0] + tile.interval[1]) / 2, out: SolidReport = { passable: [], onPavement: [], trees: 0, walls: 0, things: 0 };
  const place = (x: number, z: number) => { const p = route.project(x, z, middle, 3000); return { km: +(p.chainage / 1000).toFixed(3), lateralM: +p.lateral.toFixed(1), reached: p.distance < edgeM(p.chainage) }; };
  const fault = (list: Fault[], what: string, x: number, z: number) => { const { km, lateralM, reached } = place(x, z); if (reached) list.push({ what, km, lateralM }); };
  const forest = ground.forest ?? new Float32Array(0), close = solid?.close ?? new Float32Array(0), things = solid?.things ?? new Float32Array(0), own = forest.length / TREE_STRIDE, held = new Set(solid?.treeCells.items);
  const pavement = [tile, ...beside].flatMap(t => t.surfaces.filter(s => s.kind === 'road' || s.kind === 'shoulder').map(s => ({ kind: s.kind, at: t.anchor, sampler: new SurfaceSampler([s], 32) })));
  // ---- Trees: the forest, those that stand near the camera, the planted ones, and the cards that nothing stands in for.
  for (const [list, from] of [[forest, 0], [close, own]] as const) for (let i = 0; i < list.length / TREE_STRIDE; i++) {
    const at = i * TREE_STRIDE, code = list[at + 4]!, kind = FOREST_SPECIES[Math.floor(code)]!, turned = (code % 1) * 61.1, tall = TREE_TABLE.find(row => row.key === formOf(kind, list[at + 3]!, turned % 1))!.heightM * list[at + 3]! / 20.3;
    if (tall < TREE_M || list[at + 3]! < TREE_M || kind === 'big-sagebrush') continue; out.trees++;
    if (!held.has(from + i)) fault(out.passable, `${kind} ${tall.toFixed(0)} m`, list[at]!, list[at + 2]!);
  }
  for (const tree of ground.trees ?? []) if (tree.species !== 'big-sagebrush' && tree.heightM >= TREE_M) { out.trees++; if (!trunkFor(tree)) fault(out.passable, `planted ${tree.species}`, tree.x, tree.z); }
  for (const part of ground.cards ?? []) for (let c = 0; c * 12 < part.positions.length; c++) {
    const layer = part.kind[c * 16]!, mode = part.kind[c * 16 + 1]!, high = part.shape[c * 16 + 9]!;
    if (high < TREE_M || layer === CARD.hedge || mode === CARD_MODE.beyondClose || mode === CARD_MODE.beyondTrees) continue;
    if (layer === CARD.orchard) {
      // The middle tree of a row stands in the middle of its picture. A row cut short shows the trees that lie in it, 4.7 m apart; one shorter
      // than that can lie between two of them.
      const longM = Math.hypot(part.positions[c * 12 + 3]! - part.positions[c * 12]!, part.positions[c * 12 + 5]! - part.positions[c * 12 + 2]!), roomM = longM > 13.8 ? 1 : 2.4;
      if (longM < 4.7) continue;
      const x = anchor.x + (part.positions[c * 12]! + part.positions[c * 12 + 3]!) / 2, z = anchor.z + (part.positions[c * 12 + 2]! + part.positions[c * 12 + 5]!) / 2; let stands = false;
      for (let i = 0; i < close.length && !stands; i += TREE_STRIDE) stands = held.has(own + i / TREE_STRIDE) && Math.hypot(close[i]! - x, close[i + 2]! - z) < roomM;
      if (stands) continue;
    }
    fault(out.passable, layer === CARD.orchard ? 'orchard row' : `picture of trees ${layer}`, anchor.x + part.positions[c * 12]!, anchor.z + part.positions[c * 12 + 2]!);
  }
  // ---- Walls: a point just inside every large upright face has to lie in something solid, or within 0.3 m of it.
  const boxes = Array.from({ length: things.length / THING_STRIDE }, (_, i) => things.subarray(i * THING_STRIDE, (i + 1) * THING_STRIDE)); out.things = boxes.length;
  // Board panels now stop the car with a breakable centre post. Include
  // those live collider dimensions in the same wall and pavement checks.
  if(ground.things)for(const post of roadsidePosts(ground.things,anchor)){
    if(post.board)boxes.push(Float32Array.of(post.x,post.y,post.z,0,post.radiusM,post.heightM,.25,0));
  }
  const cells = new Map<string, Float32Array[]>(), key = (x: number, z: number) => `${Math.floor(x / 32)},${Math.floor(z / 32)}`;
  // The broad phase must include the narrow phase's full search radius.
  // A board centre and its face sample may be across a 32 m grid boundary.
  // The ferry terminal's halls, booths and cars have colliders of their own, which come with the race and not with a tile.
  const terminal = tile.interval[0] > 0 ? [] : ferrySolids(route).map(({ center, halfExtents: h, headingRad }) => Float32Array.of(center.x, center.y - h.y, center.z, h.z, h.x, h.y * 2, 0, Math.PI / 2 - headingRad));
  for (const b of [...boxes, ...terminal]) { const r = Math.hypot(b[3]!, b[4]!) + WALL_ROOM_M; for (let x = Math.floor((b[0]! - r) / 32); x <= Math.floor((b[0]! + r) / 32); x++) for (let z = Math.floor((b[2]! - r) / 32); z <= Math.floor((b[2]! + r) / 32); z++) { const k = `${x},${z}`, cell = cells.get(k); if (cell) cell.push(b); else cells.set(k, [b]); } }
  const up = solid?.up ?? { x: 0, y: 1, z: 0 };
  const stops = (x: number, z: number, y: number, room: number) => (cells.get(key(x, z)) ?? []).some(b => {
    const dx = x - b[0]!, dy = y - b[1]!, dz = z - b[2]!, high = dx * up.x + dy * up.y + dz * up.z; if (high > b[5]! + room || high < -b[6]! - room) return false;
    if (!b[3]) return Math.hypot(dx - up.x * high, dz - up.z * high) < b[4]! + room;
    const c = Math.cos(b[7]!), s = Math.sin(b[7]!); return Math.abs(dx * c + dz * s - high * (up.x * c + up.z * s)) < b[3]! + room && Math.abs(dz * c - dx * s - high * (up.z * c - up.x * s)) < b[4]! + room;
  });
  const terrain = new SurfaceSampler([ground], 48);
  for (const part of ground.things?.parts ?? []) for (let t = 0; t < part.indices.length; t += 3) {
    const v = [part.indices[t]!, part.indices[t + 1]!, part.indices[t + 2]!], first = v[0]!; if (part.colours[first * 4 + 3] === FACE.line || Math.abs(part.normals[first * 4 + 1]!) > 25 || HEDGES.has(part.colours.subarray(first * 4, first * 4 + 3).join())) continue;
    const p = v.map(i => [part.positions[i * 3]!, part.positions[i * 3 + 1]!, part.positions[i * 3 + 2]!] as const) as [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
    const ux = p[1][0] - p[0][0], uy = p[1][1] - p[0][1], uz = p[1][2] - p[0][2], wx = p[2][0] - p[0][0], wy = p[2][1] - p[0][1], wz = p[2][2] - p[0][2], area = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2, ys = p.map(q => q[1]);
    if (area < WALL_M2 || Math.max(...ys) - Math.min(...ys) < WALL_HIGH_M) continue;
    // The wall's foot is under its middle, by the way up of its land.
    const middleY = (ys[0]! + ys[1]! + ys[2]!) / 3, wallX = (p[0][0] + p[1][0] + p[2][0]) / 3 - part.normals[first * 4]! / 127 * .06, wallZ = (p[0][2] + p[1][2] + p[2][2]) / 3 - part.normals[first * 4 + 2]! / 127 * .06, under = terrain.sampleHeight(wallX, wallZ) ?? middleY, x = wallX + (under - middleY) * up.x / up.y, z = wallZ + (under - middleY) * up.z / up.y, floor = terrain.sampleHeight(x, z);
    // Gables, arms and lamp heads are over a car's roof.
    if (floor === undefined || Math.min(...ys) > floor + 2 || Math.max(...ys) < floor + .6) continue; out.walls++;
    if (stops(x + anchor.x, z + anchor.z, floor + anchor.y + .6, WALL_ROOM_M)) continue;
    // That place can lie off the face itself: under a beam that hangs over the ground, or over a bank that hides its foot. Then the face has to
    // be solid all over, at the height of a car's body above the ground below each point, or along its lower edge if it starts higher.
    // A face of which nothing stands 30 cm clear of the ground is buried.
    const face: { x: number; y: number; z: number; up: number }[] = [], n = Math.min(24, Math.max(6, Math.ceil(Math.sqrt(area) * 2)));
    for (let a = 0; a <= n; a++) for (let b = 0; b <= n - a; b++) {
      const at = (k: 0 | 1 | 2) => (p[0][k] * a + p[1][k] * b + p[2][k] * (n - a - b)) / n - (k === 1 ? 0 : part.normals[first * 4 + k]! / 127 * .06), q = { x: at(0), y: at(1), z: at(2) };
      face.push({ ...q, up: q.y - (terrain.sampleHeight(q.x, q.z) ?? floor) });
    }
    const lowest = Math.min(...face.map(q => Math.max(.3, q.up))), body = face.filter(q => q.up >= .3 && q.up <= Math.max(CAR_HIGH_M, lowest + .4));
    if (!body.every(q => stops(q.x + anchor.x, q.z + anchor.z, q.y + anchor.y, WALL_ROOM_M))) fault(out.passable, 'wall', x + anchor.x, z + anchor.z);
  }
  // ---- What is solid stands off the pavement of this tile and of those beside it. A post may stand on the gravel beside it.
  const paved = (what: string, x: number, y: number, z: number, up: number) => { for (const { kind, at, sampler } of pavement) if ((kind === 'road' || what !== 'post') && sampler.sample(x - at.x, z - at.z, y - 1 - at.y, y + up - at.y)) { fault(out.onPavement, `${what} on ${kind}`, x, z); return; } };
  for (const item of held) { const list = item < own ? forest : close, i = (item < own ? item : item - own) * TREE_STRIDE; paved('tree', list[i]!, list[i + 1]!, list[i + 2]!, trunkOf(list, i / TREE_STRIDE)?.upM ?? 5); }
  for (const tree of ground.trees ?? []) if (trunkFor(tree)) paved('planted tree', tree.x, tree.y, tree.z, 5);
  for (const b of boxes) {
    const c = Math.cos(b[7]!), s = Math.sin(b[7]!), what = !b[3] ? 'post' : b[3]! > 2.6 || b[4]! > 1 ? 'building or wall' : 'car or bale';
    const ends: (readonly [number, number])[] = b[3] ? [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1], [.5, 1], [-.5, 1], [.5, -1], [-.5, -1]] : [[0, 0], [POST_ROOM_M, 0], [-POST_ROOM_M, 0], [0, POST_ROOM_M], [0, -POST_ROOM_M]];
    const l = b[3] || 1, w = b[3] ? b[4]! : 1, before = out.onPavement.length; for (const [a, d] of ends) { paved(what, b[0]! + a * l * c - d * w * s, b[1]!, b[2]! + a * l * s + d * w * c, b[5]!); if (out.onPavement.length > before) break; }
  }
  return out;
}
