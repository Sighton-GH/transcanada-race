import {trials} from '../trials/pack-1'
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';

/** Let the normal render passes see one example of each loaded material outside
 * the frustum. Drawing matters on WebGPU, where compiling an effect alone
 * doesn't create the pipelines for the target format, winding and samples. */
export function drawLoadedMaterials(meshes: readonly AbstractMesh[], draw: () => void): void {
  const seen = new Set<string>(), selected: AbstractMesh[] = [], activated: AbstractMesh[] = [], ranged: { mesh: Mesh; rangeM: number }[] = [];
  const scene = meshes[0]?.getScene(), original = scene?.getActiveMeshCandidates;
  try {
    for (const mesh of meshes) {
      if (!mesh.material || !mesh.isVisible || !mesh.subMeshes?.length) continue;
      // The same material can generate different vertex pulling, skinning
      // and attribute variants, including on a reversed mirror pass.
      const source = mesh.isAnInstance ? (mesh as InstancedMesh).sourceMesh : mesh as Mesh;
      const key = [mesh.material.uniqueId, mesh.isAnInstance, mesh.hasThinInstances,
        mesh.receiveShadows, mesh.hasVertexAlpha, source.geometry?.getIndexBuffer()?.is32Bits,
        source.getVerticesDataKinds().join(','), source.skeleton ? source.numBoneInfluencers : 0,
        source.skeleton?.isUsingTextureForMatrices ? 'texture' : source.skeleton?.bones.length].join('/');
      if (seen.has(key)) continue;
      if (!mesh.isEnabled()) {
        // The particle pools are loaded but normally dormant until the first impact.
        if ((!mesh.isAnInstance || !(mesh as InstancedMesh).sourceMesh.metadata?.crashEffect)
          && !(trials.auto==='a' && /lamp|glow|verge|facade|glass|wire|mountain|forest/i.test(mesh.material.name))) continue;
        if(mesh.isEnabled(false))continue;
        activated.push(mesh);
        mesh.setEnabled(true);
      }
      seen.add(key);
      // What is only drawn within a range (draw-range.ts), such as a fuel stop, is far away now and would be left out.
      for (const level of source.getLODLevels().filter(one => !one.mesh)) ranged.push({ mesh: source, rangeM: level.distanceOrScreenCoverage });
      source.removeLODLevel(null as unknown as Mesh);
      if (!mesh.alwaysSelectAsActiveMesh) {
        selected.push(mesh);
        mesh.alwaysSelectAsActiveMesh = true;
      }
    }
    // Whole places out of reach, such as every fuel stop but the nearest, are not even handed to the camera (draw-candidates.ts).
    if (scene && original) scene.getActiveMeshCandidates = () => {
      const found = original.call(scene), data = found.data.slice(0, found.length), known = new Set(data);
      for (const mesh of selected) if (!known.has(mesh)) data.push(mesh);
      return { data, length: data.length };
    };
    draw();
  } finally {
    if (scene && original) scene.getActiveMeshCandidates = original;
    for (const { mesh, rangeM } of ranged) mesh.addLODLevel(rangeM, null);
    for (const mesh of activated) mesh.setEnabled(false);
    for (const mesh of selected) mesh.alwaysSelectAsActiveMesh = false;
  }
}

import type { Scene } from '@babylonjs/core/scene';
import type { Material } from '@babylonjs/core/Materials/material';
import { holdsWater } from './look/water';

/** Wet corners depend on asynchronous land paint. Mountain depth may not
 * arrive until after the drive starts. Exercise these layouts while paused. */
export function rehearseGround(scene: Scene, depth?: Material): () => void {
  const probes: Mesh[] = [];
  const release = () => { for (const mesh of probes) mesh.dispose(); };
  try {
    const seen = new Set<Material>();
    for (const source of scene.meshes.slice()) {
      const material = source.material;
      if (!material || seen.has(material) || !(source instanceof Mesh) || !source.geometry ||
          !material.pluginManager?.getPlugin('Water-corner')) continue;
      seen.add(material);
      for (const wet of [false, true]) {
        const mesh = new Mesh('shore-rehearsal', scene);
        probes.push(mesh);
        source.geometry.applyToMesh(mesh);
        mesh.position.y = -1e6;
        mesh.material = material;
        mesh.receiveShadows = source.receiveShadows;
        mesh.useVertexColors = source.useVertexColors;
        mesh.alwaysSelectAsActiveMesh = true;
        holdsWater(mesh, wet);
      }
    }
    if (depth) {
      const mesh = new Mesh('depth-rehearsal', scene);
      probes.push(mesh);
      mesh.setVerticesData('position', new Float32Array(9));
      mesh.setIndices([0, 1, 2]);
      mesh.metadata = { farOccluder: true };
      mesh.material = depth;
      mesh.alwaysSelectAsActiveMesh = true;
    }
    return release;
  } catch (error) {
    release();
    throw error;
  }
}
