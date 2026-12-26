import { afterEach, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { createActorVisual } from '../src/render/actor-visual';
import { createVehicleState, getVehicleDefinition } from '../src/vehicles';

let engine: NullEngine;
afterEach(() => engine.dispose());

it('G15/G16 packs the traffic model once across arrivals and keeps independent draw ranges', () => {
  engine = new NullEngine();
  const scene = new Scene(engine), def = getVehicleDefinition('traffic-sedan');
  const near = createActorVisual(scene, def), order = near.skin.mesh.getIndices()!;
  expect(ArrayBuffer.isView(order)).toBe(true);
  const range = near.skin.mesh.subMeshes[0]!;
  const full = [range.indexStart, range.indexCount];
  for (let i = 0; i < 12; i++) {
    const car = createActorVisual(scene, def);
    car.skin.detail(0);
    expect(car.skin.mesh.getIndices()).toBe(order);
    expect(car.skin.mesh.subMeshes[0]!.indexCount).toBeLessThan(range.indexCount);
    expect([range.indexStart, range.indexCount]).toEqual(full);
    car.dispose();
  }
  near.dispose();
});

it('G15/G16 changes stripe and driver geometry locally and reuses the original order on return', () => {
  engine = new NullEngine();
  const scene = new Scene(engine), def = getVehicleDefinition('atlas-v16');
  const a = createActorVisual(scene, def), b = createActorVisual(scene, def);
  const order = a.skin.mesh.getIndices()!, snapshot = order.slice();
  const state = createVehicleState(def);
  state.cosmetics.stripe = true;
  a.update(state);
  expect(a.skin.mesh.getTotalIndices()).toBeGreaterThan(order.length);
  state.cosmetics.stripe = false;
  a.update(state);
  expect(a.skin.mesh.getIndices()).toBe(order);
  a.skin.crew(false);
  expect(a.skin.mesh.getTotalIndices()).toBeLessThan(order.length);
  a.skin.crew(true);
  expect(a.skin.mesh.getIndices()).toBe(order);
  a.dispose();
  expect(b.skin.mesh.getIndices()).toBe(order);
  expect(order).toEqual(snapshot);
  b.dispose();
});
