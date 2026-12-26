/**
 * The Confederation Bridge below its deck: a haunched concrete box girder, tapering pier shafts and the cones that break
 * the ice at the waterline (layout and sizes in long-bridges.ts). Drawn row by row by the tiles it crosses, from the
 * route alone except the pier feet, which stand on the tile's own ground or sea bed.
 */
import { frameAt, type MeshBuilder, type Vec } from './interchanges';
import { bridgeSpans, girderDepthM, type BridgeSpan } from './long-bridges';
import { ROAD_SURFACE_RISE_M } from './road-surface';
import type { WorldRoute } from './route';

/** Rows of the girder, and the half widths of the box under the deck and at its bottom flange. */
const ROW_M = 12.5, WEB_TOP_M = 3.1, WEB_BOTTOM_M = 2.5;
/** A cone this wide at the sea bed's waterline, up to the shaft. */
const CONE_FOOT_M = 10, CONE_HEIGHT_M = 9;
const SIDES = 12;

/** Top of the girder: the underside of the deck slab. */
const slabUnder = (bridge: BridgeSpan, y: number) => y + ROAD_SURFACE_RISE_M - bridge.look!.slabM - .1;

export function buildBoxGirders(route: WorldRoute, start: number, end: number, structure: MeshBuilder, groundAt: (x: number, z: number) => number | undefined): number {
  let piers = 0;
  for (const bridge of bridgeSpans(route)) {
    if (!bridge.look || bridge.toM < start || bridge.fromM > end) continue;
    girder(route, bridge, Math.max(start, bridge.fromM), Math.min(end, bridge.toM), structure);
    for (const s of bridge.piers) if (s >= start && s < end) { pier(route, bridge, s, structure, groundAt); piers++; }
  }
  return piers;
}

function girder(route: WorldRoute, bridge: BridgeSpan, from: number, to: number, structure: MeshBuilder): void {
  // Stations fixed to the bridge, so neighbouring tiles share them.
  const stations = [from, to, ...bridge.piers.filter(s => s > from && s < to)];
  for (let k = Math.ceil((from - bridge.fromM) / ROW_M); bridge.fromM + k * ROW_M < to; k++) stations.push(bridge.fromM + k * ROW_M);
  const rows = [...new Set(stations.map(s => Math.round(s * 100) / 100))].filter(s => s >= from - .01 && s <= to + .01).sort((a, b) => a - b).map(s => {
    const f = frameAt(route, s), top = slabUnder(bridge, f.y), low = f.y + ROAD_SURFACE_RISE_M - girderDepthM(bridge, s);
    const at = (d: number, y: number): Vec => [f.x + f.nx * d, y, f.z + f.nz * d];
    return { corners: [at(-WEB_TOP_M, top), at(-WEB_BOTTOM_M, low), at(WEB_BOTTOM_M, low), at(WEB_TOP_M, top)] as const, middle: at(0, (top + low) / 2) };
  });
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1]!, b = rows[i]!, inside: Vec = [(a.middle[0] + b.middle[0]) / 2, (a.middle[1] + b.middle[1]) / 2, (a.middle[2] + b.middle[2]) / 2];
    for (let k = 1; k < 4; k++) structure.face([a.corners[k - 1]!, a.corners[k]!, b.corners[k]!, b.corners[k - 1]!], inside);
  }
}

function pier(route: WorldRoute, bridge: BridgeSpan, s: number, structure: MeshBuilder, groundAt: (x: number, z: number) => number | undefined): void {
  const f = frameAt(route, s), main = s > bridge.look!.mainFromM + 1 && s < bridge.look!.mainToM - 1, underside = f.y + ROAD_SURFACE_RISE_M - girderDepthM(bridge, s), ground = groundAt(f.x, f.z) ?? underside - 40;
  if (underside - ground < 1) return;
  const ring = (y: number, along: number, across: number): Vec[] => Array.from({ length: SIDES }, (_, k) => {
    const angle = (k + .5) / SIDES * 2 * Math.PI, u = Math.cos(angle) * along, w = Math.sin(angle) * across;
    return [f.x + f.tx * u + f.nx * w, y, f.z + f.tz * u + f.nz * w];
  });
  // Shaft: round at the water, a rectangle's proportions under the girder. A main pier in the sea has its ice cone.
  const cone = main && underside - ground > CONE_HEIGHT_M + 8, levels: Array<readonly [number, number, number]> = cone
    ? [[ground - 2, CONE_FOOT_M, CONE_FOOT_M], [ground + 1, CONE_FOOT_M, CONE_FOOT_M], [ground + CONE_HEIGHT_M, 4.4, 4.4], [underside - 4, 2.6, 3.4], [underside + .3, 2.6, 3.4]]
    : [[ground - 2, 2.4, 3.2], [underside + .3, 1.7, 2.9]];
  const rings = levels.map(([y, along, across]) => ring(y, along, across));
  for (let k = 1; k < rings.length; k++) {
    const middle: Vec = [f.x, (levels[k - 1]![0] + levels[k]![0]) / 2, f.z];
    for (let n = 0; n < SIDES; n++) { const m = (n + 1) % SIDES; structure.face([rings[k - 1]![n]!, rings[k - 1]![m]!, rings[k]![m]!, rings[k]![n]!], middle); }
  }
}
