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
import { limitRange } from './draw-range';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Scene } from '@babylonjs/core/scene';
import { forecourtShare, STATION_FORECOURT_DEPTH_M, STATION_FORECOURT_HALF_LENGTH_M, STATION_SIGN_BEFORE_M, stationSection, type FuelStation } from '../world/fuel-stations';
import type { WorldRoute } from '../world/route';
import type { DrawPlace } from './draw-candidates';
import { levelAcross } from '../world/race-vertical';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';
import { FORECOURT_RISE_M } from '../world/station-ground';

/** Forecourt depth beyond the outside verge (pumps, canopy and shop). */
export const FORECOURT_DEPTH_M = STATION_FORECOURT_DEPTH_M;
/** Forecourt surface above the road surface, and how far its fill embankment falls and runs out. */
export { FORECOURT_RISE_M };
export const EMBANKMENT_DROP_M = 3, EMBANKMENT_RUN_M = 4.5;
/** Spacing of the forecourt's cross-sections along the road. */
const FORECOURT_STEP_M = 2;

/** A box that stands in the world (route frame), turned to a heading about the vertical: its
 * local +x is right of that heading and +z along it. Cars collide with these (src/app/game.ts). */
export interface StaticSolid { name: string; center: { x: number; y: number; z: number }; halfExtents: { x: number; y: number; z: number }; headingRad: number }

/** Points of the forecourt surface across the road at one chainage, `alongM` from the middle of the stop: inner (shoulder edge) and outer edge, route frame. */
export function forecourtSection(route: WorldRoute, undivided: boolean, chainageM: number, alongM = 0): { inner: { x: number; y: number; z: number }; outer: { x: number; y: number; z: number }; heading: number } {
  const r = route.sample(chainageM), c = stationSection(undivided)(r.width), cos = Math.cos(r.heading), sin = Math.sin(r.heading), y = r.y + ROAD_SURFACE_RISE_M + FORECOURT_RISE_M;
  const across = levelAcross(route, chainageM, r.heading), at = (lateral: number) => ({ x: r.x + cos * lateral, y: y + across * lateral, z: r.z - sin * lateral });
  return { inner: at(c.pavedRightM), outer: at(c.pavedRightM + (c.vergeRightM + FORECOURT_DEPTH_M - c.pavedRightM) * forecourtShare(alongM)), heading: r.heading };
}

/** Draws the stations. Returns their disposal and the solids among the parts (pumps, canopy
 * columns, chargers, the shop and the sign posts) placed exactly where they are drawn. */
