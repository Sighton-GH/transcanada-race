import { nearHighwayStructure } from '../src/world/highway-structures';
import { linkPavementAt, lowerRoadBeside } from '../src/world/road-links';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createVehicleState, getVehicleDefinition, steeringAssistFactor, VEHICLE_FIXED_DT } from '../src/vehicles';
import { crossSection } from '../src/world/carriageway';
import { westboundProfile, westRise } from '../src/world/westbound';
import { oppositeAt } from '../src/world/medians';
import { loadWorld } from '../src/world/load-world';
import { BARRIER_HEIGHT_M, gradeCorridor, VERGE_FOOT_M } from '../src/world/corridor-grading';
import { FORMATION_M } from '../src/world/ground-bodies';
import { LocalFrame } from '../src/world/geodesy';
import { WorldRoute } from '../src/world/route';

const folder = 'assets/geodata/hope-drive/world';
interface Captured { tileId: string; kind: string; positions: Float32Array; indices: Uint32Array; anchor: { x: number; y: number; z: number } }

afterEach(() => vi.unstubAllGlobals());

async function installHope(grading: boolean) {
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(folder, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  const { route, manifest, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
  const model = getVehicleDefinition('atlas-v16');
  const start = route.sample(0);
  const vehicle = createVehicleState(model, { x: start.x, y: start.y + 1, z: start.z });
  vehicle.heading = start.heading;
  const physics = await PhysicsWorld.create(null, null, vehicle);
  const captured: Captured[] = [];
  const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, {
    useStreamedSurfaces() {},
    installStreamedSurface(tileId, kind, mesh, _uvs, anchor) {
      captured.push({ tileId, kind, positions: Float32Array.from(mesh.positions), indices: Uint32Array.from(mesh.indices), anchor: { x: anchor?.x ?? 0, y: anchor?.y ?? 0, z: anchor?.z ?? 0 } });
      return () => {};
    },
  }, new AbortController().signal, undefined, 'handoff', chapterIndex, grading ? { waterLevelLocal: -1e6 } : undefined);
  return { route, pilot, physics, captured };
}

function heightAt(surface: Captured, x: number, z: number): number | null {
  const p = surface.positions, i = surface.indices, lx = x - surface.anchor.x, lz = z - surface.anchor.z;
  let best: number | null = null;
  for (let t = 0; t < i.length; t += 3) {
    const a = i[t]! * 3, b = i[t + 1]! * 3, c = i[t + 2]! * 3;
    const det = (p[b + 2]! - p[c + 2]!) * (p[a]! - p[c]!) + (p[c]! - p[b]!) * (p[a + 2]! - p[c + 2]!);
    if (Math.abs(det) < 1e-9) continue;
    const l1 = ((p[b + 2]! - p[c + 2]!) * (lx - p[c]!) + (p[c]! - p[b]!) * (lz - p[c + 2]!)) / det;
    const l2 = ((p[c + 2]! - p[a + 2]!) * (lx - p[c]!) + (p[a]! - p[c]!) * (lz - p[c + 2]!)) / det;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
    const y = l1 * p[a + 1]! + l2 * p[b + 1]! + l3 * p[c + 1]! + surface.anchor.y;
    best = best === null ? y : Math.max(best, y);
  }
  return best;
}

it('G03/G16 skips distant terrain projections and joins the road to its ground with a verge', () => {
  const origin = {lon: -123.27, lat: 49.37, height: 20}, frame = new LocalFrame(origin);
  const width = 19.8;
  const route = new WorldRoute({
    schemaVersion: 1, id: 'synthetic-graded-corridor', title: 'Synthetic graded corridor',
    origin, sourceIds: ['synthetic'], fullRouteComplete: false, elevationStatus: 'Synthetic',
    points: [0, 100].map(chainage => ({
      ...frame.toGlobal({x: chainage, y: 0, z: 0}), chainage, width, sourceId: 'synthetic',
    })),
  });
  const anchor = {x: 600, y: 30, z: -600};
  const makeGrid = (xs: number[], zs: number[], height: number) => {
    const positions = Float32Array.from(zs.flatMap(z => xs.flatMap(x => [x - anchor.x, height - anchor.y, z - anchor.z])));
    const indices: number[] = [];
    for (let row = 0; row < zs.length - 1; row++) {
      for (let col = 0; col < xs.length - 1; col++) {
        const a = row * xs.length + col, b = a + xs.length;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    return {positions, indices: Uint32Array.from(indices), uvs: zs.flatMap(z => xs.flatMap(x => [x, z]))};
  };
  const xs = [-400, 20, 40, 500], zs = [-400, -124, 0, 400];
  const terrain = makeGrid(xs, zs, 80);
  const shoulder = {
    positions: Float32Array.from([0, 100].flatMap(x => [-7, 7].flatMap(z => [x - anchor.x, -anchor.y, z - anchor.z]))),
    indices: Uint32Array.of(0, 1, 2, 1, 3, 2), uvs: [0, 0, 1, 0, 0, 1, 1, 1],
  };
  const project = vi.spyOn(route, 'project');
  const graded = gradeCorridor({route, anchor, interval: [0, 100], terrain, shoulder});
  // The ground given is finished (corridor-ground.ts shapes it), so it is kept as it is and
  // only the shoulder rows are looked up on the route.
  expect(project.mock.calls.map(([x, z]) => [x, z])).toEqual([[0, 0], [100, 0]]);
  expect(graded.terrain.indices.slice(0, terrain.indices.length)).toEqual(terrain.indices);
  expect(graded.terrain.positions.slice(0, terrain.positions.length)).toEqual(terrain.positions);
  // A verge runs from each shoulder edge down into the ground: never above the road, even in a cut.
  const verge = graded.terrain.positions.slice(terrain.positions.length);
  expect(verge.length).toBe(2 * 2 * 3 * 3);
  for (let i = 0; i < verge.length; i += 9) {
    const y = [verge[i + 1]!, verge[i + 4]!, verge[i + 7]!].map(v => v + anchor.y);
    expect(y[0]).toBeCloseTo(0, 4);
    expect(y[2]).toBeLessThan(-VERGE_FOOT_M);
    expect(y[1]).toBeLessThan(y[0]!);
  }
});

it('keeps streamed Hope terrain below the road and closes the gap beside it', async () => {
  const { route, pilot, captured } = await installHope(true);
  try {
    const terrain = captured.filter(s => s.kind === 'terrain');
    expect(terrain.length).toBeGreaterThan(0);
    let checked = 0, beside = 0;
    for (let chainage = 20; chainage < 2400; chainage += 37) {
      const s = route.sample(chainage);
      const nx = Math.cos(s.heading), nz = -Math.sin(s.heading);
      const sample = (offset: number) => {
        const x = s.x + nx * offset, z = s.z + nz * offset;
        return terrain.map(t => heightAt(t, x, z)).filter((y): y is number => y !== null);
      };
      for (const offset of [-s.width / 2, 0, s.width / 2]) {
        for (const y of sample(offset)) { expect(y).toBeLessThan(s.y - FORMATION_M + .05); checked++; }
      }
      // Just past the shoulder there is ground to drive back up on, both sides (not where a real road runs through under a bridge).
      if (s.structure === 'bridge' && linkPavementAt(route, s.x, s.z, chainage, 24).length) continue;
      for (const side of [-1, 1]) {
        const ys = sample(side * (s.width / 2 + 4));
        if (ys.length) { beside++; expect(Math.abs(Math.max(...ys) - s.y)).toBeLessThan(6); }
      }
    }
    expect(checked).toBeGreaterThan(50);
    expect(beside).toBeGreaterThan(80);
  } finally { pilot.dispose(); }
}, 60_000);

it('adds a concrete median barrier along the divided carriageway, in its own surface', async () => {
  const { pilot, captured } = await installHope(true);
  try {
    const barriers = captured.filter(s => s.kind === 'barrier'), shoulders = captured.filter(s => s.kind === 'shoulder');
    const plain = (await installHope(false)).captured.filter(s => s.kind === 'shoulder');
    const top = (s: Captured) => { let y = -Infinity; for (let i = 1; i < s.positions.length; i += 3) y = Math.max(y, s.positions[i]!); return y + s.anchor.y; };
    expect(barriers.length).toBe(plain.length);
    for (const shoulder of shoulders) {
      const before = plain.find(p => p.tileId === shoulder.tileId)!, barrier = barriers.find(b => b.tileId === shoulder.tileId)!;
      // The barrier stands above the pavement; the gravel shoulder itself carries no barrier.
      expect(top(barrier)).toBeGreaterThan(top(before) + BARRIER_HEIGHT_M * .5);
      expect(top(shoulder)).toBeLessThan(top(before) + BARRIER_HEIGHT_M * .5);
      // Both windings of every face, so it collides from either side.
      expect(barrier.indices.length % 12).toBe(0);
    }
  } finally { pilot.dispose(); }
}, 60_000);

it('builds the other direction\'s carriageway beyond the median barrier, with ground beyond it', async () => {
  const { route, pilot, captured } = await installHope(true);
  try {
    const roads = captured.filter(s => s.kind === 'road'), terrain = captured.filter(s => s.kind === 'terrain');
    let paved = 0, checked = 0;
    for (let chainage = 40; chainage < 2400; chainage += 53) {
      if (!route.hasOppositeCarriageway(chainage)) continue;
      const s = route.sample(chainage), o = oppositeAt(route, chainage, s.width), nx = Math.cos(s.heading), nz = -Math.sin(s.heading);
      // Its own height where it is a road of its own.
      const west = westboundProfile(route.id, chainage, s.width), ownY = s.y + (west ? westRise(route, chainage, west) : 0);
      // Mid-lane of the oncoming carriageway: paved, at about our road's height.
      const lane = o.centreM, x = s.x + nx * lane, z = s.z + nz * lane;
      const ys = roads.map(r => heightAt(r, x, z)).filter((y): y is number => y !== null);
      // (Real ramps and roads pass well over or under it.)
      const level = ys.filter(y => Math.abs(y - s.y) < 4.5);
      // From above, a road that crosses over hides the pavement under it.
      if (ys.length && !level.length) continue;
      checked++;
      if (level.length) { paved++; expect(Math.abs(Math.max(...level) - ownY)).toBeLessThan(west ? .5 : 1.5); }
      for (const t of terrain) { const y = heightAt(t, x, z); if (y !== null) expect(y).toBeLessThan(ownY - FORMATION_M + .05); }
      expect(o.centreM).toBeLessThan(crossSection(s.width).vergeLeftM);
      expect(o.vergeOuterM).toBeLessThan(o.pavedOuterM);
    }
    expect(checked).toBeGreaterThan(30);
    expect(paved / checked).toBeGreaterThan(.9);
    expect(route.hasOppositeCarriageway(route.length)).toBe(false);
  } finally { pilot.dispose(); }
}, 60_000);

it('paves a full outside shoulder that can be driven, then the gravel, without a crash', async () => {
  const { route, pilot, physics, captured } = await installHope(true);
  try {
    const roads = captured.filter(s => s.kind === 'road');
    const def = getVehicleDefinition('atlas-v16');
    // The paved road surface reaches out to the shoulder edge, 3 m past the edge line.
    for (let chainage = 60; chainage < 2000; chainage += 97) {
      const s = route.sample(chainage), c = crossSection(s.width), nx = Math.cos(s.heading), nz = -Math.sin(s.heading);
      const paved = roads.map(r => heightAt(r, s.x + nx * (c.pavedRightM - .3), s.z + nz * (c.pavedRightM - .3))).filter(y => y !== null);
      expect(paved.length, `paved shoulder at ${chainage}`).toBeGreaterThan(0);
      expect(c.pavedRightM - c.rightEdgeM).toBeCloseTo(3, 6);
    }
    const drive = (targetLateral: (c: ReturnType<typeof crossSection>) => number, seconds: number, lookaheadM = 18) => {
      for (let n = 0; n < Math.round(seconds / VEHICLE_FIXED_DT); n++) {
        const st = physics.state, p = route.project(st.position.x, st.position.z, undefined, 0);
        const next = route.sample(p.chainage + lookaheadM), lane = targetLateral(crossSection(next.width));
        const dx = next.x + Math.cos(next.heading) * lane - st.position.x, dz = next.z - Math.sin(next.heading) * lane - st.position.z;
        const right = dx * Math.cos(st.heading) - dz * Math.sin(st.heading);
        const curvature = 2 * right / Math.max(4, dx * dx + dz * dz);
        const assist = st.assists.steering ? steeringAssistFactor(st.speedMps) : 1;
        const steer = Math.max(-1, Math.min(1, Math.atan(def.wheelbaseM * curvature) / (def.maxSteerRad * assist)));
        physics.step({ throttle: st.speedMps < 22 ? .55 : 0, brake: 0, steer });
        expect(st.position.y, 'stays on the surface').toBeGreaterThan(route.sample(p.chainage).y - 2.5);
      }
      return route.project(physics.state.position.x, physics.state.position.z, undefined, 0);
    };
    drive(c => c.laneCentresM[0]!, 6);
    const onShoulder = drive(c => c.pavedRightM - 1.4, 8);
    expect(onShoulder.lateral).toBeGreaterThan(crossSection(onShoulder.sample.width).rightEdgeM + .3);
    // Right wheels on the gravel rounding, body clear of any guardrail at its edge.
    // A short look-ahead: aiming 18 m on cuts a 65 m radius bend by 0.6 m, more than the room beside the rail.
    const onGravel = drive(c => c.vergeRightM - def.widthM / 2 - .3, 5, 9);
    expect(onGravel.lateral + def.widthM / 2 - .2).toBeGreaterThan(crossSection(onGravel.sample.width).pavedRightM);
    expect(physics.impactCount, 'no impacts on the shoulder or gravel').toBe(0);
    expect(physics.state.damage.structure).toBe(0);
    expect(physics.state.destroyed).toBe(false);
  } finally { pilot.dispose(); }
}, 120_000);

it('hangs a deck, pier caps, columns and abutments under bridges, below the pavement', async () => {
  const { route, pilot, captured } = await installHope(true);
  try {
    const structures = captured.filter(s => s.kind === 'structure');
    expect(structures.length).toBeGreaterThan(0);
    let below = 0, total = 0, highest = -Infinity;
    for (const s of structures) for (let i = 0; i < s.positions.length; i += 3) {
      const x = s.positions[i]! + s.anchor.x, y = s.positions[i + 1]! + s.anchor.y, z = s.positions[i + 2]! + s.anchor.z;
      // Overpasses, the covered tunnel and the Port Mann towers share the surface (tests/highway-structures.test.ts covers them).
      if (nearHighwayStructure(route, x, z, 2)) continue;
      const p = route.project(x, z);
      // So do the bridges and walls of the mapped ramps and crossroads (tests/road-links.test.ts).
      if (linkPavementAt(route, x, z, p.chainage, 4).length) continue;
      // A wall down to a ramp right beside the highway has a parapet on it.
      if ([-10, -5, 0, 5, 10].some(d => lowerRoadBeside(route, Math.max(0, Math.round(p.chainage / 5) * 5 + d), p.lateral > 0 ? 1 : -1) !== undefined)) continue;
      total++; if (y < p.sample.y - .25) below++; highest = Math.max(highest, y - p.sample.y);
      expect(p.sample.structure === 'bridge' || p.distance > 1, 'structure only under bridges').toBe(true);
    }
    // Deck, piers and abutments sit under the pavement; only wing-wall tops reach up to the fill near the verge.
    expect(highest).toBeLessThan(.1);
    expect(below / total).toBeGreaterThan(.97);
    // Some bridge near Horseshoe Bay is tall enough for piers: vertices far below the deck.
    expect(structures.some(s => { for (let i = 1; i < s.positions.length; i += 3) if (s.positions[i]! + s.anchor.y < route.sample(2450).y - 20) return true; return false; })).toBe(true);
  } finally { pilot.dispose(); }
}, 60_000);

it('G03/G16 drives a multi-tile Hope window with a pinned trailing car and a long airborne prediction',async()=>{
  const {driveCoverage,stoppingCollisionSpan}=await import('../src/app/swept-collision-span');
  const {route,pilot,physics}=await installHope(true);
  try {
    const car=createVehicleState('atlas-v16');
    const start=pilot.seamM-40;
    const point=route.sample(start);
    car.position={x:point.x,y:point.y+.4,z:point.z};
    car.heading=point.heading;car.speedMps=140;
    const projection=route.project(point.x,point.z,start,50);
    const tail={startChainage:start-200,endChainage:start-190};
    pilot.setOccupiedCollisionSpans([tail]);
    for(const wheel of Object.values(car.wheels))wheel.grounded=true;
    const demand=()=>driveCoverage(route,[{state:car,projection}],1,0,r=>pilot.fitsOccupied(r));
    const fast=demand();
    expect(pilot.readiness(fast).requiredTileIds.length).toBeGreaterThan(2);
    expect((await pilot.prepareCoverage(fast)).ready).toBe(true);
    expect(pilot.hasInstalledCollision(tail)).toBe(true);
    for(const wheel of Object.values(car.wheels))wheel.grounded=false;
    const airborne=stoppingCollisionSpan(route,car,projection,1,1);
    expect(pilot.fitsOccupied({...fast,actorSpans:[airborne]})).toBe(false);
    const bounded=demand();
    expect(pilot.fitsOccupied(bounded)).toBe(true);
    expect((await pilot.prepareCoverage(bounded)).ready).toBe(true);
    expect(pilot.hasInstalledCollision({startChainage:start-5,endChainage:start+500})).toBe(true);
    expect(pilot.hasInstalledCollision(tail)).toBe(true);
  } finally {pilot.dispose();physics.dispose();}
},60000);

it('G06/G08 brakes on the actual Hope opening without swinging the rear around',async()=>{
  const {route,physics,pilot}=await installHope(true);
  try{
    const point=route.sample(0),def=getVehicleDefinition('atlas-v16'),offset=Math.min(2.2,point.width*.23);
    const car=createVehicleState(def,{x:point.x+Math.cos(point.heading)*offset,y:point.y+.12+def.cogHeightM,z:point.z-Math.sin(point.heading)*offset});
    car.heading=point.heading;car.limiterEnabled=true;car.limiterTargetMps=70/3.6;
    physics.setVehicle(car);
    for(let n=0;n<36;n++)physics.step({throttle:0,brake:0,steer:0});
    // Keep to the lane round the first bend, and compare the heading with the road's.
    const lane=()=>route.project(car.position.x,car.position.z,undefined,0);
    const steer=()=>{const p=lane(),next=route.sample(p.chainage+12),dx=next.x+Math.cos(next.heading)*offset-car.position.x,dz=next.z-Math.sin(next.heading)*offset-car.position.z;
      const right=dx*Math.cos(car.heading)-dz*Math.sin(car.heading),assist=car.assists.steering?steeringAssistFactor(car.speedMps):1;
      return Math.max(-1,Math.min(1,Math.atan(def.wheelbaseM*2*right/Math.max(4,dx*dx+dz*dz))/(def.maxSteerRad*assist)));};
    for(let n=0;n<372;n++)physics.step({throttle:1,brake:0,steer:steer(),nitro:true});
    expect(car.speedMps).toBeGreaterThan(17);
    for(let n=0;n<372;n++)physics.step({throttle:0,brake:1,steer:car.speedMps>1?steer():0});
    expect(Math.cos(car.heading-lane().sample.heading)).toBeGreaterThan(.98);
    expect(physics.impactCount).toBe(0);
    expect(Math.hypot(car.speedMps,car.lateralSpeedMps)).toBeLessThan(.3);
  }finally{pilot.dispose();physics.dispose();}
},60000);

it('counts the length of a barrier from near by, so that its joints stay sharp far along the race', () => {
  const origin = { lon: -123.27, lat: 49.37, height: 20 }, frame = new LocalFrame(origin);
  const route = new WorldRoute({ schemaVersion: 1, id: 'synthetic-far-barrier', title: 'Synthetic far barrier', origin, sourceIds: ['synthetic'], fullRouteComplete: false, elevationStatus: 'Synthetic',
    points: Array.from({ length: 101 }, (_, i) => i * 50).map(chainage => ({ ...frame.toGlobal({ x: chainage, y: 0, z: 0 }), chainage, width: 19.8, sourceId: 'synthetic' })) });
  const plane = (x0: number, x1: number, z: number, y: number) => ({ positions: Float32Array.from([x0, y, -z, x0, y, z, x1, y, -z, x1, y, z]), indices: Uint32Array.of(0, 1, 2, 1, 3, 2), uvs: [0, 0, 1, 0, 0, 1, 1, 1] });
  const { barrier } = gradeCorridor({ route, anchor: { x: 0, y: 0, z: 0 }, interval: [4000, 4100], terrain: plane(3900, 4200, 400, -1), shoulder: plane(4000, 4100, 12, 0), opposite: () => true });
  const along = barrier.uvs.filter((_, i) => i % 2); expect(along.length).toBeGreaterThan(8);
  // Pieces are 2.5 m long and are counted as before, only from 900 m marks: 3,600 m here.
  expect(Math.min(...along)).toBeCloseTo(400, 1); expect(Math.max(...along)).toBeCloseTo(500, 1);
});
