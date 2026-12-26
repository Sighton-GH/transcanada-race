import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { createActorVisual } from '../src/render/actor-visual';
import { createCarVisual } from '../src/render/car';
import { buildHelicopter, HelicopterVisual } from '../src/render/helicopter';
import { roadModelOf, roadModels } from '../src/render/road-models';
import { createRoadVehicleVisual } from '../src/render/road-vehicles';
import { lettering } from '../src/render/line-letters';
import { headlampBeam, lampPlaces, lightsOf } from '../src/render/vehicle-lights';
import { createVehicleState, getVehicleDefinition, NPC_VEHICLES, VEHICLES, WHEEL_IDS } from '../src/vehicles';
import { fightingFaces, type Face } from './support/fighting-faces';

// Parts keep their own names here, so that a finding says which they are.
vi.mock('../src/render/mesh-geometry', async original => ({ ...await original<object>(), batchRigMeshes() {} }));
// G06, G11, G22: every kind of ordinary vehicle, police car and lamp as drawn.
const engines: NullEngine[] = []; afterEach(() => { for (const engine of engines.splice(0)) engine.dispose(); });
const makeScene = () => { const engine = new NullEngine(); engines.push(engine); return new Scene(engine); };
const KINDS = NPC_VEHICLES.flatMap(def => (def.bodyStyle === 'motorcycle' ? [{ id: 'motorcycle', heightM: 1.75 }] : roadModels(def)).map((model, index) => ({ name: `${def.id} ${model.id}`, def, model, index })));
function* facesOf(meshes: readonly Mesh[]): Generator<Face & { normals: readonly Vector3[] }> {
  for (const mesh of meshes) {
    if (!mesh.isEnabled()) continue;
    const matrix = mesh.computeWorldMatrix(true), at = mesh.getVerticesData('position')!, n = mesh.getVerticesData('normal')!, order = mesh.getIndices()!, material = mesh.material!;
    for (let i = 0; i < order.length; i += 3) {
      const corners = [0, 1, 2].map(k => { const v = Vector3.TransformCoordinates(Vector3.FromArray(at, order[i + k]! * 3), matrix); return [v.x, v.y, v.z] as const; });
      yield { corners, look: material.name, name: mesh.name, bothSides: !material.backFaceCulling, normals: [0, 1, 2].map(k => Vector3.TransformNormal(Vector3.FromArray(n, order[i + k]! * 3), matrix)) };
    }
  }
}
const fights = (meshes: readonly Mesh[]) => {
  const found = new Map<string, { area: number; at: string }>();
  for (const f of fightingFaces(facesOf(meshes), { nearM: .0008, leastM2: .00004, cellM: .12 })) { const key = [...f.names].sort().join(' | '), known = found.get(key); found.set(key, { area: (known?.area ?? 0) + f.areaM2, at: known?.at ?? f.at.map(x => x.toFixed(2)).join() }); }
  return [...found].map(([names, { area, at }]) => `${names}: ${(area * 1e4).toFixed(1)} cm2 at ${at}`);
};

