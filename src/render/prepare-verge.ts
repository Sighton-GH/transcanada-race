import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { BLADE_LEVELS, type Verge } from './look/verge';

/** Decks and galleries can leave no verge within the starting camera's reach.
 * Exercise the blade vertex layout in the discarded cockpit and mirror passes.
 * Identical corners keep the triangle degenerate even after the wind transform. */
export function prepareVerge(scene: Scene, verge: Pick<Verge,'bladeMaterial'>, detail: number): Mesh | null {
  if (!BLADE_LEVELS[detail]?.reachM) return null;
  if (scene.meshes.some(m => m.material === verge.bladeMaterial && m.hasThinInstances && m.isVisible && m.isEnabled())) return null;
  const mesh = new Mesh('warm-verge-blades', scene);
  mesh.material = verge.bladeMaterial;
  mesh.receiveShadows = true;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.setVerticesData('position', new Float32Array(9), false, 3);
  mesh.setVerticesData('bladeAt', new Float32Array(12), false, 4);
  mesh.setIndices([0, 1, 2]);
  mesh.thinInstanceSetBuffer('matrix', new Float32Array(Matrix.Identity().asArray()), 16, true);
  for (const key of ['treeSpot','treeLook','treeTone']) mesh.thinInstanceSetBuffer(key, new Float32Array(4), 4, true);
  return mesh;
}
