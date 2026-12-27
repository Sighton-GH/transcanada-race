import { afterEach, describe, expect, it, vi } from 'vitest';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { beyondDrawRange, DrawCandidates } from '../src/render/draw-candidates';

let engine: NullEngine;
afterEach(() => { engine.dispose(); });

function road() {
  engine = new NullEngine();
  const scene = new Scene(engine), root = new TransformNode('world', scene);
  const camera = new FreeCamera('eye', Vector3.Zero(), scene);
  camera.maxZ = 5000;
  const box = (z: number, x = 0) => {
    const mesh = MeshBuilder.CreateBox(`tile-${x}-${z}`, { size: 4 }, scene);
    mesh.parent = root;
    mesh.position.set(x, 0, z);
    mesh.freezeWorldMatrix();
    return mesh;
  };
  const active = () => {
    scene.render();
    const list = scene.getActiveMeshes();
    return list.data.slice(0, list.length).map(m => m.name);
  };
  return { scene, root, camera, box, active };
}

describe('G15/G16 main view of streamed geometry', () => {
  it('keeps the visible parts in order across camera turns and origin changes, with fewer engine checks', () => {
    const { scene, root, camera, box, active } = road();
    const fixed: Mesh[] = [];
    for (let i = 1; i <= 64; i++) for (const direction of [-1, 1]) {
      fixed.push(box(i * direction * 50));
      const short = box(i * direction * 50, 7);
      short.addLODLevel(550, null);
      fixed.push(short);
    }
    const behind = vi.spyOn(fixed[0]!, 'isReady'), distant = vi.spyOn(fixed.at(-1)!, 'isReady');
    for (const offset of [0, -2300, 900, -200]) {
      root.position.z = offset;
      root.computeWorldMatrix(true);
      for (const mesh of fixed) mesh.freezeWorldMatrix();
      for (const yaw of [0, Math.PI, .4, -1.5]) {
        camera.rotation.y = yaw;
        const expected = active();
        const candidates = new DrawCandidates(scene, root, []);
        behind.mockClear(); distant.mockClear();
        expect(active()).toEqual(expected);
        if (offset === 0 && yaw === 0) {
          // 64 down the middle plus 10 at the side. The eleventh is just beyond 550 m.
          expect(expected).toHaveLength(74);
          expect(scene.getActiveMeshCandidates().length).toBe(74);
          expect(behind).not.toHaveBeenCalled();
          expect(distant).not.toHaveBeenCalled();
        }
        candidates.dispose();
      }
    }
  });

  it('respects the warmup override, moving meshes, replacements and disabled clipping', () => {
    const { scene, root, box, active } = road();
    const warm = box(-50), moving = box(-100), gone = box(60), behind = box(-300);
    new DrawCandidates(scene, root, []);
    warm.alwaysSelectAsActiveMesh = true;
    expect(active()).toEqual([warm.name, gone.name]);
    gone.dispose();
    const added = box(120);
    moving.unfreezeWorldMatrix();
    moving.position.z = 100;
    warm.alwaysSelectAsActiveMesh = false;
    expect(active()).toEqual([moving.name, added.name]);
    scene.skipFrustumClipping = true;
    expect(active()).toEqual([warm.name, moving.name, behind.name, added.name]);
  });

  it('only rejects the simple null distance LOD and keeps the exact boundary', () => {
    const { scene, camera, box } = road();
    const mesh = box(200);
    mesh.addLODLevel(200, null);
    camera.computeWorldMatrix();
    expect(beyondDrawRange(mesh, camera)).toBe(false);
    camera.position.z = -1;
    camera.computeWorldMatrix();
    expect(mesh.getLOD(camera)).toBeNull();
    expect(beyondDrawRange(mesh, camera)).toBe(true);
    camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    expect(beyondDrawRange(mesh, camera)).toBe(false);
    camera.mode = Camera.PERSPECTIVE_CAMERA;
    mesh.useLODScreenCoverage = true;
    expect(beyondDrawRange(mesh, camera)).toBe(false);
    mesh.useLODScreenCoverage = false;
    const original = scene.customLODSelector, selection = mesh.onLODLevelSelection;
    scene.customLODSelector = () => mesh;
    expect(beyondDrawRange(mesh, camera)).toBe(false);
    scene.customLODSelector = original;
    mesh.onLODLevelSelection = () => {};
    expect(beyondDrawRange(mesh, camera)).toBe(false);
    mesh.onLODLevelSelection = selection;
    mesh.addLODLevel(100, box(90));
    expect(beyondDrawRange(mesh, camera)).toBe(false);
  });
});
