/**
 * Finds what hangs in the air. Everything a tile draws beside its ground is taken apart into pieces that touch each other,
 * and each group must meet the ground, a road, a deck or water somewhere; a wide piece must do so all along its foot.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { FACE } from '../../src/world/land-things';
import type { DrawnTile } from './ground-tiles';

/** What things may stand on. The rest of a tile stands on it. */
const GROUND = new Set(['terrain', 'shoulder', 'road', 'structure', 'marking']), WET = /^water/;
/** Gaps smaller than these are not seen from a car, metres: under a whole thing, and under the side of a wide one. */
export const GAP = { wholeM: .15, sideM: .3 } as const;
export interface Floating { rule: 'floats' | 'hangs'; kind: string; x: number; y: number; z: number; gapM: number; sizeM: [number, number, number]; tile: string }
interface Piece { kind: string; min: number[]; max: number[]; foot: number[][]; group: number }

export async function floating(tiles: readonly DrawnTile[], wanted: readonly DrawnTile[] = tiles): Promise<Floating[]> {
  await RAPIER.init();
  const dry = new Set<number>(), out: Floating[] = [], world = new RAPIER.World({ x: 0, y: 0, z: 0 }), o = tiles[tiles.length >> 1]!.anchor;
  for (const tile of tiles) for (const s of tile.surfaces) if ((GROUND.has(s.kind) || WET.test(s.kind)) && s.indices.length) { const c = world.createCollider(RAPIER.ColliderDesc.trimesh(Float32Array.from(s.positions), s.indices).setTranslation(tile.anchor.x - o.x, tile.anchor.y - o.y, tile.anchor.z - o.z)); if (s.kind === 'terrain') dry.add(c.handle); }
  for (const tile of tiles) { const w = tile.ground?.inland as { positions?: ArrayLike<number>; indices?: ArrayLike<number> } | undefined; if (w?.positions && w.indices?.length) world.createCollider(RAPIER.ColliderDesc.trimesh(Float32Array.from(w.positions), Uint32Array.from(w.indices)).setTranslation(tile.anchor.x - o.x, tile.anchor.y - o.y, tile.anchor.z - o.z)); }
  world.step();
  const cast = (x: number, y: number, z: number, up: number, most: number) => world.castRay(new RAPIER.Ray({ x, y, z }, { x: 0, y: up, z: 0 }), most, false)?.timeOfImpact;
  /** Air under a point: 0 on or in the ground. */
  const air = (x: number, y: number, z: number) => { const down = cast(x, y + .5, z, -1, 200); if (down === undefined) return cast(x, y, z, 1, 400) === undefined ? Infinity : 0; return down < .65 || cast(x, y, z, 1, 6) !== undefined ? 0 : down - .5; };
  /** The same for a place that something may stand on with its other side: a rail on the edge of a deck. */
  const reach = (x: number, y: number, z: number) => { let least = air(x, y, z); for (let k = 0; k < 8 && least >= GAP.wholeM; k++) least = Math.min(least, air(x + .7 * Math.sin(k * Math.PI / 4), y, z + .7 * Math.cos(k * Math.PI / 4))); return least; };
  /** Is there a tile's ground here at all? Beyond the last tile there is nothing to stand on yet. */
  const land = (x: number, z: number) => world.castRay(new RAPIER.Ray({ x, y: 3000, z }, { x: 0, y: -1, z: 0 }), 6000, false, undefined, undefined, undefined, undefined, c => dry.has(c.handle)) !== null;
  for (const tile of wanted) {
    const at = [tile.anchor.x - o.x, tile.anchor.y - o.y, tile.anchor.z - o.z] as const, pieces: Piece[] = [], wires: Piece[] = [];
    for (const s of tile.surfaces) if (!GROUND.has(s.kind) && !WET.test(s.kind)) split(s.kind, s.positions, s.indices, pieces);
    // Poles, their arms and their wires are thin lines. They hold lamps, and never need ground themselves: a wire joins none.
    for (const p of tile.ground?.things?.parts ?? []) {
      const q = p.positions, all = Uint32Array.from(p.indices), line = (i: number) => p.colours[all[i - i % 3]! * 4 + 3] === FACE.line;
      const wire = (i: number) => { const a = all[i - i % 3]! * 3; return Math.hypot(q[a]! - q[a + 6]!, q[a + 2]! - q[a + 8]!) > 5; };
      const overhang = (i:number) => p.overhangs?.some(r=>{const v=all[i-i%3]!*3;return v>=r.start&&v<r.end;})??false;
      split('things', q, all.filter((_, i) => !line(i)&&!overhang(i)), pieces);
      if(p.overhangs?.length)split('overhang', q, all.filter((_,i)=>!line(i)&&overhang(i)),pieces);
      split('line', q, all.filter((_, i) => line(i) && !wire(i)), pieces); if (p.wires?.length || all.some((_, i) => line(i) && wire(i))) split('line', q, all.filter((_, i) => line(i) && wire(i)), wires);
    }
    group(pieces); const groups = new Map<number, Piece[]>(); for (const p of pieces) { const g = groups.get(p.group); if (g) g.push(p); else groups.set(p.group, [p]); }
    for (const g of groups.values()) {
      if (g.every(p => p.kind === 'line')) continue;
      let gap = Infinity, low = g[0]!; for (const p of g) if (p.min[1]! < low.min[1]!) low = p;
      for (const p of [...g].sort((a, b) => a.min[1]! - b.min[1]!)) { for (const f of p.foot) { gap = Math.min(gap, reach(f[0]! + at[0], f[1]! + at[1], f[2]! + at[2])); if (gap < GAP.wholeM) break; } if (gap < GAP.wholeM) break; }
      const report = (rule: Floating['rule'], p: Piece, gapM: number) => { if (Number.isFinite(gapM) && [[p.min[0]!, p.min[2]!], [p.max[0]!, p.max[2]!], [p.min[0]!, p.max[2]!], [p.max[0]!, p.min[2]!]].every(([x, z]) => land(x! + at[0], z! + at[2]))) out.push({ rule, kind: p.kind, x: (p.min[0]! + p.max[0]!) / 2 + tile.anchor.x, y: p.min[1]! + tile.anchor.y, z: (p.min[2]! + p.max[2]!) / 2 + tile.anchor.z, gapM: +gapM.toFixed(2), sizeM: [0, 1, 2].map(k => +(p.max[k]! - p.min[k]!).toFixed(1)) as [number, number, number], tile: tile.id }); };
      // A cabin of a cable car hangs on its rope.
      if (gap >= GAP.wholeM && g.some(p => wires.some(w => [0, 2].every(k => p.min[k]! < w.max[k]! + 1 && p.max[k]! > w.min[k]! - 1) && w.max[1]! > p.min[1]! && w.min[1]! < p.max[1]! + 5))) continue;
      if (gap >= GAP.wholeM) { report('floats', low, gap); continue; }
      // The foot of a wide piece, except where another piece of the group is under it.
      for (const p of g) {
        // Trusses, rails on a deck's edge and roofs on posts reach out over air by their nature.
        if (/^(sign|line|barrier|rail|roof|overhang)/.test(p.kind) || Math.max(p.max[0]! - p.min[0]!, p.max[2]! - p.min[2]!) < 2.5 || p.max[1]! - p.min[1]! < 1.2) continue;
        let most = 0; for (const f of p.foot) { if (g.some(q => q !== p && q.min[1]! < p.min[1]! - .05 && f[0]! > q.min[0]! - 2 && f[0]! < q.max[0]! + 2 && f[2]! > q.min[2]! - 2 && f[2]! < q.max[2]! + 1.2)) continue; most = Math.max(most, reach(f[0]! + at[0], f[1]! + at[1], f[2]! + at[2])); }
        if (most > GAP.sideM) report('hangs', p, most);
      }
    }
  }
  world.free(); return out;
}
function split(kind: string, positions: ArrayLike<number>, indices: Uint32Array, out: Piece[]): void {
  const n = positions.length / 3, parent = new Int32Array(n).map((_, i) => i), first = new Map<string, number>(), find = (i: number) => { while (parent[i] !== i) { parent[i] = parent[parent[i]!]!; i = parent[i]!; } return i; };
  const used = new Uint8Array(n); for (const i of indices) used[i] = 1;
  for (let i = 0; i < n; i++) if (used[i]) { const key = `${Math.round(positions[i * 3]! * 50)},${Math.round(positions[i * 3 + 1]! * 50)},${Math.round(positions[i * 3 + 2]! * 50)}`, was = first.get(key); if (was === undefined) first.set(key, i); else parent[find(i)] = find(was); }
  for (let i = 0; i < indices.length; i += 3) { const a = find(indices[i]!); parent[find(indices[i + 1]!)] = a; parent[find(indices[i + 2]!)] = a; }
  const pieces = new Map<number, Piece>(), of = (i: number) => { const r = find(i); let p = pieces.get(r); if (!p) pieces.set(r, p = { kind, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], foot: [], group: 0 }); return p; };
  for (let i = 0; i < n; i++) if (used[i]) { const p = of(i); for (let k = 0; k < 3; k++) { const v = positions[i * 3 + k]!; if (v < p.min[k]!) p.min[k] = v; if (v > p.max[k]!) p.max[k] = v; } }
  for (let i = 0; i < n; i++) if (used[i]) { const p = of(i), y = positions[i * 3 + 1]!; if (y < p.min[1]! + .12) p.foot.push([positions[i * 3]!, y, positions[i * 3 + 2]!]); }
  out.push(...pieces.values());
}
/** Pieces whose boxes touch belong together: a roof on its walls, a letter on its board. */
function group(pieces: Piece[]): void {
  const CELL = 6, cells = new Map<string, number[]>(), parent = pieces.map((_, i) => i), find = (i: number) => { while (parent[i] !== i) { parent[i] = parent[parent[i]!]!; i = parent[i]!; } return i; }, NEAR = .3;
  pieces.forEach((p, i) => {
    for (let a = Math.floor((p.min[0]! - NEAR) / CELL); a <= Math.floor((p.max[0]! + NEAR) / CELL); a++) for (let b = Math.floor((p.min[2]! - NEAR) / CELL); b <= Math.floor((p.max[2]! + NEAR) / CELL); b++) {
      const key = `${a},${b}`, list = cells.get(key); if (!list) { cells.set(key, [i]); continue; }
      for (const j of list) { const q = pieces[j]!; if ([0, 1, 2].every(k => p.min[k]! <= q.max[k]! + NEAR && p.max[k]! >= q.min[k]! - NEAR)) parent[find(i)] = find(j); }
      list.push(i);
    } });
  pieces.forEach((p, i) => { p.group = find(i); });
}
