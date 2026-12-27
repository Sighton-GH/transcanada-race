import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { FarTerrain } from './far-terrain';
import { LAND_COVER, LAND_PLACE } from './land-shader';

type LandPasses = Pick<FarTerrain, 'material' | 'occluderMaterial' | 'farLayerMask' | 'nearLayerMask'> & {
  forest: Pick<FarTerrain['forest'], 'material'>;
};

/**
 * Terrain tiles can arrive after the paused cockpit draws. Exercise their actual
 * materials, vertex layouts and render targets even when no tiles have arrived.
 * A zero-area triangle issues a draw without colouring a pixel or writing depth.
 * Keep the meshes alive through the readiness wait and second paused draw.
 */
export function prepareFarTerrain(scene: Scene, land: LandPasses): () => void {
  const target = scene.customRenderTargets.find(t => t.name === 'far-view');
  if (!target?.renderList) return () => {};

  const sample = (kind: 'ground' | 'depth' | 'forest') => {
    const depth = kind === 'depth', forest = kind === 'forest';
    const mesh = new Mesh(`far-terrain-sample-${kind}`, scene);
    const data = new VertexData();
    data.positions = new Float32Array(9);
    // The hill trees always have wide indices, and WebGPU makes a shader for each width.
    data.indices = forest ? new Uint32Array([0, 1, 2]) : [0, 1, 2];
    if (!depth) data.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0];
    if (forest) data.uvs = new Float32Array(6);
    data.applyToMesh(mesh, false);
    if (depth) mesh.metadata = { farOccluder: true };
    else {
      mesh.setVerticesData(LAND_PLACE, new Float32Array(12), false, 4);
      mesh.setVerticesData(forest ? 'hillCard' : LAND_COVER, new Float32Array(12), false, 4);
    }
    mesh.material = depth ? land.occluderMaterial : forest ? land.forest.material : land.material;
    mesh.layerMask = depth ? land.nearLayerMask : land.farLayerMask;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    return mesh;
  };
  const far = [sample('ground')], depth = sample('depth');
  // HillForest paints its first atlas column on the first enabled update.
  // Lower levels never paint it. Waiting for that texture would stall them.
  if (land.forest.material.diffuseTexture?.isReady()) far.push(sample('forest'));
  // The far camera has its own explicit list. Atmosphere may replace it in
  // its before-render observer when a tile finishes during preparation.
  const include = () => {
    const list = target.renderList;
    if (list) for (const mesh of far) if (!list.includes(mesh)) list.push(mesh);
  };
  include();
  const observer = scene.onBeforeRenderObservable.add(include);
  return () => {
    scene.onBeforeRenderObservable.remove(observer);
    const list = target.renderList;
    for (const mesh of far) {
      if (list?.includes(mesh)) list.splice(list.indexOf(mesh), 1);
      mesh.dispose();
    }
    depth.dispose();
  };
}
