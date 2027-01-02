import type { SurfaceMesh } from '../render/world';
import { THIN_LINE_U } from '../world/thin-members';

/** Triangles in one collision piece: building one holds the page for a few milliseconds at most. */
export const SURFACE_PIECE_TRIANGLES = 3500;
/** A large surface as pieces with their own vertices, in triangle order (every triangle once), so no piece takes long to build. */
export function* surfacePieces(surface: SurfaceMesh, triangles = SURFACE_PIECE_TRIANGLES): Generator<SurfaceMesh> {
  if (surface.indices.length <= triangles * 3) { yield surface; return; }
  const local = new Int32Array(surface.positions.length / 3).fill(-1);
  for (let from = 0; from < surface.indices.length; from += triangles * 3) {
    const part = surface.indices.subarray(from, from + triangles * 3), indices = new Uint32Array(part.length), used: number[] = [];
    for (let i = 0; i < part.length; i++) {
      const v = part[i]!;
      if (local[v]! < 0) { local[v] = used.length; used.push(v); }
      indices[i] = local[v]!;
    }
    const positions = new Float32Array(used.length * 3);
    // Reset only the vertices referenced by this piece. There may be many
    // pieces and a large global table, but the next piece needs no other reset.
    used.forEach((v, i) => {
      for (let k = 0; k < 3; k++) positions[i * 3 + k] = surface.positions[v * 3 + k]!;
      local[v] = -1;
    });
    yield { positions, indices };
  }
}

/**
 * What cars collide with: the surface without its cables (world/thin-members.ts). A stay cable is a few long slanted triangles,
 * and the box round each one covers a stretch of road, so every car under it was checked against hundreds of them, each step.
 * Null when there is nothing but cables.
 */
export function solidPart(surface: SurfaceMesh, uvs: ArrayLike<number>): SurfaceMesh | null {
  if (surface.solid) return surface.solid.length ? { positions: surface.positions, indices: surface.solid } : null;
  const { indices } = surface, line = (t: number) => uvs[indices[t]! * 2]! < THIN_LINE_U;
  let lines = 0; for (let t = 0; t < indices.length; t += 3) if (line(t)) lines++;
  if (!lines) return surface;
  if (lines * 3 === indices.length) return null;
  const solid = new Uint32Array(indices.length - lines * 3); let n = 0;
  for (let t = 0; t < indices.length; t += 3) if (!line(t)) for (let k = 0; k < 3; k++) solid[n++] = indices[t + k]!;
  return { positions: surface.positions, indices: solid };
}
