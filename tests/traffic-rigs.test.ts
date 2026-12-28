import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, getVehicleDefinition, validateVehicleState } from '../src/vehicles';
import { CIVILIAN_VARIANTS, segments, isRig, models } from '../src/vehicles/traffic-rigs';
import { createActorVisual } from '../src/render/actor-visual';
import { createTraffic, trySpawnTraffic, DEFAULT_TRAFFIC_LANES } from '../src/ai/traffic';

it('selects season-appropriate variants and passes the real dimensions to following traffic', () => {
  for (const season of ['winter', 'summer']) {
    const seen = new Set<string>();
    const state = createTraffic(3097);
    for (let i = 0; i < 800; i++) {
      state.agents.length = 0;
      const a = trySpawnTraffic(state, DEFAULT_TRAFFIC_LANES[0]!, 1000, {
        season,
        snow: season === 'winter',
        routeLengthM: 4000,
        availableLengthM: 4000,
        playerProgressM: 2000,
      })!;
      seen.add(a.kind);
      expect(a.lengthM).toBe(getVehicleDefinition('traffic-' + a.kind).lengthM);
    }
    for (const k of Object.keys(models))
      expect(seen.has(k), k).toBe(
        k === 'plough' ? season === 'winter' : ['bike', 'boat', 'trailer'].includes(k) ? season === 'summer' : true,
      );
  }
});

