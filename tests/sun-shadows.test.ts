import { describe, expect, it, vi } from 'vitest';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { CascadedShadowGenerator } from '@babylonjs/core/Lights/Shadows/cascadedShadowGenerator';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { drawSliceBySlice, reachesSlice, SceneryCasters } from '../src/render/look/sun-shadows';

/** A stand-in with the parts of Babylon's cascaded shadows that the lists are made from. */
function slices(centers: readonly Vector3[], halfM: readonly number[]) {
  const sun = new Vector3(.4, -.7, .3).normalize();
  const views = centers.map((c, i) => Matrix.LookAtLH(c.subtract(sun.scale(halfM[i]!)), c, Vector3.Up()));
  type List = (slice: number, all: AbstractMesh[] | null, count: number) => AbstractMesh[] | null;
  const heard: (AbstractMesh[] | null)[] = [], all: AbstractMesh[] = [];
  const map = { getCustomRenderList: null as List | null, isReadyForRendering() { heard.push(this.getCustomRenderList!(0, all, all.length)); return true; } };
  const g = { getShadowMap: () => map, getCascadeViewMatrix: (i: number) => views[i], getCascadeMinExtents: (i: number) => new Vector3(-halfM[i]!, -halfM[i]!, 0), getCascadeMaxExtents: (i: number) => new Vector3(halfM[i]!, halfM[i]!, 2 * halfM[i]!) };
  drawSliceBySlice(g as unknown as CascadedShadowGenerator);
  return { sun, map, all, heard, views };
}
const ball = (x: number, y: number, z: number, radiusWorld = 2, extra: object = {}) => ({ hasThinInstances: false, alwaysSelectAsActiveMesh: false, infiniteDistance: false, isVisible: true, isEnabled: () => true, computeWorldMatrix: () => null, getBoundingInfo: () => ({ boundingSphere: { centerWorld: new Vector3(x, y, z), radiusWorld } }), ...extra }) as unknown as AbstractMesh;

describe('the sun\'s shadows, slice by slice (G22)', () => {
  it('draws a thing only in the slices its shadow can fall into', () => {
    const { sun, map, all } = slices([new Vector3(0, 0, 10), new Vector3(0, 0, 200)], [15, 120]);
    const near = ball(0, 0, 10), far = ball(0, 0, 260), both = ball(0, 0, 95, 80);
    // High above, on the sun's side: outside the slice, but its shadow falls into it.
    const overhead = new Vector3(0, 0, 10).subtract(sun.scale(300)), bridge = ball(overhead.x, overhead.y, overhead.z);
    all.push(near, far, both, bridge);
    expect(map.getCustomRenderList!(0, all, all.length)).toEqual([near, both, bridge]);
    expect(map.getCustomRenderList!(1, all, all.length)).toContain(far);
    expect(map.getCustomRenderList!(1, all, all.length)).not.toContain(near);
  });
  it('never leaves out a ball any point of which lies in the slice', () => {
    const { views } = slices([new Vector3(30, 5, 40)], [50]), low = new Vector3(-50, -50, 0), high = new Vector3(50, 50, 100);
    let inside = 0;
    for (let i = 0; i < 4000; i++) {
      const p = (k: number, span: number) => (((i * 2654435761 + k * 40503) >>> 0) % 10007 / 10007 - .5) * span;
      const centerWorld = new Vector3(30 + p(1, 260), 5 + p(2, 260), 40 + p(7, 260)), radiusWorld = 1 + i % 9;
      const v = Vector3.TransformCoordinates(centerWorld, views[0]!), gap = Math.max(Math.abs(v.x) - 50, Math.abs(v.y) - 50);
      if (gap > radiusWorld || v.z - radiusWorld > 100) continue;
      inside++; expect(reachesSlice({ centerWorld, radiusWorld }, views[0]!.m, low, high)).toBe(true);
    }
    expect(inside).toBeGreaterThan(300);
  });
  it('keeps the trees in every slice, and hears of everything while it gets ready', () => {
    const { map, all, heard } = slices([new Vector3(0, 0, 0)], [10]);
    const trees = ball(900, 0, 900, 1, { hasThinInstances: true }), away = ball(500, 0, 500);
    all.push(trees, away);
    expect(map.getCustomRenderList!(0, all, 2)).toEqual([trees]);
    // null: the engine then takes its own whole list.
    expect(map.isReadyForRendering()).toBe(true); expect(heard).toEqual([null]);
    expect(map.getCustomRenderList!(0, all, 2)).toEqual([trees]);
  });
});


it('keeps a failed scenery caster retirement retryable until its generator actually removes it', () => {
  const casters = new SceneryCasters(), mesh = ball(0, 0, 0), active = new Set<AbstractMesh>();
  let fail = true;
  const add = vi.fn((own: AbstractMesh) => active.add(own));
  const remove = vi.fn((own: AbstractMesh) => { if (fail) { fail = false; throw new Error('shadow caster removal failed'); } active.delete(own); });
  casters.use({ addShadowCaster: add, removeShadowCaster: remove } as unknown as NonNullable<Parameters<SceneryCasters['use']>[0]>);
  casters.add(mesh); casters.update(Vector3.Zero(), 100, 3);
  expect(casters.count).toBe(1); expect(active.has(mesh)).toBe(true);
  expect(() => casters.remove(mesh)).toThrow('shadow caster removal failed');
  expect(casters.count).toBe(1); expect(active.has(mesh)).toBe(true);
  casters.remove(mesh); expect(casters.count).toBe(0); expect(active.has(mesh)).toBe(false);
  casters.remove(mesh); casters.update(Vector3.Zero(), 100, 3);
  expect(remove).toHaveBeenCalledTimes(2); expect(add).toHaveBeenCalledOnce();
});