export function buildFuelStations(scene: Scene, route: WorldRoute, stations: readonly FuelStation[], parent: TransformNode): { dispose: () => void; solids: StaticSolid[]; places: DrawPlace[] } {
  // The same kind of material as the road and the ground: under the sun that lights those, a plain material came out
  // about three times too bright, and grey concrete was pure white.
  const colour = (name: string, r: number, g: number, b: number, emissive = 0) => {
    const m = new PBRMaterial(`fuel-station-${name}`, scene);
    m.albedoColor = new Color3(r, g, b).toLinearSpace(); m.metallic = 0; m.roughness = .85;
    if (emissive) m.emissiveColor = new Color3(r * emissive, g * emissive, b * emissive).toLinearSpace();
    return m;
  };
  const mats = {
    slab: colour('concrete-forecourt', .42, .42, .4), fill: colour('fill-embankment', .36, .37, .28), canopy: colour('canopy', .86, .87, .86), fascia: colour('fascia', .16, .3, .52),
    column: colour('column', .7, .71, .7), island: colour('island-curb', .62, .6, .55), pump: colour('pump', .78, .79, .8),
    pumpFace: colour('pump-face', .14, .32, .56), charger: colour('charger', .2, .5, .3), shopWall: colour('shop-wall', .66, .6, .5),
    glass: colour('shop-glass', .1, .14, .17), roof: colour('shop-roof', .28, .28, .29), sign: colour('services-sign', .05, .27, .58, .15),
    signWhite: colour('services-sign-white', .92, .93, .92, .1), pole: colour('sign-pole', .45, .46, .47),
  };
  const nodes: TransformNode[] = [], meshes: Mesh[] = [], solids: StaticSolid[] = [], places: DrawPlace[] = [];
  for (const station of stations) {
    if (station.chainageM < 0 || station.chainageM > route.length) continue;
    const s = route.sample(station.chainageM), c = stationSection(route.twoWayAt(station.chainageM))(s.width);
    const node = new TransformNode(`fuel-station-${station.id}`, scene);
    // Upright where it stands: the frame of a long route leans there.
    const lean = levelAcross(route, station.chainageM, s.heading);
    node.parent = parent; node.position.set(s.x, s.y + ROAD_SURFACE_RISE_M, s.z); node.rotation.y = s.heading; node.rotation.z = Math.atan(lean);
    nodes.push(node);
    const own: Mesh[] = [];
    /** Height of the road (and forecourt) at a place along the stop relative to its centre. */
    const rise = (dz: number) => route.sample(Math.max(0, Math.min(route.length, station.chainageM + dz))).y - s.y;
    /** Grade between two places along the stop as a turn about the local x axis (Babylon: negative tips +z up). */
    const pitch = (from: number, to: number) => -Math.atan2(rise(to) - rise(from), to - from);
    // Local frame: +x to the right of travel, +z along the road, y up from the road surface at the centre.
    const cos = Math.cos(s.heading), sin = Math.sin(s.heading);
    const box = (name: string, mat: PBRMaterial, x: number, y: number, z: number, w: number, h: number, d: number, solid = false, tilt = 0) => {
      const m = MeshBuilder.CreateBox(`fuel-station-${station.id}-${name}`, { width: w, height: h, depth: d }, scene);
      m.material = mat; m.parent = node; m.position.set(x, y, z); m.rotation.x = tilt; m.receiveShadows = true; m.isPickable = false; own.push(m);
      if (solid) solids.push({ name: m.name, center: { x: node.position.x + x * cos + z * sin, y: node.position.y + y + x * lean, z: node.position.z - x * sin + z * cos }, halfExtents: { x: w / 2, y: h / 2, z: d / 2 }, headingRad: s.heading });
      return m;
    };
    const forecourt = forecourtMeshes(scene, route, station, parent, mats.slab, mats.fill);
    meshes.push(...forecourt); own.push(...forecourt);
    const fuel = station.services.includes('fuel'), electric = station.services.includes('electric');
    const px = c.vergeRightM + 8;
    for (const dx of [-3.2, 3.2]) {
      box(`island-${dx}`, mats.island, px + dx, .12 + rise(0), 0, 1.3, .2, 16, false, pitch(-8, 8));
      if (fuel) for (const dz of [-4.5, 4.5]) {
        box(`pump-${dx}-${dz}`, mats.pump, px + dx, 1.05 + rise(dz), dz, .7, 1.85, 1.1, true);
        box(`pump-face-${dx}-${dz}`, mats.pumpFace, px + dx, 1.55 + rise(dz), dz, .74, .55, .9);
      }
    }
    // Canopy over the islands along the grade; each column from the forecourt to its underside.
    const canopyTilt = pitch(-11, 11), canopyAt = (dz: number) => 5.2 + rise(0) + Math.tan(-canopyTilt) * dz;
    for (const dx of [-3.2, 3.2]) for (const dz of [-7.4, 7.4]) {
      const base = rise(dz), top = canopyAt(dz);
      box(`column-${dx}-${dz}`, mats.column, px + dx, (base + top) / 2, dz, .45, top - base, .45, true);
    }
    box('canopy', mats.canopy, px, 5.45 + rise(0), 0, 11, .5, 22, false, canopyTilt);
    box('canopy-fascia', mats.fascia, px, 5.05 + rise(0), 0, 11.2, .35, 22.2, false, canopyTilt);
    if (electric) for (const dz of [-14, -11.5]) box(`charger-${dz}`, mats.charger, c.vergeRightM + 3.2, .85 + rise(dz), dz, .5, 1.7, .4, true);
    // The shop stands level, its floor at the higher end of its forecourt and its walls down into the lower end.
    const sx = c.vergeRightM + 20, shopLow = Math.min(rise(1.5), rise(16.5)), shopHigh = Math.max(rise(1.5), rise(16.5));
    const wallTop = shopHigh + 4, wallBottom = shopLow - .3;
    box('shop', mats.shopWall, sx, (wallTop + wallBottom) / 2, 9, 9, wallTop - wallBottom, 15, true);
    box('shop-glass', mats.glass, sx - 4.55, shopHigh + 1.6, 9, .1, 2.2, 11);
    box('shop-roof', mats.roof, sx, wallTop + .15, 9, 9.6, .3, 15.6);
    // Blue services sign on the verge 120 m before the stop, facing approaching drivers, at its own place on the road.
    const signAt = Math.max(0, station.chainageM - STATION_SIGN_BEFORE_M), g = route.sample(signAt), gc = stationSection(route.undivided)(g.width);
    const sign = new TransformNode(`fuel-station-${station.id}-services-sign`, scene);
    sign.parent = parent; sign.position.set(g.x, g.y + ROAD_SURFACE_RISE_M, g.z); sign.rotation.y = g.heading; sign.rotation.z = Math.atan(lean); nodes.push(sign);
    const gcos = Math.cos(g.heading), gsin = Math.sin(g.heading), signX = gc.vergeRightM + 1.5;
    const signBox = (name: string, mat: PBRMaterial, x: number, y: number, z: number, w: number, h: number, d: number, solid = false) => {
      const m = MeshBuilder.CreateBox(`fuel-station-${station.id}-${name}`, { width: w, height: h, depth: d }, scene);
      m.material = mat; m.parent = sign; m.position.set(x, y, z); m.receiveShadows = true; m.isPickable = false; own.push(m);
      if (solid) solids.push({ name: m.name, center: { x: sign.position.x + x * gcos + z * gsin, y: sign.position.y + y + x * lean, z: sign.position.z - x * gsin + z * gcos }, halfExtents: { x: w / 2, y: h / 2, z: d / 2 }, headingRad: g.heading });
    };
    // Posts reach down past the verge, which falls away from the road edge. They are thinner than the panel, so its face covers them.
    for (const dx of [-1, 1]) signBox(`sign-post-${dx}`, mats.pole, signX + dx, 2.1, 0, .15, 5.4, .1, true);
    signBox('sign-panel', mats.sign, signX, 3.9, 0, 3, 1.9, .12);
    signBox('sign-band', mats.signWhite, signX, 4.55, -.07, 2.6, .35, .02);
    if (fuel) signBox('sign-pump', mats.signWhite, signX - (electric ? .5 : 0), 3.6, -.07, .5, .8, .02);
    if (electric) signBox('sign-plug', mats.signWhite, signX + (fuel ? .5 : 0), 3.6, -.07, .35, .6, .02);
    // From far off a stop is its canopy, shop and yard: the pumps and posts are left out where they are under a pixel wide.
    for (const mesh of own) limitRange(mesh, /-(canopy|canopy-fascia|shop|shop-roof|forecourt|fill-\w+)$/.test(mesh.name) ? 3500 : 700);
    // The stop, its forecourt and the sign before it.
    places.push({ x: s.x, z: s.z, radiusM: STATION_SIGN_BEFORE_M + STATION_FORECOURT_HALF_LENGTH_M + STATION_FORECOURT_DEPTH_M + 40, meshes: own });
  }
  return { places, dispose: () => { meshes.forEach(m => m.dispose()); nodes.forEach(node => node.dispose(false)); Object.values(mats).forEach(m => m.dispose()); }, solids };
}

