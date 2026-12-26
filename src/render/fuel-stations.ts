/**
 * Modelled fuel stops (tools/fuel/*.json) drawn beside the outside shoulder: a concrete forecourt
 * over the verge, a canopy on columns over two pump islands, electric chargers where the stop sells
 * a charge, a small shop and a blue roadside services sign before the stop. Generic, unbranded, sized
 * like a typical Highway 1 exit station; the layout is modelled, not surveyed.
 *
 * The forecourt follows the road: its inner edge runs along the shoulder's edge and its surface keeps
 * the road's height and grade along the whole stop, with a fill embankment down from its outer edge and
 * ends. Each part stands on the forecourt at its own place along the road (pumps, columns and shop
 * upright, islands and canopy following the grade), and the sign stands at its own place 120 m back.
 */
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';
import { STATION_FORECOURT_DEPTH_M, STATION_FORECOURT_HALF_LENGTH_M, STATION_SIGN_BEFORE_M, stationSection, type FuelStation } from '../world/fuel-stations';
import type { RouteSample, WorldRoute } from '../world/route';
import type { DrawPlace } from './draw-candidates';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';

/** Forecourt depth beyond the outside verge (pumps, canopy and shop). */
export const FORECOURT_DEPTH_M = STATION_FORECOURT_DEPTH_M;
/** Forecourt surface above the road surface, and how far its fill embankment falls and runs out. */
export const FORECOURT_RISE_M = .03, EMBANKMENT_DROP_M = 3, EMBANKMENT_RUN_M = 4.5;
/** How many times longer the fill is on the race road. */
const LONG_EMBANKMENT = 7 / 3;
/** Spacing of the forecourt's cross-sections along the road. */
const FORECOURT_STEP_M = 2;

/** A box that stands in the world (route frame), turned to a heading about the vertical: its
 * local +x is right of that heading and +z along it. Cars collide with these (src/app/game.ts). */
export interface StaticSolid { name: string; center: { x: number; y: number; z: number }; halfExtents: { x: number; y: number; z: number }; headingRad: number }

/** A stop's parts stand against a round place near it, not against the frame's origin: at the far end of the race's
 * frame (4,000 km) a 32-bit coordinate only resolves a quarter of a metre. */
const STOP_ANCHOR_M = 256;
function stopAnchor(scene: Scene, name: string, at: { x: number; y: number; z: number }, parent: TransformNode): TransformNode {
  const snap = (v: number) => Math.round(v / STOP_ANCHOR_M) * STOP_ANCHOR_M, anchor = new TransformNode(name, scene);
  anchor.parent = parent; anchor.position.set(snap(at.x), snap(at.y), snap(at.z));
  return anchor;
}

/** Rise of a stop's ground `lateral` m to the right of the road (`edge`: the shoulder's edge). Up to Banff the land is not cut back for a stop,
 * so where the package's level falls away from the road the stop stays level past the shoulder instead of running down into a hillside. */
function stopRise(route: WorldRoute, at: Pick<RouteSample, 'chainage' | 'heading'>, lateral: number, edge: number): number {
  const rise = route.levelRise(at, lateral);
  return route.sections.length && !route.sectionAt(at.chainage).corridor ? Math.max(rise, route.levelRise(at, edge)) : rise;
}

/** Points of the forecourt surface across the road at one chainage: inner (shoulder edge) and outer edge, route frame. */
export function forecourtSection(route: WorldRoute, undivided: boolean, chainageM: number): { inner: { x: number; y: number; z: number }; outer: { x: number; y: number; z: number }; heading: number } {
  const r = route.sample(chainageM), c = stationSection(undivided)(r.width), cos = Math.cos(r.heading), sin = Math.sin(r.heading), y = r.y + ROAD_SURFACE_RISE_M + FORECOURT_RISE_M;
  const at = (lateral: number) => ({ x: r.x + cos * lateral, y: y + stopRise(route, r, lateral, c.pavedRightM), z: r.z - sin * lateral });
  return { inner: at(c.pavedRightM), outer: at(c.vergeRightM + FORECOURT_DEPTH_M), heading: r.heading };
}

/** One stop as it is drawn, and the solids among its parts (pumps, canopy columns, chargers, the shop and the sign
 * posts) placed exactly where they are drawn. */
export interface BuiltStation { place: DrawPlace; solids: StaticSolid[]; dispose: () => void }

