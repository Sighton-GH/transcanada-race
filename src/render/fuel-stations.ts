/**
 * Modelled fuel stops (tools/fuel/*.json) drawn beside the outside shoulder: a concrete forecourt
 * over the verge, a canopy on columns over two pump islands, electric chargers, a small shop and
 * a blue roadside services sign before the stop. Generic, unbranded, sized like a typical
 * Highway 1 exit station; the layout is modelled, not surveyed.
 */
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';
import { STATION_APRON_DEPTH_M, STATION_HALF_LENGTH_M, stationSection, type FuelStation } from '../world/fuel-stations';
import type { WorldRoute } from '../world/route';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';

/** Forecourt depth beyond the outside verge (pumps, canopy and shop). */
export const FORECOURT_DEPTH_M = STATION_APRON_DEPTH_M + 12;

/** A box that stands in the world (route frame), turned to a heading about the vertical: its
 * local +x is right of that heading and +z along it. Cars collide with these (src/app/game.ts). */
export interface StaticSolid { name: string; center: { x: number; y: number; z: number }; halfExtents: { x: number; y: number; z: number }; headingRad: number }

/** Draws the stations. Returns their disposal and the solids among the parts (pumps, canopy
 * columns, chargers, the shop and the sign posts) placed exactly where they are drawn. */
export function buildFuelStations(scene: Scene, route: WorldRoute, stations: readonly FuelStation[], parent: TransformNode): { dispose: () => void; solids: StaticSolid[] } {
  const colour = (name: string, r: number, g: number, b: number, emissive = 0) => {
    const m = new StandardMaterial(`fuel-station-${name}`, scene);
    m.diffuseColor = new Color3(r, g, b); m.specularColor = new Color3(.05, .05, .05);
    if (emissive) m.emissiveColor = new Color3(r * emissive, g * emissive, b * emissive);
    return m;
  };
  const mats = {
    slab: colour('concrete-forecourt', .42, .42, .4), canopy: colour('canopy', .86, .87, .86), fascia: colour('fascia', .16, .3, .52),
    column: colour('column', .7, .71, .7), island: colour('island-curb', .62, .6, .55), pump: colour('pump', .78, .79, .8),
    pumpFace: colour('pump-face', .14, .32, .56), charger: colour('charger', .2, .5, .3), shopWall: colour('shop-wall', .66, .6, .5),
    glass: colour('shop-glass', .1, .14, .17), roof: colour('shop-roof', .28, .28, .29), sign: colour('services-sign', .05, .27, .58, .15),
    signWhite: colour('services-sign-white', .92, .93, .92, .1), pole: colour('sign-pole', .45, .46, .47),
  };
  const nodes: TransformNode[] = [], solids: StaticSolid[] = [];
  for (const station of stations) {
    if (station.chainageM < 0 || station.chainageM > route.length) continue;
    const s = route.sample(station.chainageM), c = stationSection(route.undivided)(s.width);
    const node = new TransformNode(`fuel-station-${station.id}`, scene);
    node.parent = parent; node.position.set(s.x, s.y + ROAD_SURFACE_RISE_M, s.z); node.rotation.y = s.heading;
    nodes.push(node);
    // Local frame: +x to the right of travel, +z along the road, y up from the road surface.
    const cos = Math.cos(s.heading), sin = Math.sin(s.heading);
    const box = (name: string, mat: StandardMaterial, x: number, y: number, z: number, w: number, h: number, d: number, solid = false) => {
      const m = MeshBuilder.CreateBox(`fuel-station-${station.id}-${name}`, { width: w, height: h, depth: d }, scene);
      m.material = mat; m.parent = node; m.position.set(x, y, z); m.receiveShadows = true; m.isPickable = false;
      if (solid) solids.push({ name: m.name, center: { x: node.position.x + x * cos + z * sin, y: node.position.y + y, z: node.position.z - x * sin + z * cos }, halfExtents: { x: w / 2, y: h / 2, z: d / 2 }, headingRad: s.heading });
      return m;
    };
    const inner = c.pavedRightM, outer = c.vergeRightM + FORECOURT_DEPTH_M, half = STATION_HALF_LENGTH_M + 12;
    // Forecourt pad from the shoulder edge, with a deep skirt so it reads as a fill pad on a slope.
    box('forecourt', mats.slab, (inner + outer) / 2, .03 - 1.5, 0, outer - inner, 3, half * 2);
    const px = c.vergeRightM + 8;
    for (const dx of [-3.2, 3.2]) {
      box(`island-${dx}`, mats.island, px + dx, .12, 0, 1.3, .2, 16);
      for (const dz of [-4.5, 4.5]) {
        box(`pump-${dx}-${dz}`, mats.pump, px + dx, 1.05, dz, .7, 1.85, 1.1, true);
        box(`pump-face-${dx}-${dz}`, mats.pumpFace, px + dx, 1.55, dz, .74, .55, .9);
      }
      for (const dz of [-7.4, 7.4]) box(`column-${dx}-${dz}`, mats.column, px + dx, 2.6, dz, .45, 5.2, .45, true);
    }
    box('canopy', mats.canopy, px, 5.45, 0, 11, .5, 22);
    box('canopy-fascia', mats.fascia, px, 5.05, 0, 11.2, .35, 22.2);
    for (const dz of [-14, -11.5]) box(`charger-${dz}`, mats.charger, c.vergeRightM + 3.2, .85, dz, .5, 1.7, .4, true);
    const sx = c.vergeRightM + 20;
    box('shop', mats.shopWall, sx, 2, 9, 9, 4, 15, true);
    box('shop-glass', mats.glass, sx - 4.55, 1.6, 9, .1, 2.2, 11);
    box('shop-roof', mats.roof, sx, 4.15, 9, 9.6, .3, 15.6);
    // Blue services sign on the shoulder 120 m before the stop, facing approaching drivers.
    const signX = c.vergeRightM + 1.5, signZ = -120;
    for (const dx of [-1, 1]) box(`sign-post-${dx}`, mats.pole, signX + dx, 2.4, signZ, .15, 4.8, .15, true);
    box('sign-panel', mats.sign, signX, 3.9, signZ, 3, 1.9, .12);
    box('sign-band', mats.signWhite, signX, 4.55, signZ - .07, 2.6, .35, .02);
    box('sign-pump', mats.signWhite, signX - .5, 3.6, signZ - .07, .5, .8, .02);
    box('sign-plug', mats.signWhite, signX + .5, 3.6, signZ - .07, .35, .6, .02);
  }
  return { dispose: () => { nodes.forEach(node => node.dispose(false)); Object.values(mats).forEach(m => m.dispose()); }, solids };
}