it('builds each variant at both detail levels and keeps its position, signals and brakes finite', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  try {
    for (const def of CIVILIAN_VARIANTS) {
      const state = createVehicleState(def);
      expect(validateVehicleState(state), def.id).toBe(true);
      expect(def.emergencyRole).toBeUndefined();
      for (const level of [0, 5]) {
        const rig = createActorVisual(scene, def, level);
        state.speedMps = 18;
        state.steeringAngleRad = 0.097;
        rig.update(state, true);
        rig.setLights!({ left: true, right: false, beam: 1 });
        expect(rig.setEmergency).toBeUndefined();
        expect(rig.meshes).toHaveLength(1);
        expect(rig.skin.mesh.getTotalIndices()).toBeGreaterThan(0);
        for (const n of rig.root.getChildTransformNodes())
          expect(Number.isFinite(n.rotation.y + n.position.x + n.position.z)).toBe(true);
        rig.dispose();
      }
    }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('keeps both ends of each coupling together on left and right bends and follows the lane arc', () => {
  for (const d of CIVILIAN_VARIANTS.filter((d) => isRig(d.id))) {
    for (const k of [-0.012, -0.005, 0, 0.005, 0.012]) {
      const parts = segments(d, Math.atan(k * d.wheelbaseM));
      let front = d.lengthM / 2;
      for (const [i, p] of parts.entries()) {
        const end = (sign: number) => [
          p.x + (sign * Math.sin(p.angle) * p.length) / 2,
          p.z + (sign * Math.cos(p.angle) * p.length) / 2,
        ];
        if (i) {
          const prev = parts[i - 1]!;
          expect(end(1)[0]).toBeCloseTo(prev.x - (Math.sin(prev.angle) * prev.length) / 2, 6);
          expect(end(1)[1]).toBeCloseTo(prev.z - (Math.cos(prev.angle) * prev.length) / 2, 6);
        }
        for (const f of [-1, 0, 1]) {
          const [x, z] = end(f);
          const lateral = k ? Math.hypot(x! - 1 / k, z!) - Math.abs(1 / k) : x!;
          expect(Math.abs(lateral) + d.widthM / 2, d.id).toBeLessThan(1.8);
        }
        front -= p.length;
      }
      expect(front).toBeCloseTo(-d.lengthM / 2, 5);
    }
  }
});

it('uses a Rapier contact box for every moving unit including the last trailer', async () => {
  const world = await PhysicsWorld.create(null, null, createVehicleState('atlas-v16'));
  try {
    for (const [i, d] of CIVILIAN_VARIANTS.entries()) {
      if (!isRig(d.id)) continue;
      const state = createVehicleState(d, { x: i * 12, y: 5, z: 40 });
      state.steeringAngleRad = 0.1;
      const h = world.addAgent(d.id, state);
      world.step({ steer: 0, throttle: 0, brake: 0 });
      // Each trailer is a body of its own behind the tractor's now (it was one body with a box for each), coupled to the unit in front.
      const parts = segments(d, 0), bodies = [h.body, ...((world as unknown as { agents: Map<string, { train?: { units: { body: typeof h.body }[] } }> }).agents.get(d.id)!.train?.units ?? []).map(u => u.body)];
      expect(bodies.length).toBe(parts.length);
      let couplingZ: number | undefined;
      for (const [j, p] of parts.entries()) {
        const box = bodies[j]!.collider(0), half = p.length / 2;
        expect(bodies[j]!.numColliders()).toBe(1); expect(Math.abs(box.halfExtents()!.z - half)).toBeLessThan(.1);
        const front = box.translation().z + half; if (couplingZ !== undefined) expect(front).toBeCloseTo(couplingZ, 1);
        couplingZ = box.translation().z - half;
      }
    }
  } finally {
    world.dispose();
  }
});

import { createCampaign } from '../src/race/campaign';
import { decodeSave, encodeSave } from '../src/storage/save';
import { decodeReplayFile, encodeReplayFile } from '../src/race/replay-file';
import type { ReplayData } from '../src/race/replay';
import { VEHICLES } from '../src/vehicles';
import { routeFollowingControl } from '../src/ai/physical-agents';
import { raceWorld } from './support/ground-tiles';

it('round trips civilian sizes and models through a v1 save and a compressed replay', async () => {
  const carId = VEHICLES[0]!.id;
  const campaign = createCampaign({ carId, vehicleIds: VEHICLES.map((v) => v.id), seed: 107 });
  const test = createTraffic(104);
  for (let i = 0; i < 1000; i++) {
    test.agents.length = 0;
    const a = trySpawnTraffic(test, DEFAULT_TRAFFIC_LANES[0]!, 1000 + i * 10, {
      playerProgressM: 0,
      routeLengthM: 25000,
      availableLengthM: 25000,
      season: i % 2 ? 'summer' : 'winter',
      snow: i % 2 === 0,
    })!;
    if (Object.hasOwn(models, a.kind) && !campaign.traffic.agents.some((o) => o.kind === a.kind))
      campaign.traffic.agents.push(a);
  }
  campaign.traffic.serial = test.serial;
  expect(campaign.traffic.agents).toHaveLength(CIVILIAN_VARIANTS.length);
  const body = await encodeSave({
    schemaVersion: 1,
    releaseId: 'r',
    datasetId: 'fixture',
    routeHash: 'h',
    campaign,
    vehicle: createVehicleState(carId),
    globalPosition: { lat: 49, lon: -123, height: 5 },
    settingsRef: 's',
  });
  expect((await decodeSave(body)).campaign.traffic.agents).toEqual(campaign.traffic.agents);
  const p = { id: 'player', carId, x: 0, y: 0.5, z: 0, heading: 0, speedMps: 12, steer: 0.067, damage: 0, wheelAngle: 1 };
  const data: ReplayData = {
    version: 1,
    datasetId: 'fixture',
    routeHash: 'h',
    capacity: 1800,
    sampleHz: 10,
    frames: [0, 0.1].map((timeS) => ({
      timeS,
      worldUtcMs: campaign.worldUtcMs + timeS * 1000,
      progressM: timeS * 12,
      weather: campaign.weather,
      events: [],
      vehicles: [
        p,
        ...campaign.traffic.agents.map((a) => ({
          ...p,
          id: a.id,
          carId: 'traffic-' + a.kind,
          actorKind: 'civilian' as const,
          model: a.kind,
          z: a.progressM,
        })),
      ],
    })),
  };
  expect(await decodeReplayFile(await encodeReplayFile(data), 'fixture', 'h')).toEqual(data);
});

it('measures the bumper gap to a stopped rival, patrol and roadwork barrier on a canyon approach', async () => {
  const { route } = await raceWorld();
  const s = 225000,
    at = route.sample(s);
  for (const d of CIVILIAN_VARIANTS) {
    const v = createVehicleState(d, {
      x: at.x + 1.8 * Math.cos(at.heading),
      y: at.y + d.cogHeightM,
      z: at.z - 1.8 * Math.sin(at.heading),
    });
    v.heading = at.heading;
    v.speedMps = 18;
    for (const [id, lengthM, standOffM] of [
      ['rival', 4.9, 0],
      ['police', 5, 0],
      ['cones', 3, 7],
    ] as const) {
      const result = routeFollowingControl(v, route, {
        progressM: s,
        laneOffsetM: 1.8,
        targetSpeedMps: 22,
        endM: route.length,
        obstacles: [{ id, progressM: s + 25, laneOffsetM: 1.8, direction: 1, speedMps: 0, lengthM, widthM: 2, standOffM }],
      });
      expect(result.nearestGapM).toBeCloseTo(25 - (d.lengthM + lengthM) / 2 - standOffM, 4);
      expect(result.input.brake).toBeGreaterThan(0);
    }
  }
}, 90000);

it('carries its trailers level: a tongue never presses the tail down and lifts the nose', async () => {
  for (const d of CIVILIAN_VARIANTS) {
    if (!isRig(d.id)) continue;
    const world = await PhysicsWorld.create(null, null, createVehicleState('atlas-v16', { x: 60, y: 1, z: 0 }));
    try {
      world.addBoxObstacle({ x: 0, y: -1, z: 0 }, { x: 100, y: 1, z: 2000 });
      const state = createVehicleState(d, { x: 0, y: d.cogHeightM, z: 0 }); state.rotation = { x: 0, y: 0, z: 0, w: 1 }; state.speedMps = 20;
      const h = world.addAgent(d.id, state), trailers = (world as unknown as { agents: Map<string, { train?: { units: { body: typeof h.body }[] } }> }).agents.get(d.id)!.train?.units ?? [];
      let lean = 0, sunk = 0;
      const drive = (seconds: number) => { for (let i = 0; i < seconds * 120; i++) {
        world.setAgentInput(d.id, { throttle: .1, brake: 0, steer: 0 }, {}); world.step({ steer: 0, throttle: 0, brake: 1 });
        for (const body of [h.body, ...trailers.map(u => u.body)]) { const q = body.rotation(); lean = Math.max(lean, Math.abs(Math.asin(2 * (q.w * q.x - q.y * q.z)))); sunk = Math.max(sunk, Math.abs(body.translation().y - d.cogHeightM)); }
      } };
      drive(3);
      // And the same when it gets its body back after a while without one (far-traffic.ts).
      world.coastAgent(d.id); h.state.position.z += 40; h.state.verticalSpeedMps = 0; world.wakeAgent(d.id); drive(2);
      expect(lean, d.id).toBeLessThan(.018); expect(sunk, d.id).toBeLessThan(.16);
    } finally { world.dispose(); }
  }
});
