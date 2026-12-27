import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { FarTerrain } from './far-terrain';
import { LAND_COVER, LAND_PLACE } from './land-shader';

type LandPasses = Pick<FarTerrain, 'material' | 'occluderMaterial' | 'farLayerMask' | 'nearLayerMask'>;

/**
 * Terrain tiles can arrive after the paused cockpit draws. Exercise their actual
 * materials, vertex layouts and render targets even when no tiles have arrived.
 * A zero-area triangle issues a draw without colouring a pixel or writing depth.
 * Keep both meshes alive through the readiness wait and second paused draw.
 */
export function prepareFarTerrain(scene: Scene, land: LandPasses): () => void {
  const target = scene.customRenderTargets.find(t => t.name === 'far-view');
  if (!target?.renderList) return () => {};

  const sample = (depth: boolean) => {
    const mesh = new Mesh(depth ? 'far-terrain-sample-depth' : 'far-terrain-sample', scene);
    const data = new VertexData();
    data.positions = new Float32Array(9);
    data.indices = [0, 1, 2];
    if (!depth) data.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0];
    data.applyToMesh(mesh, false);
    if (depth) mesh.metadata = { farOccluder: true };
    else {
      mesh.setVerticesData(LAND_PLACE, new Float32Array(12), false, 4);
      mesh.setVerticesData(LAND_COVER, new Float32Array(12), false, 4);
    }
    mesh.material = depth ? land.occluderMaterial : land.material;
    mesh.layerMask = depth ? land.nearLayerMask : land.farLayerMask;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    return mesh;
  };
  const ground = sample(false), depth = sample(true);
  // The far camera has its own explicit list. Atmosphere may replace it in
  // its before-render observer when a tile finishes during preparation.
  const include = () => {
    const list = target.renderList;
    if (list && !list.includes(ground)) list.push(ground);
  };
  include();
  const observer = scene.onBeforeRenderObservable.add(include);
  return () => {
    scene.onBeforeRenderObservable.remove(observer);
    const list = target.renderList;
    if (list?.includes(ground)) list.splice(list.indexOf(ground), 1);
    ground.dispose();
    depth.dispose();
  };
}