/** Draws the stations. Returns their disposal and the solids among the parts. */
export function buildFuelStations(scene: Scene, route: WorldRoute, stations: readonly FuelStation[], parent: TransformNode): { dispose: () => void; solids: StaticSolid[]; places: DrawPlace[] } {
  const builder = fuelStationBuilder(scene, route, parent), built = stations.map(station => builder.build(station)).filter(b => b !== null);
  return { places: built.map(b => b.place), solids: built.flatMap(b => b.solids), dispose: () => { for (const b of built) b.dispose(); builder.dispose(); } };
}

/** Draws stations one by one, over materials they share. */
export function fuelStationBuilder(scene: Scene, route: WorldRoute, parent: TransformNode): { build: (station: FuelStation) => BuiltStation | null; dispose: () => void } {
  const colour = (name: string, r: number, g: number, b: number, emissive = 0) => {
    const m = new StandardMaterial(`fuel-station-${name}`, scene);
    m.diffuseColor = new Color3(r, g, b); m.specularColor = new Color3(.05, .05, .05);
    if (emissive) m.emissiveColor = new Color3(r * emissive, g * emissive, b * emissive);
    return m;
  };
  const mats = {
    slab: colour('concrete-forecourt', .42, .42, .4), fill: colour('fill-embankment', .36, .37, .28), canopy: colour('canopy', .86, .87, .86), fascia: colour('fascia', .16, .3, .52),
    column: colour('column', .7, .71, .7), island: colour('island-curb', .62, .6, .55), pump: colour('pump', .78, .79, .8),
    pumpFace: colour('pump-face', .14, .32, .56), charger: colour('charger', .2, .5, .3), shopWall: colour('shop-wall', .66, .6, .5),
    glass: colour('shop-glass', .1, .14, .17), roof: colour('shop-roof', .28, .28, .29), sign: colour('services-sign', .05, .27, .58, .15),
    signWhite: colour('services-sign-white', .92, .93, .92, .1), pole: colour('sign-pole', .45, .46, .47),
  };
  const build = (station: FuelStation): BuiltStation | null => {
    const nodes: TransformNode[] = [], meshes: Mesh[] = [], solids: StaticSolid[] = [];
    if (station.chainageM < 0 || station.chainageM > route.length) return null;
    const s = route.sample(station.chainageM), c = stationSection(route.twoWayAt(station.chainageM))(s.width);
    const place = stopAnchor(scene, `fuel-station-${station.id}-place`, s, parent), foot = { x: s.x, y: s.y + ROAD_SURFACE_RISE_M, z: s.z };
    const node = new TransformNode(`fuel-station-${station.id}`, scene);
    node.parent = place; node.position.set(foot.x - place.position.x, foot.y - place.position.y, foot.z - place.position.z); node.rotation.y = s.heading;
    nodes.push(node, place);
    const own: Mesh[] = [];
    /** Height of the road (and forecourt) at a place along the stop relative to its centre. */
    const rise = (dz: number) => route.sample(Math.max(0, Math.min(route.length, station.chainageM + dz))).y - s.y;
    /** Grade between two places along the stop as a turn about the local x axis (Babylon: negative tips +z up). */
    const pitch = (from: number, to: number) => -Math.atan2(rise(to) - rise(from), to - from);
    /** The same across the road: the stop is level with its own package's road. */
    const level = (dx: number) => stopRise(route, s, dx, c.pavedRightM);
    // Local frame: +x to the right of travel, +z along the road, y up from the road surface at the centre.
    const cos = Math.cos(s.heading), sin = Math.sin(s.heading);
    const box = (name: string, mat: StandardMaterial, x: number, y: number, z: number, w: number, h: number, d: number, solid = false, tilt = 0) => {
      const m = MeshBuilder.CreateBox(`fuel-station-${station.id}-${name}`, { width: w, height: h, depth: d }, scene);
      m.material = mat; m.parent = node; m.position.set(x, y, z); m.rotation.x = tilt; m.receiveShadows = true; m.isPickable = false; own.push(m);
      if (solid) solids.push({ name: m.name, center: { x: foot.x + x * cos + z * sin, y: foot.y + y, z: foot.z - x * sin + z * cos }, halfExtents: { x: w / 2, y: h / 2, z: d / 2 }, headingRad: s.heading });
      return m;
    };
    const forecourt = forecourtMeshes(scene, route, station, place, mats.slab, mats.fill);
    meshes.push(...forecourt); own.push(...forecourt);
    const fuel = station.services.includes('fuel'), electric = station.services.includes('electric');
    const px = c.vergeRightM + 8;
    for (const dx of [-3.2, 3.2]) {
      box(`island-${dx}`, mats.island, px + dx, .12 + rise(0) + level(px + dx), 0, 1.3, .2, 16, false, pitch(-8, 8));
      if (fuel) for (const dz of [-4.5, 4.5]) {
        box(`pump-${dx}-${dz}`, mats.pump, px + dx, 1.05 + rise(dz) + level(px + dx), dz, .7, 1.85, 1.1, true);
        box(`pump-face-${dx}-${dz}`, mats.pumpFace, px + dx, 1.55 + rise(dz) + level(px + dx), dz, .74, .55, .9);
      }
    }
    // Canopy over the islands along the grade; each column from the forecourt to its underside.
    const canopyTilt = pitch(-11, 11), canopyAt = (dz: number) => 5.2 + rise(0) + level(px) + Math.tan(-canopyTilt) * dz;
    for (const dx of [-3.2, 3.2]) for (const dz of [-7.4, 7.4]) {
      const base = rise(dz) + level(px + dx), top = canopyAt(dz);
      box(`column-${dx}-${dz}`, mats.column, px + dx, (base + top) / 2, dz, .45, top - base, .45, true);
    }
    box('canopy', mats.canopy, px, 5.45 + rise(0) + level(px), 0, 11, .5, 22, false, canopyTilt);
    box('canopy-fascia', mats.fascia, px, 5.05 + rise(0) + level(px), 0, 11.2, .35, 22.2, false, canopyTilt);
    if (electric) for (const dz of [-14, -11.5]) box(`charger-${dz}`, mats.charger, c.vergeRightM + 3.2, .85 + rise(dz) + level(c.vergeRightM + 3.2), dz, .5, 1.7, .4, true);
    // The shop stands level, its floor at the higher end of its forecourt and its walls down into the lower end.
    const sx = c.vergeRightM + 20, floor = [rise(1.5), rise(16.5)].flatMap(y => [y + level(sx - 4.5), y + level(sx + 4.5)]), shopLow = Math.min(...floor), shopHigh = Math.max(...floor);
    const wallTop = shopHigh + 4, wallBottom = shopLow - .3;
    box('shop', mats.shopWall, sx, (wallTop + wallBottom) / 2, 9, 9, wallTop - wallBottom, 15, true);
    box('shop-glass', mats.glass, sx - 4.55, shopHigh + 1.6, 9, .1, 2.2, 11);
    box('shop-roof', mats.roof, sx, wallTop + .15, 9, 9.6, .3, 15.6);
    // Blue services sign on the verge 120 m before the stop, facing approaching drivers, at its own place on the road.
    const signAt = Math.max(0, station.chainageM - STATION_SIGN_BEFORE_M), g = route.sample(signAt), gc = stationSection(route.undivided)(g.width);
    const sign = new TransformNode(`fuel-station-${station.id}-services-sign`, scene);
    const post = { x: g.x, y: g.y + ROAD_SURFACE_RISE_M + route.levelRise(g, gc.vergeRightM + 1.5), z: g.z };
    sign.parent = place; sign.position.set(post.x - place.position.x, post.y - place.position.y, post.z - place.position.z); sign.rotation.y = g.heading; nodes.push(sign);
    const gcos = Math.cos(g.heading), gsin = Math.sin(g.heading), signX = gc.vergeRightM + 1.5;
    const signBox = (name: string, mat: StandardMaterial, x: number, y: number, z: number, w: number, h: number, d: number, solid = false) => {
      const m = MeshBuilder.CreateBox(`fuel-station-${station.id}-${name}`, { width: w, height: h, depth: d }, scene);
      m.material = mat; m.parent = sign; m.position.set(x, y, z); m.receiveShadows = true; m.isPickable = false; own.push(m);
      if (solid) solids.push({ name: m.name, center: { x: post.x + x * gcos + z * gsin, y: post.y + y, z: post.z - x * gsin + z * gcos }, halfExtents: { x: w / 2, y: h / 2, z: d / 2 }, headingRad: g.heading });
    };
    // Posts reach down past the verge, which falls away from the road edge.
    for (const dx of [-1, 1]) signBox(`sign-post-${dx}`, mats.pole, signX + dx, 1.8, 0, .15, 6, .15, true);
    signBox('sign-panel', mats.sign, signX, 3.9, 0, 3, 1.9, .12);
    signBox('sign-band', mats.signWhite, signX, 4.55, -.07, 2.6, .35, .02);
    if (fuel) signBox('sign-pump', mats.signWhite, signX - (electric ? .5 : 0), 3.6, -.07, .5, .8, .02);
    if (electric) signBox('sign-plug', mats.signWhite, signX + (fuel ? .5 : 0), 3.6, -.07, .35, .6, .02);
    // The stop, its forecourt and the sign before it.
    const place_ = { x: s.x, z: s.z, radiusM: STATION_SIGN_BEFORE_M + STATION_FORECOURT_HALF_LENGTH_M + STATION_FORECOURT_DEPTH_M + 40, meshes: own };
    return { place: place_, solids, dispose: () => { meshes.forEach(m => m.dispose()); nodes.forEach(node => node.dispose(false)); } };
  };
  return { build, dispose: () => { Object.values(mats).forEach(m => m.dispose()); } };
}

