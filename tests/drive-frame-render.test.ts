/** What the renderer places itself, 4,000 km from the origin of the race's frame, where 32-bit numbers only resolve a quarter of a metre. */
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it } from 'vitest';
import { RACE_FRAME_ORIGIN } from '../src/race/legs';
import { FAR_LAYER, NEAR_LAYERS } from '../src/render/atmosphere';
import { FarTerrain, type FarGrid } from '../src/render/far-terrain';
import { buildFuelStations, forecourtSection } from '../src/render/fuel-stations';
import { FAR_TERRAIN_TILES } from '../src/render/generated/far-terrain';
import { raceDriveFrame } from '../src/world/drive-frame';
import { STATION_FORECOURT_HALF_LENGTH_M, type FuelStation } from '../src/world/fuel-stations';
import { LocalFrame, geodesicDistance, type Vec3 } from '../src/world/geodesy';
import { joinRoutePackages } from '../src/world/race-world';
import { buildRoadChainageSampler, chainagePositions } from '../src/world/road-chainage';
import { buildRoadGeometry } from '../src/world/road-surface';
import { WorldRoute, type RouteCoordinate } from '../src/world/route';

const frame = raceDriveFrame(), engines: NullEngine[] = [];
afterEach(() => { for (const engine of engines.splice(0)) engine.dispose(); });
/** A synthetic 600 m road (no geographic evidence) from a place on the map, as the race's one section. */
function roadAt(lat: number, lon: number): WorldRoute {
  const own = new LocalFrame({ lat, lon, height: 0 }), points: RouteCoordinate[] = []; let chainage = 0;
  for (let t = 0; t <= 600; t += 8) {
    const at = own.toGlobal({ x: t * .6, y: 20 + t * .03, z: t * .8 });
    if (points.length) chainage += geodesicDistance(points.at(-1)!, at);
    points.push({ ...at, chainage, width: 9, sourceId: 'synthetic-fixture' });
  }
  const route = new WorldRoute({ schemaVersion: 1, id: 'synthetic-far-section', title: 'Synthetic road', fullRouteComplete: false, elevationStatus: 'synthetic', sourceIds: ['synthetic-fixture'], origin: own.origin, points });
  const sections = [{ route, startM: 0, endM: route.length, offsetM: 0 }];
  return new WorldRoute(joinRoutePackages(sections, RACE_FRAME_ORIGIN, 'synthetic-race'), undefined, sections);
}
const ISLAND = { lat: 46.25, lon: -63.7 };
const rounded = (p: Vec3): Vec3 => ({ x: Math.round(p.x / 256) * 256, y: Math.round(p.y / 256) * 256, z: Math.round(p.z / 256) * 256 });
function sceneWith(canvas = false) {
  const engine = new NullEngine(); engines.push(engine);
  if (canvas) { const context = { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }; engine.createCanvas = (width, height) => ({ width, height, getContext: () => context, remove() {} }) as unknown as ReturnType<NullEngine['createCanvas']>; }
  const scene = new Scene(engine); return { scene, root: new TransformNode('root', scene) };
}
/** A mesh's vertices where they are drawn, against the floating origin the root stands at. */
function drawn(mesh: Mesh): Vec3[] {
  const m = mesh.computeWorldMatrix(true).m, p = mesh.getVerticesData('position')!, out: Vec3[] = [];
  for (let i = 0; i < p.length; i += 3) { const [x, y, z] = [p[i]!, p[i + 1]!, p[i + 2]!]; out.push({ x: x * m[0]! + y * m[4]! + z * m[8]! + m[12]!, y: x * m[1]! + y * m[5]! + z * m[9]! + m[13]!, z: x * m[2]! + y * m[6]! + z * m[10]! + m[14]! }); }
  return out;
}

