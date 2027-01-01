import { mappedDeckSides } from './directional-bridges';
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
import { ROAD_SURFACE_RISE_M } from './road-surface';
import { landBetween } from './medians';
import { artKey, signSize, type PlacedSign, type SignArt } from './road-signs';

/** One face in the faces mesh: its art (and the size it is drawn at) and the vertices whose 0..1 uvs the renderer maps onto the art's texture slot. */
export interface SignPanel { readonly id: string; readonly art: SignArt; readonly key: string; readonly firstVertex: number; readonly vertexCount: number; readonly widthM: number; readonly heightM: number }
export interface SignFacesMesh { positions: Float32Array; indices: Uint32Array; uvs: number[]; panels: SignPanel[] }
/** Float offsets, kept through worker transfer and section rotations. */
export interface SignFrame {
  faceStart:number; faceEnd:number; metalStart:number; metalEnd:number;
  feet:number[]; radius:number;
}
export interface SignMetalMesh { frames:SignFrame[]; gantries:Uint32Array; positions: Float32Array; indices: Uint32Array; uvs: number[] }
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

export interface SignMeshOptions { route: WorldRoute; signs: readonly PlacedSign[]; sampler: Pick<SurfaceSampler, 'sample'>; anchor: Readonly<Vec3> }
/** A sign on a bank keeps its foot this far off the ground that rises under its far side. */
const BANK_CLEARANCE_M = .4;
/** With the ground further below the road than this, a sign at its pavement stands on a deck. */
const DECK_ABOVE_M = 3.6;
/** The same where the highway is on no bridge: beside a ramp that goes down to a street under it the ground lies this far down. */
const BANK_BELOW_M = 6;