/**
 * The forecourt surface as a strip along the road (against the stop's `place`) with a fill embankment falling from its outer
 * edge and both ends, so that on a grade or a bend it keeps to the shoulder instead of floating above or sinking
 * below it.
 */
function forecourtMeshes(scene: Scene, route: WorldRoute, station: FuelStation, place: TransformNode, slab: StandardMaterial, fill: StandardMaterial): Mesh[] {
  const half = STATION_FORECOURT_HALF_LENGTH_M, steps = Math.ceil(2 * half / FORECOURT_STEP_M);
  const rows = Array.from({ length: steps + 1 }, (_, i) => forecourtSection(route, route.undivided, Math.max(0, Math.min(route.length, station.chainageM - half + i * 2 * half / steps))));
  type P = { x: number; y: number; z: number };
  // On the race road the fill runs on at the same slope, down to land that lies further below the road.
  const down = route.sections.length ? LONG_EMBANKMENT : 1, run = EMBANKMENT_RUN_M * down;
  const strip = (name: string, material: StandardMaterial, a: P[], b: P[]) => {
    const positions: number[] = [], indices: number[] = [];
    for (let i = 0; i < a.length; i++) for (const p of [a[i]!, b[i]!]) positions.push(p.x - place.position.x, p.y - place.position.y, p.z - place.position.z);
    for (let i = 0; i + 1 < a.length; i++) { const k = i * 2; indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    // Wound so the faces look up and out; flip where the strip came out the other way round.
    let up = 0;
    for (let i = 1; i < normals.length; i += 3) up += normals[i]!;
    if (up < 0) { for (let i = 0; i < indices.length; i += 3) { const t = indices[i + 1]!; indices[i + 1] = indices[i + 2]!; indices[i + 2] = t; } VertexData.ComputeNormals(positions, indices, normals); }
    const data = new VertexData(); data.positions = positions; data.indices = indices; data.normals = normals;
    const mesh = new Mesh(`fuel-station-${station.id}-${name}`, scene);
    data.applyToMesh(mesh); mesh.material = material; mesh.parent = place; mesh.receiveShadows = true; mesh.isPickable = false;
    return mesh;
  };
  /** A point moved out (to the road's right and along it) and down from an edge point. */
  const away = (p: P, heading: number, right: number, ahead: number): P =>
    ({ x: p.x + Math.cos(heading) * right + Math.sin(heading) * ahead, y: p.y - EMBANKMENT_DROP_M * down, z: p.z - Math.sin(heading) * right + Math.cos(heading) * ahead });
  const first = rows[0]!, last = rows.at(-1)!;
  const across = (row: typeof first, n = 6): P[] => Array.from({ length: n + 1 }, (_, i) => ({ x: row.inner.x + (row.outer.x - row.inner.x) * i / n, y: row.inner.y, z: row.inner.z + (row.outer.z - row.inner.z) * i / n }));
  const startEdge = across(first), endEdge = across(last);
  return [
    strip('forecourt', slab, rows.map(r => r.inner), rows.map(r => r.outer)),
    strip('fill-outer', fill, rows.map(r => r.outer), rows.map(r => away(r.outer, r.heading, run, 0))),
    strip('fill-start', fill, startEdge, startEdge.map(p => away(p, first.heading, 0, -run))),
    strip('fill-end', fill, endEdge, endEdge.map(p => away(p, last.heading, 0, run))),
  ];
}