describe('the renderer at the far end of the race', () => {
  it('stands a fuel stop\'s pumps, shop, sign and forecourt where the car collides with them', () => {
    const route = roadAt(ISLAND.lat, ISLAND.lon), at = route.sample(300); expect(Math.hypot(at.x, at.z)).toBeGreaterThan(3_500_000);
    const { scene, root } = sceneWith(), station: FuelStation = { id: 'far', chainageM: 300, exit: '', place: 'Fixture', services: ['fuel', 'electric'], status: 'modelled', evidence: 'synthetic test fixture' };
    const { solids, dispose } = buildFuelStations(scene, route, [station], root), o = rounded(at);
    root.position.set(-o.x, -o.y, -o.z);
    expect(solids.length).toBeGreaterThan(10);
    for (const solid of solids) {
      const mesh = scene.getMeshByName(solid.name)!; mesh.computeWorldMatrix(true);
      const c = mesh.getBoundingInfo().boundingBox.centerWorld;
      expect(Math.hypot(c.x + o.x - solid.center.x, c.y + o.y - solid.center.y, c.z + o.z - solid.center.z), solid.name).toBeLessThan(.001);
    }
    // The forecourt's edge along the shoulder: every row of it where the road has it.
    const strip = drawn(scene.getMeshByName('fuel-station-far-forecourt') as Mesh), rows = strip.length / 2, half = STATION_FORECOURT_HALF_LENGTH_M;
    for (let i = 0; i < rows; i++) {
      const p = strip[i * 2]!, { inner } = forecourtSection(route, route.undivided, 300 - half + i * 2 * half / (rows - 1));
      expect(Math.hypot(p.x + o.x - inner.x, p.y + o.y - inner.y, p.z + o.z - inner.z)).toBeLessThan(.001);
    }
    dispose();
  });

  it('reads the car\'s place along the road to the centimetre, and leaves the western road\'s numbers alone', () => {
    const along = (route: WorldRoute, exact: boolean) => {
      const { samples, positions, indices } = buildRoadGeometry(route), road = Float32Array.from(positions), used = exact ? chainagePositions(positions, road, samples) : road;
      const at = buildRoadChainageSampler({ positions: used, indices }, samples.map(s => s.chainage)); let worst = 0;
      for (let c = 20; c < route.length - 20; c += 7.3) { const s = route.sample(c), got = at({ x: s.x, y: s.y + .1, z: s.z }); worst = Math.max(worst, got === undefined ? Infinity : Math.abs(got - c)); }
      return { worst, used, road };
    };
    const far = roadAt(ISLAND.lat, ISLAND.lon);
    expect(along(far, true).worst).toBeLessThan(.02); expect(along(far, false).worst).toBeGreaterThan(.03);
    const west = along(roadAt(49.4, -121.4), true); expect(west.used).toBe(west.road); expect(west.worst).toBeLessThan(.05);
  });

  it('draws the far land at its own place in the frame', () => {
    const { scene, root } = sceneWith(true), columns = 126, rows = 126, dLon = .006, dLat = .004, heights = new Int16Array(columns * rows).fill(60);
    const grid: FarGrid = { west: -64, south: 46, dLon, dLat, columns, rows, heights }, route = roadAt(ISLAND.lat, ISLAND.lon);
    const far = new FarTerrain(scene, root, route, FAR_LAYER, NEAR_LAYERS), inner = far as unknown as { builtFrame: unknown; offset: number; buildTile(i: unknown, g: FarGrid, s: number, season: string): Generator };
    inner.builtFrame = route.frame; inner.offset = 0; const job = inner.buildTile(FAR_TERRAIN_TILES.tiles[0], grid, 3, 'summer'); while (!job.next().done);
    const mesh = far.meshes[0]!, o = rounded(frame.toLocal({ ...ISLAND, height: 0 })); root.position.set(-o.x, -o.y, -o.z);
    const points = drawn(mesh); let worst = 0;
    // Each vertex is a corner of the grid, 2 m under its height (lower only beside the road).
    for (let i = 0; i < points.length; i += 37) {
      const p = points[i]!, g = frame.toGlobal({ x: p.x + o.x, y: p.y + o.y, z: p.z + o.z }), c = (g.lon - grid.west) / dLon, r = (g.lat - grid.south) / dLat;
      worst = Math.max(worst, Math.abs(c - Math.round(c)) * dLon * 77_000, Math.abs(r - Math.round(r)) * dLat * 111_200); expect(g.height).toBeLessThan(58.02);
    }
    expect(points.length).toBeGreaterThan(1000); expect(worst).toBeLessThan(.03);
    far.dispose();
  });
});
