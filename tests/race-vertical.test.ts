import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { LocalFrame } from '../src/world/geodesy';
import { RACE_FRAME_ORIGIN } from '../src/race/legs';
import { frameLeanDeg, levelAcross, localVerticalAt } from '../src/world/race-vertical';
import { loadRaceWorld } from '../src/world/race-world';
import { oppositeAt } from '../src/world/medians';
import { westboundAt } from '../src/world/westbound';
import { raceMetadata } from '../src/app/race-route';
import { PhysicsWorld } from '../src/app/physics-world';
import { PhysicalAgentCoordinator } from '../src/ai/physical-agents';
import { WorldActorManager } from '../src/ai/world-actors';
import { raceWorldFetch } from './support/race-world-fetch';
import type { RouteMetadata } from '../src/race/campaign';
import { createCampaign } from '../src/race/campaign';
import { trySpawnTraffic } from '../src/ai/traffic';
import { createVehicleState, getVehicleDefinition, VEHICLES } from '../src/vehicles';
import { JOIN_BLEND_M, joinBlendWeight } from '../src/world/route-sections';

describe('G02/G19 one frame over the whole race route', () => {
  const frame = new LocalFrame(RACE_FRAME_ORIGIN);
  it('gives the true vertical far from the frame origin, where the frame leans', () => {
    expect(frameLeanDeg(frame, { x: 0, y: 0, z: 0 })).toBeLessThan(1e-6);
    // Horseshoe Bay and Banff are each about 290 km from the origin: the frame leans about 2.6 degrees there.
    for (const place of [{ lat: 49.375, lon: -123.272 }, { lat: 51.178, lon: -115.571 }]) {
      const at = frame.toLocal({ ...place, height: 0 });
      expect(frameLeanDeg(frame, at)).toBeGreaterThan(2.3); expect(frameLeanDeg(frame, at)).toBeLessThan(2.9);
      const { up, rotation } = localVerticalAt(frame, at);
      // The rotation turns the local up onto `up`, as the renderer applies it to the sky and cameras.
      const turned = Vector3.Up().applyRotationQuaternion(new Quaternion(rotation.x, rotation.y, rotation.z, rotation.w));
      expect(turned.x).toBeCloseTo(up.x, 9); expect(turned.y).toBeCloseTo(up.y, 9); expect(turned.z).toBeCloseTo(up.z, 9);
      // Up points away from the origin side: level ground there tilts towards the origin in frame terms.
      expect(up.x * at.x + up.z * at.z).toBeGreaterThan(0);
    }
  });
  it('bends a section start onto the section before it over JOIN_BLEND_M, smoothly', () => {
    expect(joinBlendWeight(0)).toBe(1); expect(joinBlendWeight(-5)).toBe(1);
    expect(joinBlendWeight(JOIN_BLEND_M / 2)).toBeCloseTo(.5, 9);
    expect(joinBlendWeight(JOIN_BLEND_M)).toBe(0); expect(joinBlendWeight(JOIN_BLEND_M * 3)).toBe(0);
    for (let m = 1; m <= JOIN_BLEND_M; m++) expect(joinBlendWeight(m)).toBeLessThan(joinBlendWeight(m - 1));
  });
  it('knows how far level ground beside the road is above or below it, whichever way the road runs', () => {
    const at = frame.toLocal({ lat: 49.375, lon: -123.272, height: 0 }), { up } = localVerticalAt(frame, at);
    for (let i = 0; i < 8; i++) {
      const heading = i * Math.PI / 4, route = { frame: new LocalFrame(RACE_FRAME_ORIGIN), length: 1000, sample: () => ({ ...at, heading }) }, rise = levelAcross(route, 500);
      expect(Math.cos(heading) * up.x + rise * up.y - Math.sin(heading) * up.z).toBeCloseTo(0, 9); expect(Math.abs(rise)).toBeLessThan(.05);
    }
  });
  it('keeps independent local-vertical caches for routes in the same geographic frame',()=>{
    const heading=0,west=frame.toLocal({lat:49.375,lon:-123.272,height:0}),east=frame.toLocal({lat:51.178,lon:-115.571,height:0});
    const a={frame,length:1000,sample:()=>({...west,heading})},b={frame,length:1000,sample:()=>({...east,heading})};
    const expected=(at:typeof west)=>{const {up}=localVerticalAt(frame,at);return -up.x/up.y;};
    expect(levelAcross(a,500)).toBeCloseTo(expected(west),9);
    expect(levelAcross(b,500)).toBeCloseTo(expected(east),9);
    expect(levelAcross(a,500)).toBeCloseTo(expected(west),9);
  });
  it('G09 sets oncoming traffic down on its own carriageway, not in it or above it', async () => {
    const { route } = await loadRaceWorld(raceWorldFetch()), metadata: RouteMetadata = { id: route.id, hash: '', lengthM: route.length, availableLengthM: route.length, complete: false };
    for (const [playerM, spawnM] of [[30_000, 30_950], [45_000, 45_930], [61_000, 61_940]] as const) {
      const here = route.sample(playerM), car = createVehicleState('atlas-v16', { x: here.x, y: here.y + .6, z: here.z }), physics = await PhysicsWorld.create(null, null, car);
      const campaign = createCampaign({ carId: car.definitionId, vehicleIds: VEHICLES.map(v => v.id), seed: 3 }); campaign.progressM = playerM; campaign.traffic.density = 0; campaign.rivals.length = 0;
      const lanes = raceMetadata(metadata, playerM), agent = trySpawnTraffic(campaign.traffic, lanes.trafficLanes!.find(l => l.direction === -1)!, spawnM, { playerProgressM: playerM, routeLengthM: route.length, availableLengthM: route.length, lanes: lanes.trafficLanes })!;
      const coordinator = new PhysicalAgentCoordinator(physics, route), manager = new WorldActorManager(coordinator, route, { terrainHeightAt: () => 0 }); manager.beforePhysics(campaign, { playerProgressM: playerM, elapsedS: 0, routeMetadata: lanes });
      const actor = campaign.worldActors!.ground.find(a => a.id === agent.id)!, def = getVehicleDefinition(actor.vehicle.definitionId), road = route.sample(actor.progressM), { up } = localVerticalAt(route.frame, road);
      const d = { x: actor.vehicle.position.x - road.x, y: actor.vehicle.position.y - road.y, z: actor.vehicle.position.z - road.z }, above = d.x * up.x + d.y * up.y + d.z * up.z - .12 - def.cogHeightM;
      // Level with its own surface (ours, where the other direction has no mapped road of its own), less the crossfall that drains it outwards.
      expect(Math.hypot(d.x, d.z)).toBeGreaterThan(Math.abs(oppositeAt(route, actor.progressM, road.width).pavedInnerM));
      const west = westboundAt(route, actor.progressM), level = above - (west ? (west.x - road.x) * up.x + (west.y - road.y) * up.y + (west.z - road.z) * up.z : 0); expect(level).toBeLessThan(.02); expect(level).toBeGreaterThan(-.45);
      physics.dispose();
    }
  }, 60_000);
});
