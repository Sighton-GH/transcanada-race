/**
 * Ground under and around a streamed tile's terrain, so the drawn land has no holes.
 *
 * A packaged tile's terrain is a strip of cross-sections along the road. On the inside of a
 * tight curve the sections are cut short so they cannot fold over each other, and the strip
 * ends a few hundred metres out on either side. Through those gaps a driver saw the sky or the
 * coarse far land, which is held below the road for 700 m around it (far-terrain.ts). The apron
 * is a regular grid laid just under the tile's own ground out to APRON_REACH_M on each side:
 * where the tile has ground it stays below it and is never seen; where it has none it shows,
 * at the height of the tile's ground edge nearby, easing over APRON_BLEND_M to the section's
 * coarse elevation grid (the same 30 m national model the packages were built from, where it
 * is that fine).
 *
 * The grid is aligned to the route frame, so neighbouring tiles' aprons share their vertices'
 * positions. Each cell belongs to the tile whose stretch of road it lies beside, with one
 * shared cell row at each end; neighbouring tiles sit APRON_DROP_M apart so the shared row
 * cannot flicker.
 */
import type { Vec3 } from './geodesy';
import type { RouteSample } from './route';
import { SurfaceSampler, type IndexedSurface } from './surface-sampler';

/** How far out from the road centreline the apron reaches (past the far land's 700 m hold-down). */
export const APRON_REACH_M = 820;
/** Grid cell size. */
export const APRON_CELL_M = 24;
/** Distance from the tile's ground edge over which the apron eases onto the coarse elevation grid. */
export const APRON_BLEND_M = 260;
/** Depth below the tile's own ground, alternating between neighbouring tiles. */
export const APRON_DROP_M: readonly [number, number] = [0.45, 0.9];
/** The apron never rises within this distance of the pavement edge above the road less this. */
const ROAD_MARGIN_M = 5, ROAD_CLEAR_M = 1.2;
const EDGE_SEARCH_M = 420, EDGE_CELL_M = 60, EDGE_NEIGHBOURS = 10;

export interface TerrainApronInput {
  route: { readonly length: number; sample(chainage: number): Pick<RouteSample, 'x' | 'y' | 'z' | 'heading' | 'width' | 'chainage'> };
  /** Tile anchor in the route frame: every mesh below is relative to it. */
  anchor: Vec3;
  interval: readonly [number, number];
  /** The tile's terrain (anchor-relative). */
  terrain: IndexedSurface;
  /** Every surface that already draws ground on this tile: terrain, road, shoulder, structure, water. */
  covers: readonly IndexedSurface[];
  /** Coarse ground height in the route frame, or undefined outside its grid. */
  ground?: (x: number, z: number) => number | undefined;
  /** Index of the tile along the route: picks its drop below the ground. */
  parity: number;
}

export interface TerrainApron { positions: Float32Array; indices: Uint32Array; cells: number }

const smooth = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

