/**
 * Growable vertex buffers for building geometry: position, normal, cladding and opening
 * coordinates, layer codes and wall colour. Typed arrays throughout, so a metro tile of several
 * hundred buildings makes no garbage per vertex and uploads as it is (src/render/facades.ts).
 */
import { CLAD_REPEAT_M, LIT, type Clad } from './facade-layers';

export interface FacadeMesh {
  /** Spatial cell, for culling. */
  key: string;
  /** Small parts (chimneys, posts, rails, roof units): hidden far away and on Minimum. */
  detail: boolean;
  /** Relative to the surface's anchor. */
  positions: Float32Array;
  /** Signed bytes, 4 a vertex. */
  normals: Int8Array;
  /** Cladding u, v (repeats) and opening u, v (bays, storeys). */
  coords: Float32Array;
  /** Cladding layer, first opening layer, seed, variants + 16 * lit class. */
  codes: Uint8Array;
  /** sRGB wall colour and ambient shade. */
  tints: Uint8Array;
  indices: Uint32Array;
}
export type Tint = readonly [number, number, number];
export interface Opening { layer: number; count?: number; lit?: number; u0: number; u1: number; v0: number; v1: number }

export class FacadeWriter {
  private p = new Float32Array(3 * 1024); private n = new Int8Array(4 * 1024); private c = new Float32Array(4 * 1024);
  private k = new Uint8Array(4 * 1024); private t = new Uint8Array(4 * 1024); private i = new Uint32Array(6 * 256);
  vertices = 0; private count = 0;
  constructor(readonly key: string, readonly detail: boolean) {}
  empty(): void { this.vertices = this.count = 0; }
  get triangles() { return this.count / 3; }
  private grow() {
    const bigger = <T extends Float32Array | Int8Array | Uint8Array | Uint32Array>(a: T): T => { const b = new (a.constructor as new (n: number) => T)(a.length * 2); b.set(a as never); return b; };
    this.p = bigger(this.p); this.n = bigger(this.n); this.c = bigger(this.c); this.k = bigger(this.k); this.t = bigger(this.t); this.i = bigger(this.i);
  }
  /**
   * One flat face from four corners in order round its edge (repeat the last for a triangle).
   * `u`/`v` are cladding metres at each corner; an opening's range runs corner 0 (u0, v0) to
   * corner 2 (u1, v1). `shade` darkens the first two and last two corners.
   */
  quad(x: readonly number[], nx: number, ny: number, nz: number, clad: Clad, tint: Tint, u: readonly number[], v: readonly number[], seed = 0, open?: Opening, shadeLow = 1, shadeHigh = 1) {
    if ((this.vertices + 4) * 3 > this.p.length || this.count + 6 > this.i.length) this.grow();
    const at = this.vertices, repeat = CLAD_REPEAT_M[clad]!, layer = open?.layer ?? 0, variants = (open?.count ?? 1) + 16 * (open?.lit ?? LIT.never);
    for (let q = 0; q < 4; q++) {
      const w = at + q, p = w * 3, o = w * 4;
      this.p[p] = x[q * 3]!; this.p[p + 1] = x[q * 3 + 1]!; this.p[p + 2] = x[q * 3 + 2]!;
      this.n[o] = Math.round(nx * 127); this.n[o + 1] = Math.round(ny * 127); this.n[o + 2] = Math.round(nz * 127);
      this.c[o] = u[q]! / repeat; this.c[o + 1] = v[q]! / repeat;
      if (open) { this.c[o + 2] = q === 0 || q === 3 ? open.u0 : open.u1; this.c[o + 3] = q < 2 ? open.v0 : open.v1; }
      this.k[o] = clad; this.k[o + 1] = layer; this.k[o + 2] = seed; this.k[o + 3] = variants;
      this.t[o] = tint[0]; this.t[o + 1] = tint[1]; this.t[o + 2] = tint[2]; this.t[o + 3] = 255 * (q < 2 ? shadeLow : shadeHigh);
    }
    // Babylon's front face is the reverse of the mathematical one: order the corners by the normal given.
    const ax = x[3]! - x[0]!, ay = x[4]! - x[1]!, az = x[5]! - x[2]!, bx = x[6]! - x[0]!, by = x[7]! - x[1]!, bz = x[8]! - x[2]!;
    const flip = (ay * bz - az * by) * nx + (az * bx - ax * bz) * ny + (ax * by - ay * bx) * nz > 0;
    const i = this.i; let m = this.count;
    i[m++] = at; i[m++] = flip ? at + 2 : at + 1; i[m++] = flip ? at + 1 : at + 2;
    if (x[6] !== x[9] || x[7] !== x[10] || x[8] !== x[11]) { i[m++] = at; i[m++] = flip ? at + 3 : at + 2; i[m++] = flip ? at + 2 : at + 3; }
    this.count = m; this.vertices += 4;
  }
  /** A level polygon facing up, or an illuminated underside facing down (`triangles` index `ring`). */
  cap(ring: readonly { readonly x: number; readonly z: number }[], triangles: readonly number[], y: number, ax: number, az: number, clad: Clad, tint: Tint, underside?: { readonly layer:number;readonly lit:number;readonly coords:readonly (readonly [number,number])[] }) {
    while ((this.vertices + ring.length) * 3 > this.p.length || this.count + triangles.length > this.i.length) this.grow();
    const at = this.vertices, repeat = CLAD_REPEAT_M[clad]!;
    ring.forEach((q, j) => {
      const w = at + j, o = w * 4;
      this.p[w * 3] = q.x - ax; this.p[w * 3 + 1] = y; this.p[w * 3 + 2] = q.z - az; this.n[o] = this.n[o + 2] = this.n[o + 3] = 0; this.n[o + 1] = underside ? -127 : 127;
      this.c[o] = (q.x - ax) / repeat; this.c[o + 1] = (q.z - az) / repeat;
      this.c[o + 2] = underside?.coords[j]?.[0] ?? 0; this.c[o + 3] = underside?.coords[j]?.[1] ?? 0;
      this.k[o] = clad; this.k[o + 1] = underside?.layer ?? 0; this.k[o + 2] = 0; this.k[o + 3] = 1 + 16 * (underside?.lit ?? LIT.never);
      this.t[o] = tint[0]; this.t[o + 1] = tint[1]; this.t[o + 2] = tint[2]; this.t[o + 3] = underside ? 217 : 255;
    });
    // Counter-clockwise in (east, north) as given: already Babylon's front face seen from above.
    if (underside) for(let j=0;j<triangles.length;j+=3){this.i[this.count++]=at+triangles[j]!;this.i[this.count++]=at+triangles[j+2]!;this.i[this.count++]=at+triangles[j+1]!;}
    else for (const k of triangles) this.i[this.count++] = at + k;
    this.vertices += ring.length;
  }
  finish(): FacadeMesh {
    const v = this.vertices;
    return { key: this.key, detail: this.detail, positions: this.p.slice(0, v * 3), normals: this.n.slice(0, v * 4), coords: this.c.slice(0, v * 4), codes: this.k.slice(0, v * 4), tints: this.t.slice(0, v * 4), indices: this.i.slice(0, this.count) };
  }
}
export function facadeBytes(meshes: readonly FacadeMesh[]): number {
  return meshes.reduce((sum, m) => sum + m.positions.byteLength + m.normals.byteLength + m.coords.byteLength + m.codes.byteLength + m.tints.byteLength + m.indices.byteLength, 0);
}
