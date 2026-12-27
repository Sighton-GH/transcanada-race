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
      const parts = segments(d, h.state.steeringAngleRad);
      expect(h.body.numColliders()).toBe(parts.length);
      for (const [j, p] of parts.entries()) {
        const col = h.body.collider(j);
        expect(col.halfExtents().z).toBeCloseTo(p.length / 2, 4);
        expect(col.translationWrtParent()!.x).toBeCloseTo(p.x, 4);
        expect(col.rotationWrtParent()!.y).toBeCloseTo(Math.sin(p.angle / 2), 4);
      }
    }
  } finally {
    world.dispose();
  }
});
