/**
 * Meshes of the road signs of one streamed tile (src/world/road-signs.ts): the lettered faces,
 * and the galvanised metal (panel backs, posts, cantilever poles and arms) that cars collide with.
 *
 * Coordinates are tile-anchored (local = vertex + anchor), in the route frame. A face's front
 * looks back down the road at approaching drivers; its back is a separate metal panel 3 cm behind
 * it, so a sign never reads mirrored from behind. Triangles are written with the front given by
 * the right-handed cross product (b - a) x (c - a), the convention of the solid streamed kinds
 * (src/render/mesh-geometry.ts partitionSolidSurface).
 */
import type { Vec3 } from './geodesy';
import type { WorldRoute } from './route';
import type { SurfaceSampler } from './surface-sampler';
import { carriagewayEdge, frameAt } from './interchanges';
import { artKey, type PlacedSign, type SignArt } from './road-signs';

/** One face in the faces mesh: its art and the vertices whose 0..1 uvs the renderer maps onto the art's texture slot. */
export interface SignPanel { readonly id: string; readonly art: SignArt; readonly key: string; readonly firstVertex: number; readonly vertexCount: number; readonly widthM: number; readonly heightM: number }
export interface SignFacesMesh { positions: Float32Array; indices: Uint32Array; uvs: number[]; panels: SignPanel[] }
export interface SignMetalMesh { positions: Float32Array; indices: Uint32Array; uvs: number[] }
export interface SignTileMeshes { faces: SignFacesMesh; metal: SignMetalMesh; placed: number; dropped: number }

type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

class Builder {
  positions: number[] = []; indices: number[] = []; uvs: number[] = [];
  constructor(private readonly anchor: Readonly<Vec3>) {}
  vertex(p: V, u = 0, v = 0) { this.positions.push(p[0] - this.anchor.x, p[1] - this.anchor.y, p[2] - this.anchor.z); this.uvs.push(u, v); return this.positions.length / 3 - 1; }
  /** Triangle whose front faces along `normal`. */
  tri(a: number, b: number, c: number, pa: V, pb: V, pc: V, normal: V) {
    if (dot(cross(sub(pb, pa), sub(pc, pa)), normal) >= 0) this.indices.push(a, b, c); else this.indices.push(a, c, b);
  }
  /** A flat polygon (convex, corners in order) facing `normal`, with uvs per corner. */
  polygon(corners: V[], normal: V, uv: Array<[number, number]> = []) {
    const ids = corners.map((p, i) => this.vertex(p, uv[i]?.[0] ?? 0, uv[i]?.[1] ?? 0));
    for (let i = 1; i < corners.length - 1; i++) this.tri(ids[0]!, ids[i]!, ids[i + 1]!, corners[0]!, corners[i]!, corners[i + 1]!, normal);
  }
  /** A box between two points along an axis frame: centre-line from p0 to p1, half sizes across (`a` along `ax`, `b` along `bx`). */
  prism(p0: V, p1: V, ax: V, bx: V, a: number, b: number) {
    const ring = (p: V) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [p[0] + ax[0] * a * i! + bx[0] * b * j!, p[1] + ax[1] * a * i! + bx[1] * b * j!, p[2] + ax[2] * a * i! + bx[2] * b * j!] as V);
    const lo = ring(p0), hi = ring(p1), centre: V = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
    const quad = (q: V[]) => { const mid: V = [0, 0, 0]; for (const p of q) for (let k = 0; k < 3; k++) mid[k] += p[k]! / 4; this.polygon(q, sub(mid, centre)); };
    quad([lo[0]!, lo[1]!, lo[2]!, lo[3]!]); quad([hi[0]!, hi[1]!, hi[2]!, hi[3]!]);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad([lo[i]!, lo[j]!, hi[j]!, hi[i]!]); }
  }
}

/** Panel corners in the order the faces mesh uses (bottom-left, bottom-right, top-right, top-left as a driver sees it). */
function panelCorners(c: V, n: V, w: number, bottom: number, h: number): V[] {
  const at = (d: number, y: number): V => [c[0] + n[0] * d, y, c[2] + n[2] * d];
  return [at(-w / 2, bottom), at(w / 2, bottom), at(w / 2, bottom + h), at(-w / 2, bottom + h)];
}

