/** Render buffers of a prepared surface, built off the page and uploaded as they are (render/world.ts). */
import { groundNormals, partitionStreamedSurface, type RenderPartition } from '../render/mesh-geometry';
import { landCoordinates } from '../world/land-place';
import type { WorkshopSurface } from './tile-workshop';

/** The same buffers as typed arrays: handed over without a copy, and uploaded without a conversion. */
function packed(part: RenderPartition): RenderPartition {
  const vertices = part.positions.length / 3;
  return { key: part.key, positions: Float32Array.from(part.positions), normals: Float32Array.from(part.normals), uvs: Float32Array.from(part.uvs),
    colors: Float32Array.from(part.colors), indices: vertices <= 65_535 ? Uint16Array.from(part.indices) : Uint32Array.from(part.indices) };
}
export function prepareRenderBuffers(surface: WorkshopSurface): void {
  const { kind, mesh, uvs, anchor } = surface, { land } = mesh;
  // Sign faces are cut by their atlas page, which only the renderer knows.
  if (kind === 'sign') return;
  const cover = mesh.groundCover && Object.keys(mesh.groundCover).length ? mesh.groundCover : undefined, normals = cover ? groundNormals(mesh.positions, mesh.indices) : undefined;
  const build = (indices: ArrayLike<number>) => partitionStreamedSurface(kind, mesh.positions, indices, uvs, [], normals).map(part => ({ ...packed(part), ...(land ? { land: landCoordinates(part.positions, anchor, land) } : {}) }));
  mesh.prepared = cover ? { cover: Object.fromEntries(Object.entries(cover).map(([key, indices]) => [key, build(indices)])) } : { surface: build(mesh.indices) };
  // The renderer reads only the prepared parts; keep the names, which choose the materials.
  if (cover) mesh.groundCover = Object.fromEntries(Object.keys(cover).map(key => [key, []]));
}
