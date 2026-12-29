import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { BLADE_LEVELS, VERGE_LEVELS, type Verge } from './look/verge';

/** Decks and galleries can leave no verge within the starting camera's reach.
 * Exercise the blade vertex layout in the discarded cockpit pass. Mirrors draw no blades (look/mirror-grass.ts).
 * Identical corners keep the triangle degenerate even after the wind transform. */
export function prepareVerge(scene: Scene, verge: Pick<Verge,'bladeMaterial'>, detail: number): Mesh | null {
  if (!BLADE_LEVELS[detail]?.reachM) return null;
  if (scene.meshes.some(m => m.material === verge.bladeMaterial && m.hasThinInstances && m.isVisible && m.isEnabled())) return null;
  const mesh = new Mesh('warm-verge-blades', scene);
  mesh.material = verge.bladeMaterial;
  mesh.metadata = { notInMirrors: true };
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

/** The grass cards further out, with the buffers of `Verge.plant`. They stand beyond the blades, so a drive can start
 * with none in a mirror and build their shader at the first bend. */
export function prepareVergeCards(scene: Scene, verge: Pick<Verge,'material'>, detail: number): Mesh | null {
  if (!VERGE_LEVELS[detail]?.reachM) return null;
  const mesh = new Mesh('warm-verge-grass', scene), engine = scene.getEngine();
  mesh.material = verge.material;
  mesh.receiveShadows = true;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.setVerticesData('position', new Float32Array(12), false, 3);
  for (const kind of ['treeSpot','treeSize','treeLook','treeTone']) mesh.setVerticesBuffer(new VertexBuffer(engine, new Float32Array(4), kind, false, false, 4, true));
  mesh.setIndices(Uint16Array.of(0, 1, 2, 0, 2, 3));
  mesh.overridenInstanceCount = 1;
  return mesh;
}