export interface SignMeshOptions { route: WorldRoute; signs: readonly PlacedSign[]; sampler: SurfaceSampler; anchor: Readonly<Vec3> }

/** Faces and metal of the given signs on a tile, standing on its final graded terrain. */
export function signTileMeshes({ route, signs, sampler, anchor }: SignMeshOptions): SignTileMeshes {
  const faces = new Builder(anchor), metal = new Builder(anchor), panels: SignPanel[] = [];
  let placed = 0, dropped = 0;
  const ground = (x: number, z: number) => sampler.sample(x - anchor.x, z - anchor.z)?.height;
  for (const sign of signs) {
    const f = frameAt(route, sign.chainage), t: V = [f.tx, 0, f.tz], n: V = [f.nx, 0, f.nz], back: V = t;
    const at = (d: number): V => [f.x + f.nx * d, 0, f.z + f.nz * d];
    const centre = at(sign.lateral), roadY = carriagewayEdge(route, sign.chainage, 'with', f).height;
    const g = ground(centre[0], centre[2]);
    const groundY = g === undefined ? undefined : g + anchor.y;
    if (groundY === undefined && sign.mount === 'ground' && !sign.onPavement) { dropped++; continue; }
    const baseY = sign.onPavement || sign.mount === 'overhead' ? roadY : Math.max(groundY!, roadY);
    const bottom = baseY + sign.clearanceM, w = sign.widthM, h = sign.heightM, front: V = [-t[0], 0, -t[2]];
    // Face, square for a diamond (the art is cut out of it).
    const first = faces.positions.length / 3;
    faces.polygon(panelCorners(centre, n, w, bottom, h), front, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    panels.push({ id: sign.id, art: sign.art, key: artKey(sign.art), firstVertex: first, vertexCount: 4, widthM: w, heightM: h });
    // Back panel, 3 cm behind: the diamond's own shape, or the rectangle.
    const behind = (p: V, k: number): V => [p[0] + back[0] * k, p[1], p[2] + back[2] * k];
    const backCentre = behind(centre, .03);
    if (sign.diamond) {
      const mid = bottom + h / 2, dx = w / 2;
      metal.polygon([[backCentre[0] - n[0] * dx, mid, backCentre[2] - n[2] * dx], [backCentre[0], bottom, backCentre[2]], [backCentre[0] + n[0] * dx, mid, backCentre[2] + n[2] * dx], [backCentre[0], bottom + h, backCentre[2]]], t);
    } else metal.polygon(panelCorners(backCentre, n, w, bottom, h), t);
    const up: V = [0, 1, 0];
    if (sign.mount === 'overhead' && sign.poleLateral !== undefined) {
      const pole = behind(at(sign.poleLateral), .25), pg = ground(pole[0], pole[2]), poleFoot = (pg === undefined ? roadY : pg + anchor.y) - .6;
      const top = bottom + h + .3;
      metal.prism([pole[0], poleFoot, pole[2]], [pole[0], top, pole[2]], n, t, .2, .2);
      // Two arms from the pole to the far edge of the panel, just behind it.
      const farD = sign.lateral - w / 2 + .3;
      for (const y of [bottom + h * .25, bottom + h * .75]) {
        const a = behind(at(sign.poleLateral), .2), b = behind(at(farD), .2);
        metal.prism([a[0], y, a[2]], [b[0], y, b[2]], up, t, .09, .09);
      }
    } else {
      const posts = sign.diamond || w <= 1.4 ? [0] : [-w * .3, w * .3], size = w > 4 ? .09 : .055;
      for (const d of posts) {
        const p = behind(at(sign.lateral + d), .035 + size), pg = ground(p[0], p[2]);
        const foot = (sign.onPavement || pg === undefined ? roadY : Math.min(pg + anchor.y, roadY + 2)) - .6;
        metal.prism([p[0], foot, p[2]], [p[0], bottom + h - .1, p[2]], n, t, size, size);
      }
    }
    placed++;
  }
  return {
    faces: { positions: Float32Array.from(faces.positions), indices: Uint32Array.from(faces.indices), uvs: faces.uvs, panels },
    metal: { positions: Float32Array.from(metal.positions), indices: Uint32Array.from(metal.indices), uvs: metal.uvs },
    placed, dropped,
  };
}
