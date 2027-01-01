/** What the water mirrors (src/render/water-picture.ts): which shores it draws, and when. */
import { afterEach, describe, expect, it } from 'vitest';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import type { WaterLevels } from '../src/render/water-levels';
import { WaterPicture } from '../src/render/water-picture';

const scenes: Scene[] = [];
afterEach(() => { for (const scene of scenes.splice(0)) { const engine = scene.getEngine(); scene.dispose(); engine.dispose(); } });

/** A shore 60 m ahead of the eye, a car, and water `level` metres up (none: null). */
function by(level: number | null, detail: number) {
  const scene = new Scene(new NullEngine()), root = new TransformNode('world', scene), eye = new FreeCamera('eye', new Vector3(0, 10, 0), scene); scenes.push(scene);
  eye.setTarget(new Vector3(0, 10, 60));
  for (const [name, z] of [['streamed-terrain-1', 60], ['car', 40]] as const) { const box = CreateBox(name, { size: 8 }, scene); box.position.set(0, 8, z); box.parent = root; box.computeWorldMatrix(true); }
  const far = new RenderTargetTexture('far', { width: 320, height: 180 }, scene), picture = new WaterPicture(scene, root, { look: () => level } as unknown as WaterLevels);
  picture.setQuality(detail, far);
  const drawn = () => { scene.onBeforeRenderObservable.notifyObservers(scene); const own = scene.customRenderTargets.find(t => t.name === 'water-picture'); if (!own) return null; scene.setTransformMatrix(own.activeCamera!.getViewMatrix(true), own.activeCamera!.getProjectionMatrix(true)); return own.getCustomRenderList!(0, null, 0)!.map(mesh => mesh?.name); };
  return { scene, picture, drawn };
}

describe('what water mirrors', () => {
  it('draws the shores only from High up and only with water in view, and never the cars', () => {
    expect(by(0, 3).drawn()).toEqual(['streamed-terrain-1']);
    expect(by(null, 3).drawn()).toEqual([]);
    expect(by(0, 2).drawn()).toEqual([]);
    expect(by(0, 1).drawn()).toBeNull();
  });
  it('rehearses the shores while the drive is made ready, so that the first lake stops nothing', () => {
    const { picture, drawn } = by(null, 3);
    picture.rehearsing = true; expect(drawn()).toEqual(['streamed-terrain-1']);
    picture.rehearsing = false; expect(drawn()).toEqual([]);
  });
  it('leaves nothing behind when the level goes down or the game is put away', () => {
    const { scene, picture } = by(0, 3), named = () => scene.textures.filter(t => t.name === 'water-picture').length + scene.layers.length;
    expect(named()).toBeGreaterThan(0); picture.setQuality(0, null); expect(named()).toBe(0); expect(scene.customRenderTargets).toHaveLength(0); picture.dispose();
  });
});

it('reuses one steady reflection on Extreme but refreshes a turning or fast camera immediately',()=>{
  const {scene,drawn}=by(0,5);
  const target=scene.customRenderTargets.find(t=>t.name==='water-picture')!;
  const eye=scene.activeCamera as FreeCamera;
  eye.getViewMatrix(true);
  drawn();expect(target._shouldRender()).toBe(true);
  drawn();expect(target._shouldRender()).toBe(false);
  drawn();expect(target._shouldRender()).toBe(true);
  eye.position.x+=2;eye.getViewMatrix(true);
  drawn();expect(target._shouldRender()).toBe(true);
  eye.setTarget(new Vector3(30,10,60));eye.getViewMatrix(true);
  drawn();expect(target._shouldRender()).toBe(true);
});

it('includes a newly streamed shore in the next reflection, even before the periodic near-list refresh',async()=>{
  const {scene,drawn}=by(0,3);
  expect(drawn()).toEqual(['streamed-terrain-1']);
  const mesh=CreateBox('streamed-structure-new',{size:8},scene);mesh.position.set(0,8,85);mesh.computeWorldMatrix(true);
  // Babylon publishes the mesh-added notification on a later task.
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(drawn()).toContain(mesh.name);
  const target=scene.customRenderTargets.find(t=>t.name==='water-picture')!;
  expect(target._shouldRender()).toBe(true);
});

it('rebuilds its near-shore list immediately after the main camera relocates',async()=>{
  const {scene,drawn}=by(0,3);
  const far=CreateBox('streamed-terrain-remote',{size:8},scene);far.position.set(4000,8,60);far.computeWorldMatrix(true);
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(drawn()).toEqual(['streamed-terrain-1']);
  const eye=scene.activeCamera as FreeCamera;eye.position.set(4000,10,0);eye.setTarget(new Vector3(4000,10,60));eye.getViewMatrix(true);
  expect(drawn()).toEqual([far.name]);
});

it('reflects normal streamed building facades but excludes the expensive detail layer',async()=>{
  const {scene,drawn}=by(0,3);
  for(const [name,z] of [['streamed-building-tile17-brick',75],['streamed-building-detail-tile17-brick',90]] as const){
    const mesh=CreateBox(name,{size:8},scene);mesh.position.set(0,8,z);mesh.computeWorldMatrix(true);
  }
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(drawn()).toContain('streamed-building-tile17-brick');
  expect(drawn()).not.toContain('streamed-building-detail-tile17-brick');
});

it('includes a nearby staged surface as soon as it becomes visible',async()=>{
  const {scene,drawn}=by(0,3);
  const mesh=CreateBox('streamed-terrain-staged',{size:8},scene);mesh.position.set(0,8,85);mesh.computeWorldMatrix(true);mesh.setEnabled(false);
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(drawn()).not.toContain(mesh.name);
  mesh.setEnabled(true);
  expect(drawn()).toContain(mesh.name);
  mesh.setEnabled(false);
  expect(drawn()).not.toContain(mesh.name);
});