describe('ordinary vehicles', () => {
  it.each(KINDS)('$name stands on its wheels within the size it collides with, and no surface flickers through another', ({ def, model, index }) => {
    for (const level of [5, 0]) {
      const scene = makeScene(), visual = createRoadVehicleVisual(scene, def, index, level), min = new Vector3(Infinity, Infinity, Infinity), max = min.scale(-1);
      visual.update(createVehicleState(def));
      for (const face of facesOf(visual.meshes)) for (const [x, y, z] of face.corners) { if (![x, y, z].every(Number.isFinite)) throw new Error(`Bad corner in ${face.name}`); min.minimizeInPlaceFromFloats(x, y, z); max.maximizeInPlaceFromFloats(x, y, z); }
      expect(max.z - min.z).toBeLessThan(def.lengthM + .25); expect(max.z - min.z).toBeGreaterThan(def.lengthM * .93); expect(max.x - min.x).toBeLessThan(def.widthM * 1.35 + .1);
      expect(min.y + def.cogHeightM).toBeGreaterThan(-.02); expect(max.y + def.cogHeightM).toBeLessThan(model.heightM + (def.emergencyRole ? .4 : .5));
      expect(fights(visual.meshes), `level ${level}`).toEqual([]);
      visual.dispose(); expect([scene.meshes.length, scene.transformNodes.length, scene.materials.length]).toEqual([0, 0, 0]);
    }
  });
  it.each(KINDS)('$name shows its faces outwards, somebody at the wheel, and lamps at both ends', ({ def, index }) => {
    const scene = makeScene(), visual = createRoadVehicleVisual(scene, def, index); let wrong = 0, all = 0; const bad = new Set<string>();
    for (const { corners, normals, name } of facesOf(visual.meshes)) {
      const [a, b, c] = corners.map(p => new Vector3(...p)) as [Vector3, Vector3, Vector3], face = Vector3.Cross(c.subtract(a), b.subtract(a)); if (face.length() < 1e-7) continue;
      all++; if (Vector3.Dot(face.normalize(), normals[0]!.add(normals[1]!).add(normals[2]!)) < -.05) { wrong++; bad.add(name); }
    }
    expect(wrong / all, [...bad].join()).toBeLessThan(.005);
    const finishes = new Set(visual.meshes.map(mesh => mesh.material!.name.replace(/-\d+$/, '')));
    if (def.bodyStyle === 'motorcycle') for (const name of ['rider-jacket', 'rider-helmet', 'headlight', 'road-tail-lights']) expect(finishes, name).toContain(name);
    else for (const name of ['road-helmet', 'road-visor', 'jacket', 'glass', 'headlight', 'brake-light', 'signal', 'signal-left', 'plate']) expect(finishes, name).toContain(name);
    scene.dispose();
  });
  it('draws the same vehicle for the same name every time, all kinds in about their shares, and other names differently', () => {
    for (const def of NPC_VEHICLES) {
      if (def.bodyStyle === 'motorcycle') continue;
      const models = roadModels(def), seen = models.map(() => 0); for (let i = 0; i < 4000; i++) { const pick = roadModelOf(def, `traffic-${i}`); expect(pick).toBe(roadModelOf(def, `traffic-${i}`)); seen[pick]!++; }
      const sum = models.reduce((total, model) => total + model.share, 0); models.forEach((model, i) => expect(Math.abs(seen[i]! / 4000 - model.share / sum), `${def.id} ${model.id}`).toBeLessThan(.04));
    }
    expect(new Set(KINDS.filter(kind => !kind.def.emergencyRole).map(kind => kind.model.id)).size).toBeGreaterThanOrEqual(16);
  });
  it('costs no more than before at the lowest levels, and far away at every level', () => {
    // Triangles of the vehicles these replaced: 2194 to 2314 each, 12332 for the motorcycle.
    for (const { def, index, name } of KINDS) {
      const scene = makeScene(), low = createActorVisual(scene, def, 0, index), high = createActorVisual(scene, def, 5, index), count = (mesh: Mesh) => mesh.subMeshes[0]!.indexCount / 3;
      const before = def.bodyStyle === 'motorcycle' ? 12332 : 2350; expect(count(low.skin.mesh), name).toBeLessThan(before * 1.1); expect(low.meshes, name).toHaveLength(1);
      if (def.bodyStyle !== 'motorcycle') { high.skin.detail(0); expect(count(high.skin.mesh), name).toBeLessThan(before * 1.1); expect(high.meshes.filter(mesh => mesh.isVisible), name).toHaveLength(1); }
      scene.dispose();
    }
  });
  it('turns every wheel, a trailer\'s too, with the corner it follows', () => {
    const scene = makeScene(), def = getVehicleDefinition('traffic-truck'), semi = roadModels(def).findIndex(model => model.id === 'semi-box'), visual = createActorVisual(scene, def, 5, semi), state = createVehicleState(def);
    state.steeringAngleRad = .2; WHEEL_IDS.forEach((id, i) => { state.wheels[id].angleRad = i + 1; }); visual.update(state);
    expect(visual.wheels).toHaveLength(10); visual.wheels.forEach((wheel, i) => { expect(wheel.spin.rotation.x).toBe((wheel.as ?? i) + 1); expect(wheel.steer.rotation.y).toBe(wheel.front ? .2 : 0); });
  });
});