/** Faces and metal of the given signs on a tile, standing on its final graded terrain. */
export function signTileMeshes({ route, signs, sampler, anchor }: SignMeshOptions): SignTileMeshes {
  const frames:SignFrame[]=[], gantries:number[]=[];
  const faces = new Builder(anchor), metal = new Builder(anchor), panels: SignPanel[] = [];
  let placed = 0, dropped = 0;
  const groundAt = (p: V) => { const h = sampler.sample(p[0] - anchor.x, p[2] - anchor.z)?.height; return h === undefined ? undefined : h + anchor.y; };
  // Panels that share a frame stand at one height, worked out for the whole row of them.
  const groups = new Map<string, PlacedSign[]>();
  for (const sign of signs) { const id = sign.shared ?? sign.id, group = groups.get(id); if (group) group.push(sign); else groups.set(id, [sign]); }
  for (const group of groups.values()) {
    const head = group.find(sign => !sign.shared) ?? group[0]!, overhead = head.mount === 'overhead';
    const f = frameAt(route, head.chainage), k = head.against ? -1 : 1, n: V = [f.nx * k, 0, f.nz * k], back: V = [f.tx * k, 0, f.tz * k], front: V = [-back[0], 0, -back[2]];
    const at = (d: number): V => [f.x + f.nx * d, 0, f.z + f.nz * d], behind = (p: V, m: number): V => [p[0] + back[0] * m, p[1], p[2] + back[2] * m];
    const roadY = roadHeight(route, head.chainage, !!head.against, f), checked=mappedDeckSides(route,head.chainage),onBridge = checked?(head.against?checked.west:checked.east):route.sample(head.chainage).structure === 'bridge';
    const edges = group.flatMap(sign => [sign.lateral - sign.widthM / 2, sign.lateral + sign.widthM / 2]), from = Math.min(...edges), to = Math.max(...edges);
    // A wide mapped separation is natural land, not a giant highway deck.
    // The legacy onPavement flag also describes median signs on that land.
    const gap=landBetween(route,head.chainage,route.sample(head.chainage).width);
    const naturalMedian=!!gap&&!overhead&&-to>=gap[0]&&-from<=gap[1];
    let base = roadY;
    if (!overhead && (!head.onPavement||naturalMedian)) {
      // The ground right across the row: its near side sets the height, a bank under the far side lifts it clear.
      const heights: number[] = []; for (let i = 0; i <= 4; i++) { const g = groundAt(at(from + (to - from) * i / 4)); if (g !== undefined) heights.push(g); }
      if (!heights.length) { dropped += group.length; continue; }
      const near = groundAt(at(Math.abs(from) < Math.abs(to) ? from : to)) ?? heights[0]!, lowest = Math.min(...group.map(sign => sign.clearanceM));
      base = Math.max(near, naturalMedian?near:roadY, Math.max(...heights) + BANK_CLEARANCE_M - lowest);
    }
    /** Foot of a post or pole, a little into what it stands on. */
    const foot = (p: V) => { const g = groundAt(p);
      // A sign that is counted to the pavement can stand on the grass between two roadways, which lies lower. Far below is what a deck crosses.
      if(naturalMedian)return Math.min(g??base,base)-.6;
      if (head.onPavement || onBridge) return Math.min(roadY, g !== undefined && roadY - g < (onBridge ? DECK_ABOVE_M : BANK_BELOW_M) ? g : roadY) - .6;
      return (g === undefined ? roadY : overhead ? Math.min(g, roadY + 2) : Math.min(g, base)) - .6; };
    const faceStart=faces.positions.length, metalStart=metal.positions.length, firstIndex=metal.indices.length;
    let top = -Infinity, low = Infinity;
    for (const sign of group) {
      const centre = at(sign.lateral), bottom = base + sign.clearanceM, w = sign.widthM, h = sign.heightM, first = faces.positions.length / 3;
      top = Math.max(top, bottom + h); if (!isPlate(sign)) low = Math.min(low, bottom);
      // Face, square for a diamond (the art is cut out of it).
      faces.polygon(panelCorners(centre, n, w, bottom, h), front, [[0, 0], [1, 0], [1, 1], [0, 1]]);
      // The art is drawn at its own size whatever this panel's (a two-lane highway's is smaller), so signs that look the same share a slot.
      const drawn = signSize(sign.art);
      panels.push({ id: sign.id, art: sign.art, key: artKey(sign.art), firstVertex: first, vertexCount: 4, widthM: drawn.width, heightM: drawn.height });
      // Back panel, 3 cm behind: the diamond's own shape, or the rectangle.
      const c = behind(centre, .03);
      if (sign.diamond) {
        const mid = bottom + h / 2, dx = w / 2;
        metal.polygon([[c[0] - n[0] * dx, mid, c[2] - n[2] * dx], [c[0], bottom, c[2]], [c[0] + n[0] * dx, mid, c[2] + n[2] * dx], [c[0], bottom + h, c[2]]], back);
      } else metal.polygon(panelCorners(c, n, w, bottom, h), back);
      placed++;
    }
    const up: V = [0, 1, 0];
    if (overhead) {
      const poles = head.poles ?? [], one = poles.length < 2, half = one ? .2 : .24, height = top - low;
      for (const d of poles) { const pole = behind(at(d), .3); metal.prism([pole[0], foot(pole), pole[2]], [pole[0], top + .3, pole[2]], n, back, half, half); }
      // Two arms behind the panels, from the pole to their far edge, or a beam from pole to pole.
      const a = poles[0] ?? to, b = one ? (Math.abs(a - from) > Math.abs(a - to) ? from + .3 : to - .3) : poles[1]!;
      for (const y of [low + height * .25, low + height * .75]) { const p = behind(at(a), .22), q = behind(at(b), .22); metal.prism([p[0], y, p[2]], [q[0], y, q[2]], up, back, .09, .09); }
      if (!one) { const p = behind(at(a), .55), q = behind(at(b), .55), y = low + height * .5; metal.prism([p[0], y, p[2]], [q[0], y, q[2]], up, back, .09, .09); }
      gantries.push(...metal.indices.slice(firstIndex));
    } else {
      const wide = to - from, posts = head.diamond || wide <= 1.4 ? [0] : wide > 7 ? [-wide * .38, 0, wide * .38] : [-wide * .3, wide * .3], size = wide > 4 ? .09 : .055;
      const feet:number[]=[];
      for (const d of posts) { feet.push(metal.positions.length); const p = behind(at((from + to) / 2 + d), size + .05); metal.prism([p[0], foot(p), p[2]], [p[0], top - .1, p[2]], n, back, size, size); }
      frames.push({faceStart,faceEnd:faces.positions.length,metalStart,metalEnd:metal.positions.length,feet,radius:size});
    }
  }
  return {
    faces: { positions: Float32Array.from(faces.positions), indices: Uint32Array.from(faces.indices), uvs: faces.uvs, panels },
    metal: { frames,gantries:Uint32Array.from(gantries),positions: Float32Array.from(metal.positions), indices: Uint32Array.from(metal.indices), uvs: metal.uvs },
    placed, dropped,
  };
}

const isPlate = (sign: PlacedSign) => sign.art.kind === 'plate';
/** Pavement at the edge a sign stands beside. */
function roadHeight(route: WorldRoute, s: number, against: boolean, f: ReturnType<typeof frameAt>): number {
  return !route.undividedAt(s) && (!against || route.hasOppositeCarriageway(s)) ? carriagewayEdge(route, s, against ? 'against' : 'with', f).height : f.y + ROAD_SURFACE_RISE_M;
}
