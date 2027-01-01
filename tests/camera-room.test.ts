/**
 * The outside cameras stay out of what is solid, so nothing beside the road can vanish because the camera went into it, and
 * nothing that is drawn from one side only is ever looked at from behind.
 *
 * Every run walks cars and cameras round the buildings of a few places. The whole route is for the weekly check:
 *   TCR_CAMERA_ROUTE=0:959000 npx vitest run tests/camera-room.test.ts
 */
import { afterEach, describe, expect, it } from 'vitest';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { GameRenderer } from '../src/render/renderer';
import { WorldCameraSolids } from '../src/app/camera-solids';
import { PhysicsWorld } from '../src/app/physics-world';
import { CAMERA_ROOM, CameraRoom, cameraFootprintRadius, raised, type CameraSolids, type Point } from '../src/render/camera-room';
import { THINNED } from '../src/render/look/forest';
import { createVehicleState } from '../src/vehicles';
import { solidLand } from '../src/world/solid-land';
import { ALL_ROUND, CameraWalk } from './support/camera-walk';
import { raceWorld } from './support/ground-tiles';

const UP = { x: 0, y: 1, z: 0 }, CENTRE = { x: 0, y: 1.4, z: 0 }, EYE = { x: 0, y: 3.6, z: -8.2 }, far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** A wall behind the car that is `high` over the ground: the camera has room above it only. */
const wall = (z: number, high: number): CameraSolids => ({
  reach(from, way, farM) { if (way.z > -1e-6) return farM; const t = (z - from.z) / way.z; return t > 0 && t < farM && from.y + way.y * t < high ? t : farM; }, buried: () => 0,
});
const open: CameraSolids = { reach: (_from, _way, farM) => farM, buried: () => 0 };

describe('where an outside camera finds room', () => {
  it('keeps the wide-angle near-plane corners clear of nearby solid walls', () => {
    const near = .4, fov = 95 * Math.PI / 180, aspect = 16 / 9, halfHeight = near * Math.tan(fov / 2);
    const corner = Math.hypot(near, halfHeight, halfHeight * aspect), radius = cameraFootprintRadius(near, fov, aspect);
    expect(corner).toBeGreaterThan(CAMERA_ROOM.radiusM);
    expect(radius).toBeGreaterThanOrEqual(corner);
    const sideWall: CameraSolids = {
      reach: (_from, _way, farM, r) => r > .7 ? Math.min(6, farM) : farM,
      buried: () => 0
    };
    expect(new CameraRoom().place(sideWall, CENTRE, EYE, UP, 1 / 60)).toBe(EYE);
    expect(far(new CameraRoom().place(sideWall, CENTRE, EYE, UP, 1 / 60, radius), CENTRE)).toBeCloseTo(6);
    expect(cameraFootprintRadius(near, fov, 21 / 9)).toBeGreaterThan(radius);
  });
  it('the renderer forwards the current aspect and field of view to camera collision', () => {
    const sideWall: CameraSolids = {
      reach: (_from, _way, farM, r) => r > .7 ? Math.min(6, farM) : farM, buried: () => 0
    };
    const keepOutside = (GameRenderer.prototype as unknown as { keepOutside(pos: Vector3, target: Vector3, wreck: boolean, dt: number): void }).keepOutside;
    const testCamera = (degrees: number, aspect: number) => {
      const pos = new Vector3(0, .5, 0), target = new Vector3(0, 1, 12);
      const camera = { position: new Vector3(EYE.x, EYE.y, EYE.z), fov: degrees * Math.PI / 180, minZ: .4, setTarget: () => undefined };
      const frame = { camera, engine: { getAspectRatio: () => aspect }, cameraSolids: sideWall, room: new CameraRoom(), origin: Vector3.Zero(), up: Vector3.Up(), chaseOffset: Vector3.Zero() };
      keepOutside.call(frame, pos, target, false, 1 / 60);
      return camera.position.z;
    };
    expect(testCamera(45, 16 / 9)).toBe(EYE.z);
    expect(testCamera(95, 16 / 9)).toBeGreaterThan(EYE.z + 1);
  });
  it('leaves the camera alone where nothing is in the way', () => { expect(new CameraRoom().place(open, CENTRE, EYE, UP, 1 / 60)).toBe(EYE); });
  it('is never behind the wall, from the first frame on, and goes up where there is no room', () => {
    const room = new CameraRoom(), house = wall(-2.5, 6); let at = EYE;
    for (let n = 0; n < 240; n++) { at = room.place(house, CENTRE, EYE, UP, 1 / 60); expect(at.z >= -2.5001 || at.y >= 6).toBe(true); }
    expect(room.raise).toBeGreaterThan(.5); expect(at.y).toBeGreaterThan(EYE.y); expect(far(at, CENTRE)).toBeGreaterThan(3);
  });
  it('stays where it is on the line, only nearer, while there is enough room', () => {
    const room = new CameraRoom(), at = room.place(wall(-6.5, 99), CENTRE, EYE, UP, 1 / 60);
    expect(room.raise).toBe(0); expect(at.z).toBeCloseTo(-6.5); expect(at.x).toBe(0);
  });
  it('comes back out slowly and without a jump, and ends exactly where it wants to be', () => {
    const room = new CameraRoom(); let at = EYE; for (let n = 0; n < 120; n++) at = room.place(wall(-2.5, 6), CENTRE, EYE, UP, 1 / 60);
    let most = 0; for (let n = 0; n < 60 * 6; n++) { const next = room.place(open, CENTRE, EYE, UP, 1 / 60); most = Math.max(most, far(next, at)); at = next; }
    expect(most).toBeLessThan(.35); expect(at).toBe(EYE);
  });
  it('comes to the same place at 30 and 144 frames a second', () => {
    const [a, b] = [30, 144].map(rate => { const room = new CameraRoom(); for (let n = 0; n < rate; n++) room.place(wall(-2.5, 6), CENTRE, EYE, UP, 1 / rate); return room.raise; }) as [number, number]; expect(a).toBeCloseTo(b, 3);
  });
  it('turns up without coming nearer or going over the top', () => {
    const way = { x: .6, y: .2, z: -.4 }, size = Math.hypot(way.x, way.y, way.z);
    for (const angle of [0, .3, 1, 3]) { const up = raised(way, UP, angle); expect(Math.hypot(up.x, up.y, up.z)).toBeCloseTo(size); expect(up.x / up.z).toBeCloseTo(way.x / way.z); expect(up.y).toBeGreaterThanOrEqual(way.y - 1e-9); }
  });
});

