import { describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { ActorDetail, SHADOW_FAR_M, SHADOW_NEAR_M, SMALL_PARTS_M, TRIM_PARTS_M } from '../src/render/actor-detail';
import { createCarVisual } from '../src/render/car';
import { getVehicleDefinition } from '../src/vehicles';

function rig() {
  const engine = new NullEngine(), scene = new Scene(engine), box = (name: string, size: number) => MeshBuilder.CreateBox(name, { size }, scene);
  const body = box('sculpted-body', 2), tyre = box('tyre', .7), rim = box('rim', .46), caliper = box('caliper', .1);
  const casters = new Set<Mesh>(), shadow = { addShadowCaster: vi.fn((m: Mesh) => casters.add(m)), removeShadowCaster: vi.fn((m: Mesh) => casters.delete(m)) };
  return { engine, body, tyre, rim, caliper, casters, shadow, detail: new ActorDetail([body, tyre, rim, caliper]) };
}
describe('draw detail of other cars', () => {
  it('always draws the body and tyres and leaves small parts out with distance', () => {
    const r = rig(), shown = () => [r.body, r.tyre, r.rim, r.caliper].map(m => m.isVisible);
    r.detail.update(5, 5, r.shadow); expect(shown()).toEqual([true, true, true, true]);
    r.detail.update(SMALL_PARTS_M * 1.5, 5, r.shadow); expect(shown()).toEqual([true, true, true, false]);
    r.detail.update(TRIM_PARTS_M * 1.5, 5, r.shadow); expect(shown()).toEqual([true, true, false, false]);
    r.detail.update(5, 5, r.shadow); expect(shown()).toEqual([true, true, true, true]);
    r.engine.dispose();
  });
  it('does not flicker at a limit', () => {
    const r = rig(); r.detail.update(SMALL_PARTS_M - 1, 5, r.shadow); r.detail.update(SMALL_PARTS_M + 1, 5, r.shadow); expect(r.caliper.isVisible).toBe(true);
    r.engine.dispose();
  });
  it('casts whole shadows close by, the body only further off, and none far away', () => {
    const r = rig();
    r.detail.update(5, 5, r.shadow); expect([...r.casters]).toEqual([r.body, r.tyre]);
    r.detail.update(5, 6, r.shadow); expect(r.shadow.addShadowCaster).toHaveBeenCalledTimes(2);
    r.detail.update(5, SHADOW_NEAR_M * 1.5, r.shadow); expect([...r.casters]).toEqual([r.body]);
    r.detail.update(5, SHADOW_FAR_M * 1.5, r.shadow); expect(r.casters.size).toBe(0);
    r.detail.update(5, 5, r.shadow); r.detail.stopCasting(r.shadow); expect(r.casters.size).toBe(0);
    r.engine.dispose();
  });
  it('sizes the parts of a real rival car: body and four tyres stay at any distance', () => {
    const engine = new NullEngine(), scene = new Scene(engine), car = createCarVisual(scene, getVehicleDefinition('longbow-gt'), false), detail = new ActorDetail(car.meshes);
    detail.update(400, 400, null); const names = car.meshes.filter(m => m.isVisible).map(m => m.name);
    expect(names).toContain('sculpted-body'); expect(names).toContain('swept-glazing'); expect(names.filter(n => n === 'rounded-performance-tyre')).toHaveLength(4);
    expect(names.length).toBeLessThan(car.meshes.length * .7);
    engine.dispose();
  });
});
