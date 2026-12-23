import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { createMotorcycleVisual, motorcycleLean } from '../src/render/police-motorcycle';
import { createActorVisual } from '../src/render/actor-visual';
import { createVehicleState, getVehicleDefinition } from '../src/vehicles';
import { PhysicsWorld } from '../src/app/physics-world';

// G11, G22: the pursuit motorcycle as drawn, with its rider.
const engines: NullEngine[] = []; afterEach(() => { for (const engine of engines.splice(0)) engine.dispose(); });
const makeScene = () => { const engine = new NullEngine(); engines.push(engine); return new Scene(engine); };
const def = getVehicleDefinition('police-motorcycle');
const bounds = (meshes: readonly Mesh[]) => {
  const min = new Vector3(Infinity, Infinity, Infinity), max = min.scale(-1);
  for (const mesh of meshes) { mesh.computeWorldMatrix(true); mesh.refreshBoundingInfo(); const box = mesh.getBoundingInfo().boundingBox; min.minimizeInPlace(box.minimumWorld); max.maximizeInPlace(box.maximumWorld); }
  return { min, max };
};

describe('police motorcycle', () => {
  it('is the size its definition says, stands on the road and keeps two wheels a wheelbase apart', () => {
    const scene = makeScene(), visual = createMotorcycleVisual(scene, def), state = createVehicleState(def);
    visual.update(state); const { min, max } = bounds(visual.meshes);
    expect(max.z - min.z).toBeGreaterThan(def.lengthM * .93); expect(max.z - min.z).toBeLessThan(def.lengthM + .15);
    expect(max.x - min.x).toBeLessThan(def.widthM + .15); expect(min.y + def.cogHeightM).toBeCloseTo(0, 1); expect(max.y + def.cogHeightM).toBeLessThan(1.8);
    expect(visual.wheels).toHaveLength(2); expect(visual.wheels[0]!.steer.position.z - visual.wheels[1]!.steer.position.z).toBeCloseTo(def.wheelbaseM, 6);
    for (const mesh of visual.meshes) for (const value of mesh.getVerticesData('normal')!) if (!Number.isFinite(value)) throw new Error(`Bad normal in ${mesh.name}`);
    expect(visual.meshes.length).toBeLessThan(30);
    visual.dispose(); expect([scene.meshes.length, scene.transformNodes.length, scene.materials.length]).toEqual([0, 0, 0]); scene.dispose();
  });
  it('leans into its bend by what balances it, never past what the tyres would hold', () => {
    expect(motorcycleLean(20, 0, def.wheelbaseM)).toBeCloseTo(0, 9);
    expect(motorcycleLean(20, .02, 1.5)).toBeCloseTo(Math.atan(400 * Math.tan(.02) / (1.5 * 9.80665)), 9);
    expect(motorcycleLean(60, .3, 1.5)).toBe(.78); expect(motorcycleLean(60, -.3, 1.5)).toBe(-.78);
    // Steering right (positive) lays the machine over to the right: the rider's head goes that way. Both ways of drawing it agree.
    const scene = makeScene(), state = createVehicleState(def); state.speedMps = 25; state.steeringAngleRad = .02;
    for (const visual of [createMotorcycleVisual(scene, def), createActorVisual(scene, def)]) {
      for (let i = 0; i < 120; i++) visual.update(state);
      const lean = visual.root.getChildTransformNodes(true).find(node => node.name === 'motorcycle-lean')!; lean.computeWorldMatrix(true);
      expect(Vector3.TransformCoordinates(new Vector3(0, 1.5, 0), lean.getWorldMatrix()).x).toBeGreaterThan(.4);
      visual.dispose();
    }
    scene.dispose();
  });
  it('stays upright in a full swerve one way and the other, slow or fast', async () => {
    const L = 3000, ground = { positions: new Float32Array([-L, 0, -L, L, 0, -L, -L, 0, L, L, 0, L]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
    for (const speed of [25, 64, 80]) for (const steer of [.15, .5, 1]) {
      const state = createVehicleState(def, { x: 0, y: def.cogHeightM, z: 0 }); state.speedMps = speed; state.gear = 5; for (const wheel of Object.values(state.wheels)) wheel.angularSpeedRad = speed / def.wheelRadiusM;
      const world = await PhysicsWorld.create(ground, null, state); let up = 1, most = 0;
      for (let i = 0; i < 400; i++) { world.step({ throttle: .3, brake: 0, steer: i < 40 ? 0 : i < 160 ? steer : i < 280 ? -steer : 0 }); const q = world.state.rotation!; up = Math.min(up, 1 - 2 * (q.x * q.x + q.z * q.z)); most = Math.max(most, Math.abs(world.state.lateralAccelerationMps2)); }
      expect(up, `${speed} m/s, steering ${steer}`).toBeGreaterThan(.97); expect(most).toBeGreaterThan(8); world.dispose();
    }
  });
  it('flashes its lamps in turn, keeps both lit with reduced motion, and shows them from any distance', () => {
    const scene = makeScene(), visual = createMotorcycleVisual(scene, def), glow = (name: string) => { const m = scene.materials.find(material => material.name.startsWith(name)) as unknown as { emissiveColor: { r: number; b: number } }; return m.emissiveColor; };
    visual.setEmergency!(true, 0, false); expect(glow('waypoint-blue').b).toBeGreaterThan(1); expect(glow('waypoint-red').r).toBe(0);
    visual.setEmergency!(true, .3, false); expect(glow('waypoint-blue').b).toBe(0); expect(glow('waypoint-red').r).toBeGreaterThan(1);
    visual.setEmergency!(true, .3, true); expect(glow('waypoint-blue').b).toBeGreaterThan(1); expect(glow('waypoint-red').r).toBeGreaterThan(1);
    visual.setEmergency!(false, 0, false); expect(glow('waypoint-blue').b + glow('waypoint-red').r).toBe(0);
    for (const id of ['police-motorcycle', 'police-sedan', 'traffic-van']) {
      const skin = createActorVisual(scene, getVehicleDefinition(id)).skin; skin.lampsOnly(true);
      expect(skin.mesh.isVisible, id).toBe(true); expect(skin.mesh.subMeshes[0]!.indexCount, id).toBeGreaterThan(0);
    }
    scene.dispose();
  });
});