/**
 * The forecourt surface as a strip along the road (route frame) with a fill embankment falling from its outer
 * edge and both ends, so that on a grade or a bend it keeps to the shoulder instead of floating above or sinking
 * below it.
 */
function forecourtMeshes(scene: Scene, route: WorldRoute, station: FuelStation, parent: TransformNode, slab: PBRMaterial, fill: PBRMaterial): Mesh[] {
  const half = STATION_FORECOURT_HALF_LENGTH_M, steps = Math.ceil(2 * half / FORECOURT_STEP_M);
  const rows = Array.from({ length: steps + 1 }, (_, i) => { const along = -half + i * 2 * half / steps; return forecourtSection(route, route.twoWayAt(station.chainageM), Math.max(0, Math.min(route.length, station.chainageM + along)), along); });
  type P = { x: number; y: number; z: number };
  const strip = (name: string, material: PBRMaterial, a: P[], b: P[]) => {
    const positions: number[] = [], indices: number[] = [];
    for (let i = 0; i < a.length; i++) positions.push(a[i]!.x, a[i]!.y, a[i]!.z, b[i]!.x, b[i]!.y, b[i]!.z);
    for (let i = 0; i + 1 < a.length; i++) { const k = i * 2; indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    // Wound so the faces look up and out; flip where the strip came out the other way round.
    let up = 0;
    for (let i = 1; i < normals.length; i += 3) up += normals[i]!;
    if (up < 0) { for (let i = 0; i < indices.length; i += 3) { const t = indices[i + 1]!; indices[i + 1] = indices[i + 2]!; indices[i + 2] = t; } VertexData.ComputeNormals(positions, indices, normals); }
    const data = new VertexData(); data.positions = positions; data.indices = indices; data.normals = normals;
    const mesh = new Mesh(`fuel-station-${station.id}-${name}`, scene);
    data.applyToMesh(mesh); mesh.material = material; mesh.parent = parent; mesh.receiveShadows = true; mesh.isPickable = false;
    return mesh;
  };
  /** A point moved out (to the road's right and along it) and down from an edge point. */
  const away = (p: P, heading: number, right: number, ahead: number): P =>
    ({ x: p.x + Math.cos(heading) * right + Math.sin(heading) * ahead, y: p.y - EMBANKMENT_DROP_M, z: p.z - Math.sin(heading) * right + Math.cos(heading) * ahead });
  const first = rows[0]!, last = rows.at(-1)!;
  const across = (row: typeof first, n = 6): P[] => Array.from({ length: n + 1 }, (_, i) => ({ x: row.inner.x + (row.outer.x - row.inner.x) * i / n, y: row.inner.y + (row.outer.y - row.inner.y) * i / n, z: row.inner.z + (row.outer.z - row.inner.z) * i / n }));
  const startEdge = across(first), endEdge = across(last);
  return [
    strip('forecourt', slab, rows.map(r => r.inner), rows.map(r => r.outer)),
    strip('fill-outer', fill, rows.map(r => r.outer), rows.map(r => away(r.outer, r.heading, EMBANKMENT_RUN_M, 0))),
    strip('fill-start', fill, startEdge, startEdge.map(p => away(p, first.heading, 0, -EMBANKMENT_RUN_M))),
    strip('fill-end', fill, endEdge, endEdge.map(p => away(p, last.heading, 0, EMBANKMENT_RUN_M))),
  ];
}
