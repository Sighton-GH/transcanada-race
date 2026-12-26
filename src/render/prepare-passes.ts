import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';

/** Let the normal render passes see one example of each loaded material outside
 * the frustum. Drawing matters on WebGPU, where compiling an effect alone
 * doesn't create the pipelines for the target format, winding and samples. */
export function drawLoadedMaterials(meshes: readonly AbstractMesh[], draw: () => void): void {
  const seen = new Set<string>(), selected: AbstractMesh[] = [], activated: AbstractMesh[] = [];
  try {
    for (const mesh of meshes) {
      if (!mesh.material || !mesh.isVisible || !mesh.subMeshes?.length) continue;
      const key = [mesh.material.uniqueId, mesh.isAnInstance, mesh.hasThinInstances, mesh.receiveShadows, mesh.hasVertexAlpha].join('/');
      if (seen.has(key)) continue;
      if (!mesh.isEnabled()) {
        // The particle pools are loaded but normally dormant until the first impact.
        if (!mesh.isAnInstance || !(mesh as InstancedMesh).sourceMesh.metadata?.crashEffect) continue;
        activated.push(mesh);
        mesh.setEnabled(true);
      }
      seen.add(key);
      if (!mesh.alwaysSelectAsActiveMesh) {
        selected.push(mesh);
        mesh.alwaysSelectAsActiveMesh = true;
      }
    }
    draw();
  } finally {
    for (const mesh of activated) mesh.setEnabled(false);
    for (const mesh of selected) mesh.alwaysSelectAsActiveMesh = false;
  }
}
