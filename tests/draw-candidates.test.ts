import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { DrawCandidates, type DrawPlace } from '../src/render/draw-candidates';

const engines: NullEngine[] = [];
afterEach(() => { for (const engine of engines.splice(0)) engine.dispose(); });

/** A road with a stop every 5 km, loose meshes near the camera, and some of everything switched off. */
function roadScene() {
  const engine = new NullEngine(); engines.push(engine);
  const scene = new Scene(engine), root = new TransformNode('root', scene), camera = new FreeCamera('camera', Vector3.Zero(), scene), places: DrawPlace[] = [];
  camera.maxZ = 4000;
  for (let stop = 0; stop < 40; stop++) {
    const x = stop * 5000, meshes = [0, 1, 2].map(i => { const box = MeshBuilder.CreateBox(`stop-${stop}-${i}`, { size: 5 }, scene); box.parent = root; box.position.set(x + i * 20, 0, 0); return box; });
    places.push({ x, z: 0, radiusM: 60, meshes });
  }
  let seed = 7;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 200; i++) {
    const box = MeshBuilder.CreateBox(`loose-${i}`, { size: 2 }, scene);
    box.parent = root; box.position.set(random() * 6000 - 3000, 0, random() * 6000 - 3000);
    if (i % 5 === 0) box.isVisible = false;
    if (i % 7 === 0) box.setEnabled(false);
    if (i % 11 === 0) box.visibility = 0;
    if (i % 13 === 0) box.layerMask = 0x10000000;
  }
  const active = () => { scene.render(); return scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length).map(mesh => mesh.name); };
  return { scene, root, camera, places, active, random };
}

describe('G16/G22 the meshes checked before each frame', () => {
  it('draws exactly what Babylon would draw, in the same order, wherever the camera is', () => {
    const { scene, root, camera, places, active, random } = roadScene();
    let drawn = 0;
    for (let i = 0; i < 60; i++) {
      // The floating origin moves the world under the camera; the stops are given in route metres.
      const origin = i % 3 === 0 ? 0 : Math.round(random() * 200) * 1000;
      root.position.set(-origin, 0, 0);
      camera.position.set((i % 2 ? random() * 200_000 : random() * 8000 - 4000) - origin, 3, random() * 200 - 100);
      camera.rotation.set(0, random() * Math.PI * 2, 0);
      const babylon = active(), candidates = new DrawCandidates(scene, root, places), ours = active();
      candidates.dispose();
      expect(ours).toEqual(babylon);
      drawn += ours.length;
    }
    expect(drawn).toBeGreaterThan(60);
  });
  it('hands over far fewer meshes than the scene holds, and all of them again after dispose', () => {
    const { scene, root, places } = roadScene(), all = scene.getActiveMeshCandidates().length;
    scene.render();
    const candidates = new DrawCandidates(scene, root, places), few = scene.getActiveMeshCandidates();
    const names = few.data.slice(0, few.length).map(mesh => mesh.name);
    expect(few.length).toBeLessThan(all / 2);
    expect(names).toContain('stop-0-0');
    expect(names).not.toContain('stop-39-0');
    expect(names).not.toContain('loose-0');
    candidates.dispose();
    expect(scene.getActiveMeshCandidates().length).toBe(all);
  });
  it('gives the list back when the world it belongs to is disposed', () => {
    const { scene, root, places } = roadScene(), all = scene.getActiveMeshCandidates().length;
    new DrawCandidates(scene, root, places);
    expect(scene.getActiveMeshCandidates().length).toBeLessThan(all);
    root.dispose(true);
    expect(scene.getActiveMeshCandidates()).toHaveLength(scene.meshes.length);
  });
  it('brings a stop back before the camera can see it', () => {
    const { scene, root, camera, places } = roadScene();
    new DrawCandidates(scene, root, places);
    const has = () => { scene.render(); const list = scene.getActiveMeshCandidates(); return list.data.slice(0, list.length).some(mesh => mesh.name === 'stop-20-0'); };
    expect(has()).toBe(false);
    camera.position.x = 100_000 - camera.maxZ * 2;
    expect(has()).toBe(true);
    camera.position.x = 0;
    expect(has()).toBe(false);
  });
});