const flat = { positions: new Float32Array([-500, 0, -500, 500, 0, -500, -500, 0, 500, 500, 0, 500]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
const owned: { dispose(): void }[] = []; afterEach(() => { for (const w of owned) w.dispose(); owned.length = 0; });
describe('what stops it', () => {
  async function field(things: number[]) {
    const world = await PhysicsWorld.create(null, flat, createVehicleState('atlas-v16', { x: 0, y: .7, z: 0 })); owned.push(world);
    world.land.addTile('t', undefined, solidLand(undefined, undefined, Float32Array.from(things))); return new WorldCameraSolids(world);
  }
  const HOUSE = [0, 0, -12, 6, 5, 3, 2, 0];
  it.each([['a house', HOUSE, true], ['a silo', [0, 0, -9, 0, 3, 12, 1, 0], true], ['a lamp post', [0, 0, -6, 0, .13, 9, 1, 0], false], ['a fence', [0, 0, -6, 8, .06, 1.8, 0, 0], false], ['a parked car', [0, 0, -6, 2.3, .9, 1.4, 0, 0], false]])('%s: %s', async (_name, things, stops) => {
    const solids = await field(things as number[]), way = { x: 0, y: .1, z: -.995 }; expect(solids.reach(CENTRE, way, 9, .4) < 9).toBe(stops);
  });
  it('a real solid-house fixture catches wide projection corners missed by the old fixed ball', async () => {
    const house = await field([3.25, 0, -8, 2, 2, 3, 0, 0]), from = { x: 0, y: 1.4, z: 0 }, way = { x: 0, y: 0, z: -1 };
    const radius = cameraFootprintRadius(.4, 95 * Math.PI / 180, 16 / 9);
    expect(house.reach(from, way, 9, CAMERA_ROOM.radiusM)).toBe(9);
    expect(house.reach(from, way, 9, radius)).toBeLessThan(9);
  });
  it('the ground, and the roof of a house over its eaves', async () => {
    const solids = await field(HOUSE); expect(solids.reach(CENTRE, { x: 0, y: -.6, z: .8 }, 20, .4)).toBeLessThan(2.4); expect(solids.reach({ x: 0, y: 4.2, z: 0 }, { x: 0, y: 0, z: -1 }, 20, .4)).toBeLessThan(8);
  });
  it('brings an orbit out of a house and up from under the ground, and leaves any other alone', async () => {
    const solids = await field(HOUSE), out = solids.buried({ x: 0, y: 1.5, z: -12 }, { x: 0, y: 0, z: 1 }, 30);
    expect(out).toBeGreaterThan(5); expect(out).toBeLessThan(6.5); expect(solids.buried({ x: 0, y: -4, z: 40 }, { x: 0, y: .6, z: -.8 }, 60)).toBeCloseTo(4 / .6 + .35, 1);
    expect(solids.buried({ x: 0, y: 9, z: -40 }, { x: 0, y: -.2, z: .98 }, 40)).toBe(0);
  });
  it('a tree in the line of sight is thinned out and never gone', () => { expect(THINNED).toBeGreaterThan(.4); expect(THINNED).toBeLessThan(.75); });
});

/** Cars beside the buildings of a kilometre, and the camera all round each of them, near, low and far. It is inside of something where `backs` lines of sight meet a face from behind. */
async function walkRound(atM: number, most = 60, backs = 1) {
  const walk = await CameraWalk.at([[atM, atM + 1]]), p = (await raceWorld()).route.sample(atM), found = { cars: 0, cameras: 0, insideBefore: 0, inside: [] as string[], behindWalls: [] as string[] };
  let seed = Math.round(atM) + 7; const share = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  try {
    for (let n = 0; n < 1500 && found.cars < most; n++) {
      const x = p.x + (share() - .5) * 500, z = p.z + (share() - .5) * 500, y = walk.groundY(x, z); if (y === undefined) continue;
      const at = { x, y: y + 1.4, z }; if (walk.solids.buried(at, UP, 60) > 0) continue;
      // A car can stand there: on this ground, with room over its roof and round its body.
      if ((walk.see(at, UP, 60)?.m ?? 60) < 1.6 || (walk.see(at, { x: 0, y: -1, z: 0 }, 60)?.m ?? 0) < 1 || [0, 1, 2, 3, 4, 5].some(a => (walk.see(at, { x: Math.sin(a), y: 0, z: Math.cos(a) }, 9)?.m ?? 9) < 1)) continue;
      // Not shut in: a bridge's abutment is a hollow block of up to 27 m across, with the ground inside it.
      if (!Array.from({ length: 12 }, (_, a) => a * Math.PI / 6).some(a => (walk.see(at, { x: Math.sin(a), y: 0, z: Math.cos(a) }, 30)?.m ?? 30) >= 30) && (walk.see(at, UP, 60)?.m ?? 60) < 60) continue;
      if (![0, 1, 2, 3, 4, 5].some(a => /building|things|structure/.test(walk.see(at, { x: Math.sin(a), y: 0, z: Math.cos(a) }, 9)?.kind ?? ''))) continue;
      const car = { x, y, z, heading: share() * 2 * Math.PI }; found.cars++;
      for (let k = 0; k < 8; k++) for (const [pitch, zoom] of [[0, 1], [-.1, 1], [0, 2.5]] as const) {
        const yaw = k * Math.PI / 4, behind = (eye: Point) => ALL_ROUND.map(way => walk.see(eye, way, 60)).filter(look => look?.behind), wanted = walk.camera(car, yaw, pitch, zoom, false).eye, { centre, eye } = walk.camera(car, yaw, pitch, zoom);
        found.cameras++; if (behind(wanted).length) found.insideBefore++;
        const name = `km ${(atM / 1000).toFixed(1)} car ${x.toFixed(1)}, ${z.toFixed(1)} yaw ${k * 45} pitch ${pitch} zoom ${zoom}`; const back = behind(eye); if (back.length >= backs) found.inside.push(`${name}: ${back.length} of ${ALL_ROUND.length} lines meet a back, ${back[0]!.kind} ${back[0]!.m.toFixed(1)} m away`);
        const d = far(centre, eye), sight = walk.see(eye, { x: (centre.x - eye.x) / d, y: (centre.y - eye.y) / d, z: (centre.z - eye.z) / d }, d - .05);
        if (sight && /building|roof|structure|terrain/.test(sight.kind)) found.behindWalls.push(`${name}: ${sight.kind}`);
      }
    }
  } finally { walk.dispose(); }
  return found;
}

describe('round the real buildings', () => {
  it.each([['Upper Levels', 8_000, 40, 1], ['Kamloops', 443_000, 40, 1], ['Sicamous', 586_000, 40, 1], ['the bridges at Tappen', 540_000, 20, 4]])('the camera never goes into one and nothing one-sided is seen from behind: %s', { timeout: 60_000 }, async (_name, at, cars, lines) => {
    // Between bridges a line can meet a back through a far slit, as along the whole route below.
    const found = await walkRound(at, 60, lines); expect(found.cars).toBeGreaterThan(cars);
    // Without the rule it does, so the walk sees it.
    expect(found.insideBefore).toBeGreaterThan(cars / 2);
    expect(found.inside).toEqual([]); expect(found.behindWalls).toEqual([]);
  });
  /** Views on the whole route that stay for now (docs/KNOWN-ISSUES.md), by kilometre: a side road's edge half a metre over the one beside it. */
  const KNOWN: Readonly<Record<string, number>> = { '44.0': 1 };
  const span = process.env.TCR_CAMERA_ROUTE;
  it.skipIf(!span)('all along the route', { timeout: 3 * 3600_000 }, async () => {
    const [from, to] = span!.split(':').map(Number) as [number, number], { route } = await raceWorld(), bad: string[] = [];
    for (let at = from; at < Math.min(to, route.length); at += 2_000) {
      // Under a bridge an eye can look up through a slit beside the deck: up to three lines. In a house nearly all meet a back.
      const found = await walkRound(at, 40, 4);
      if (found.inside.length > (KNOWN[(at / 1000).toFixed(1)] ?? 0)) bad.push(...found.inside);
      bad.push(...found.behindWalls);
    }
    expect(bad).toEqual([]);
  });
});
