import {visualBlocks} from './tile-workshop-blocks';
import {pack7} from '../trials/pack-7';
/** Render buffers of a prepared surface, built off the page and uploaded as they are (render/world.ts). */
import { groundNormals, packPartition, partitionStreamedSurface } from '../render/mesh-geometry';
import { landCoordinates } from '../world/land-place';
import type { WorkshopSurface } from './tile-workshop';

export function prepareRenderBuffers(surface: WorkshopSurface): void {
  const { kind, mesh, uvs, anchor } = surface, { land } = mesh;
  // Sign faces are cut by their atlas page, which only the renderer knows.
  if (kind === 'sign') return;
  const cover = mesh.groundCover && Object.keys(mesh.groundCover).length ? mesh.groundCover : undefined, normals = cover ? groundNormals(mesh.positions, mesh.indices) : undefined;
  const build = (indices: ArrayLike<number>) => ((kind==="terrain"&&(pack7.parcels==="b"||pack7.parcels==="c")?visualBlocks(mesh.positions,indices,uvs,normals):undefined)??partitionStreamedSurface(kind, mesh.positions, indices, uvs, [], normals)).map(part => ({ ...packPartition(part), ...(land ? { land: landCoordinates(part.positions, anchor, land) } : {}) }));
  mesh.prepared = cover ? { cover: Object.fromEntries(Object.entries(cover).map(([key, indices]) => [key, build(indices)])) } : { surface: build(mesh.indices) };
  // The renderer reads only the prepared parts; keep the names, which choose the materials.
  if (cover) mesh.groundCover = Object.fromEntries(Object.keys(cover).map(key => [key, []]));
}