describe('racing cars', () => {
  const context = new Proxy({}, { get: () => () => undefined, set: () => true });
  beforeEach(() => { vi.stubGlobal('OffscreenCanvas', class { constructor(readonly width: number, readonly height: number) {} getContext() { return context; } }); }); afterEach(() => { vi.unstubAllGlobals(); });
  it.each(VEHICLES.map(def => def.id))('%s has no surface that flickers through another', id => {
    for (const [detailed, level] of [[true, 5], [false, 5], [false, 0]] as const) {
      const scene = makeScene(); const visual = createCarVisual(scene, getVehicleDefinition(id), detailed, level);
      expect(fights(visual.meshes), `${detailed} ${level}`).toEqual([]); scene.dispose();
    }
  });
});

describe('helicopter', () => {
  const flight = { id: 'h', position: { x: 0, y: 40, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, heading: .4, bankRad: .1, rotorAngleRad: 2, rotorSpeedRadS: 40, phase: 'tracking', searchlight: true, lineOfSight: true } as unknown as Parameters<HelicopterVisual['update']>[0];
  it('shows its light cone only in the dark, and no surface flickers through another', () => {
    const scene = makeScene(), built = buildHelicopter(scene); expect(fights(built.meshes)).toEqual([]); built.root.dispose(false); for (const material of built.materials) material.dispose();
    // The shared colours of every car stay with the scene.
    new HelicopterVisual(scene).dispose(); const materials = scene.materials.length, visual = new HelicopterVisual(scene), beam = scene.meshes.find(mesh => mesh.name === 'searchlight-volume')!, light = scene.lights[0]!, from = { x: 0, y: 0, z: 0 }, target = { x: 20, y: 0, z: 30 };
    visual.update(flight, from, target, 1); expect(beam.isEnabled()).toBe(true); expect(light.intensity).toBeGreaterThan(4);
    visual.update(flight, from, target, 0); expect(beam.isEnabled()).toBe(false); expect(light.intensity).toBe(0);
    visual.update({ ...flight, lineOfSight: false }, from, target, 1); expect(beam.isEnabled()).toBe(false);
    expect(visual.meshes.length).toBe(1); visual.dispose(); expect(scene.meshes.length + scene.lights.length).toBe(0); expect(scene.materials.length).toBe(materials);
  });
});

describe('lamps', () => {
  it('burn from dusk to dawn, in tunnels and in thick weather, and signals flash on the side that turns', () => {
    const clear = { sunHeight: .6, fog: 0, precipitation: 0, tunnel: false };
    expect(headlampBeam(clear)).toBe(0); expect(headlampBeam({ ...clear, sunHeight: -.1 })).toBe(1); expect(headlampBeam({ ...clear, tunnel: true })).toBe(1); expect(headlampBeam({ ...clear, fog: .6 })).toBe(1);
    expect(lightsOf({ destroyed: false }, 1, .1, 'left')).toEqual({ beam: 1, left: true, right: false }); expect(lightsOf({ destroyed: false }, 1, .5, 'left').left).toBe(false); expect(lightsOf({ destroyed: true }, 1, .1)).toEqual({ beam: 0, left: true, right: true });
  });
  it('have their places inside every vehicle, head lamps in front and tail lamps behind', () => {
    for (const def of [...VEHICLES, ...NPC_VEHICLES]) { const { head, tail } = lampPlaces(def); for (const lamp of head) { expect(lamp.z).toBeGreaterThan(def.lengthM * .3); expect(Math.abs(lamp.x)).toBeLessThan(def.widthM / 2); } for (const lamp of tail) expect(lamp.z).toBeLessThan(-def.lengthM * .4); }
  });
  it('go dim and then out, crack the screen and dull the paint as one end is crushed', () => {
    const scene = makeScene(), def = getVehicleDefinition('traffic-sedan'), visual = createRoadVehicleVisual(scene, def), glow = () => (scene.materials.find(material => material.name.startsWith('headlight')) as PBRMaterial).emissiveColor.r, state = createVehicleState(def);
    visual.setLights!({ beam: 1, left: false, right: false }); visual.update(state); const whole = glow(), shine = visual.paint.clearCoat.intensity;
    state.damage.body = .9; state.damage.wheels.frontLeft = state.damage.wheels.frontRight = .9; visual.update(state); expect(glow()).toBeLessThan(whole * .1); expect(visual.paint.clearCoat.intensity).toBeLessThan(shine * .6);
    const actor = createActorVisual(scene, def); actor.update(state); expect(actor.meshes.some(mesh => mesh.name === 'cracked-front-screen')).toBe(true); expect(actor.meshes.some(mesh => mesh.name === 'cracked-rear-screen')).toBe(false);
  });
});

describe('a crushed end', () => {
  const wreck = (id: string) => { const state = createVehicleState(id); state.damage.body = .85; state.damage.wheels.frontLeft = state.damage.wheels.frontRight = .85; return state; };
  it('hangs a bent bumper, its scrapes and the bare place behind it only on the end that was hit', () => {
    const scene = makeScene();
    for (const def of VEHICLES) for (const visual of [createCarVisual(scene, def, false), createActorVisual(scene, def)]) {
      const torn = () => visual.meshes.filter(mesh => mesh.name.startsWith('torn-') && mesh.isEnabled(true)).map(mesh => mesh.name).sort();
      visual.update(createVehicleState(def.id)); expect(torn()).toEqual([]);
      visual.update(wreck(def.id)); expect(torn(), def.id).toEqual(['torn-front-bumper', 'torn-front-gap', 'torn-front-scrape']);
      // Bent, not a straight bar: along its middle it swings well forward and back, beyond the car's own curve on the other side.
      const at = visual.meshes.find(mesh => mesh.name === 'torn-front-bumper')!.getVerticesData('position')!, row = at.length / 3 / 5, z = (i: number) => at[(row * 2 + i) * 3 + 2]!;
      expect(Math.max(...Array.from({ length: Math.floor(row / 2) }, (_, i) => Math.abs(z(i) - z(row - 1 - i)))), def.id).toBeGreaterThan(.04);
      visual.update(createVehicleState(def.id)); expect(torn()).toEqual([]); visual.dispose();
    }
  });
  it('keeps the front tyres behind the wings, however hard the hit', () => {
    for (const def of VEHICLES) {
      const scene = makeScene(), visual = createCarVisual(scene, def, false), state = wreck(def.id); state.damage.body = 1; state.damage.wheels.frontLeft = state.damage.wheels.frontRight = 1; visual.update(state);
      const body = visual.meshes.find(mesh => mesh.name === 'sculpted-body')!.getVerticesData('position')!, axle = def.wheelbaseM * (1 - def.frontWeightFraction), wheel = visual.wheels.find(w => w.front)!.steer.position;
      let nose = -Infinity; for (let i = 0; i < body.length; i += 3) if (Math.abs(Math.abs(body[i]!) - def.trackM / 2) < .08 && Math.abs(body[i + 1]! - wheel.y) < .12) nose = Math.max(nose, body[i + 2]!);
      expect(nose, def.id).toBeGreaterThan(axle + def.wheelRadiusM); visual.dispose();
    }
  });
});

it('writes plates and names with letters of its own', () => { for (const word of ['WAYPOINT', 'ATLAS 16', 'BIRCH AND SONS']) { const { quads, width } = lettering(word, .1); expect(quads.length).toBeGreaterThan(word.length); expect(width).toBeGreaterThan(.3); for (const quad of quads) for (const [x, y] of quad) { expect(x).toBeGreaterThan(-.03); expect(x).toBeLessThan(width + .05); expect(y).toBeGreaterThan(-.02); expect(y).toBeLessThan(.12); } } });