/** The apron grid cells this tile draws, anchor-relative; empty when the tile's ground already covers everything. */
export function buildTerrainApron(input: TerrainApronInput): TerrainApron {
  const { route, anchor, interval, terrain } = input, cell = APRON_CELL_M;
  const [start, end] = interval;
  // Every grid cell beside this stretch of road, owned by the nearest road sample (one cell row overlaps each end).
  const owner = new Map<string, { lateral: number; chainage: number; roadY: number; half: number }>();
  // Sections every 4 m (at the same chainages for every tile, so neighbours agree on who owns a cell), and each cell's neighbours too, so the fan of sections on the outside of a bend leaves no cell out.
  const from = Math.max(0, start - APRON_REACH_M), to = Math.min(route.length, end + APRON_REACH_M), step = cell / 2;
  for (let c = Math.ceil(from / 4) * 4; c <= to + 1e-6; c += 4) {
    const p = route.sample(Math.min(c, route.length)), cos = Math.cos(p.heading), sin = Math.sin(p.heading);
    for (let d = -APRON_REACH_M; d <= APRON_REACH_M; d += step) {
      const x = p.x + cos * d, z = p.z - sin * d, ci = Math.floor(x / cell), cj = Math.floor(z / cell);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        const lateral = Math.abs(d) + (di || dj ? cell * Math.SQRT2 : 0), key = `${ci + di},${cj + dj}`, had = owner.get(key);
        if (!had || lateral < had.lateral) owner.set(key, { lateral, chainage: p.chainage, roadY: p.y, half: p.width / 2 });
      }
    }
  }
  const covers = new SurfaceSampler(input.covers, 32), ground = new SurfaceSampler([terrain], 32);
  // The terrain's open edges: the height the apron starts from where the tile's ground stops.
  const edgeCount = new Map<number, number>(), pos = terrain.positions, idx = terrain.indices;
  const edgeKey = (a: number, b: number) => a < b ? a * 4194304 + b : b * 4194304 + a;
  for (let t = 0; t < idx.length; t += 3) for (const [a, b] of [[idx[t]!, idx[t + 1]!], [idx[t + 1]!, idx[t + 2]!], [idx[t + 2]!, idx[t]!]] as const) {
    const k = edgeKey(a, b); edgeCount.set(k, (edgeCount.get(k) ?? 0) + 1);
  }
  const edgeHash = new Map<string, number[]>(), edgeVertex = new Set<number>();
  for (const [k, n] of edgeCount) {
    if (n !== 1) continue;
    for (const v of [Math.floor(k / 4194304), k % 4194304]) {
      if (edgeVertex.has(v)) continue; edgeVertex.add(v);
      const x = pos[v * 3]! + anchor.x, z = pos[v * 3 + 2]! + anchor.z, key = `${Math.floor(x / EDGE_CELL_M)},${Math.floor(z / EDGE_CELL_M)}`;
      let list = edgeHash.get(key); if (!list) edgeHash.set(key, list = []); list.push(x, pos[v * 3 + 1]! + anchor.y, z);
    }
  }
  const reach = Math.ceil(EDGE_SEARCH_M / EDGE_CELL_M);
  /** Height from the nearest edge vertices (inverse squared distance), and the distance to the nearest one. */
  const edgeHeight = (x: number, z: number): { height: number; distance: number } | undefined => {
    const ci = Math.floor(x / EDGE_CELL_M), cj = Math.floor(z / EDGE_CELL_M), found: Array<[number, number]> = [];
    for (let r = 0; r <= reach && found.length < EDGE_NEIGHBOURS; r++) {
      for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const list = edgeHash.get(`${ci + di},${cj + dj}`);
        if (list) for (let k = 0; k < list.length; k += 3) found.push([Math.hypot(list[k]! - x, list[k + 2]! - z), list[k + 1]!]);
      }
      // One more ring once something is found, so the nearest few are really the nearest.
      if (found.length && r < reach) {
        for (let di = -(r + 1); di <= r + 1; di++) for (let dj = -(r + 1); dj <= r + 1; dj++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r + 1) continue;
          const list = edgeHash.get(`${ci + di},${cj + dj}`);
          if (list) for (let k = 0; k < list.length; k += 3) found.push([Math.hypot(list[k]! - x, list[k + 2]! - z), list[k + 1]!]);
        }
        break;
      }
    }
    if (!found.length) return undefined;
    found.sort((a, b) => a[0] - b[0]);
    let sum = 0, weight = 0;
    for (const [d, h] of found.slice(0, EDGE_NEIGHBOURS)) { const w = 1 / (d * d + 25); sum += w * h; weight += w; }
    return { height: sum / weight, distance: found[0]![0] };
  };
  const drop = APRON_DROP_M[((input.parity % 2) + 2) % 2]!;
  const covered = new Map<string, boolean>(), heights = new Map<string, number>();
  const isCovered = (i: number, j: number) => {
    const key = `${i},${j}`; let c = covered.get(key);
    if (c === undefined) { c = covers.sample(i * cell - anchor.x, j * cell - anchor.z) !== undefined; covered.set(key, c); }
    return c;
  };
  const insideCovered = (i: number, j: number) => {
    for (const [u, v] of [[.5, 0], [0, .5], [.5, .5], [1, .5], [.5, 1]] as const) if (covers.sample((i + u) * cell - anchor.x, (j + v) * cell - anchor.z) === undefined) return false;
    return true;
  };
  const heightAt = (i: number, j: number, road: { lateral: number; roadY: number; half: number }) => {
    const key = `${i},${j}`; let h = heights.get(key);
    if (h !== undefined) return h;
    const x = i * cell, z = j * cell, own = ground.sample(x - anchor.x, z - anchor.z);
    if (own) h = own.height + anchor.y;
    else {
      const edge = edgeHeight(x, z), coarse = input.ground?.(x, z);
      if (edge && coarse !== undefined && Number.isFinite(coarse)) h = edge.height + (coarse - edge.height) * smooth(edge.distance / APRON_BLEND_M);
      else h = edge?.height ?? coarse ?? road.roadY - 2;
    }
    if (road.lateral < road.half + ROAD_MARGIN_M) h = Math.min(h, road.roadY - ROAD_CLEAR_M);
    h -= drop;
    heights.set(key, h);
    return h;
  };
  const vertexIds = new Map<string, number>(), positions: number[] = [], indices: number[] = [];
  const vertex = (i: number, j: number, road: { lateral: number; roadY: number; half: number }) => {
    const key = `${i},${j}`; let id = vertexIds.get(key);
    if (id === undefined) { id = positions.length / 3; vertexIds.set(key, id); positions.push(i * cell - anchor.x, heightAt(i, j, road) - anchor.y, j * cell - anchor.z); }
    return id;
  };
  let cells = 0;
  for (const [key, own] of owner) {
    if (own.chainage < start - cell || own.chainage >= end + cell) continue;
    const [i, j] = key.split(',').map(Number) as [number, number];
    // Left out only where the tile's own ground covers the corners, the edge midpoints and the centre.
    if (isCovered(i, j) && isCovered(i + 1, j) && isCovered(i, j + 1) && isCovered(i + 1, j + 1) && insideCovered(i, j)) continue;
    const a = vertex(i, j, own), b = vertex(i + 1, j, own), c = vertex(i, j + 1, own), d = vertex(i + 1, j + 1, own);
    indices.push(a, c, b, b, c, d); cells++;
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices), cells };
}
