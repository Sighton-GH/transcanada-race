import type { Vec3 } from './geodesy';

export interface IndexedSurface { positions: ArrayLike<number>; indices: ArrayLike<number> }
export interface SurfacePoint { height: number; normal: Vec3; surfaceIndex: number; triangleIndex: number; barycentric: readonly [number, number, number] }
const MOST_SQUARES = 1 << 18;
/** A question this close outside a triangle still counts as on it; more where the numbers are so large that a short float rounds further. */
const BORDER_M = 1e-3, ROUNDING = 2.4e-7;
/** Exact barycentric height on immutable, rendered triangle buffers; no raster-height substitute. */
export class SurfaceSampler {
  /** Every triangle's surface and its place in that surface's indices, in reading order. */
  private readonly surfaceOf: Uint16Array;
  private readonly offsetOf: Uint32Array;
  /** Triangles by square: those of square c are list[start[c]] to list[start[c + 1]]. Flat arrays, because a tile makes ten of these and thousands of small lists would each wait for the garbage collector. */
  private start = new Uint32Array(2);
  private list = new Uint32Array(0);
  /** Each triangle's west, east, north and south side: most of a square's triangles are passed over by these alone. */
  private readonly box: Float32Array;
  private cell: number; private x0 = 0; private z0 = 0; private wide = 0; private deep = 0;
  constructor(readonly surfaces: readonly IndexedSurface[], readonly cellSizeM = 128) {
    if (!Number.isFinite(cellSizeM) || cellSizeM < 1) throw new Error('Invalid surface sampler cell size');
    let count = 0;
    for (const { positions, indices } of surfaces) { if (positions.length % 3 || indices.length % 3) throw new Error('Invalid indexed surface'); count += indices.length / 3; }
    this.cell = cellSizeM; this.surfaceOf = new Uint16Array(count); this.offsetOf = new Uint32Array(count); const box = this.box = new Float32Array(count * 4); if (!count) return;
    let id = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let k = 0; k < surfaces.length; k++) {
      const { positions, indices } = surfaces[k]!, size = positions.length / 3;
      for (let offset = 0; offset < indices.length; offset += 3, id++) {
        const i = indices[offset]!, j = indices[offset + 1]!, l = indices[offset + 2]!;
        if (!(Number.isInteger(i) && Number.isInteger(j) && Number.isInteger(l) && i >= 0 && j >= 0 && l >= 0 && i < size && j < size && l < size)) throw new Error('Invalid surface triangle index');
        const a = i * 3, b = j * 3, c = l * 3, ax = positions[a]!, bx = positions[b]!, cx = positions[c]!, az = positions[a + 2]!, bz = positions[b + 2]!, cz = positions[c + 2]!;
        if (!Number.isFinite(ax + bx + cx + az + bz + cz + positions[a + 1]! + positions[b + 1]! + positions[c + 1]!)) throw new Error('Nonfinite surface coordinate');
        this.surfaceOf[id] = k; this.offsetOf[id] = offset;
        const o = id * 4; minX = Math.min(minX, box[o] = Math.min(ax, bx, cx)); maxX = Math.max(maxX, box[o + 1] = Math.max(ax, bx, cx)); minZ = Math.min(minZ, box[o + 2] = Math.min(az, bz, cz)); maxZ = Math.max(maxZ, box[o + 3] = Math.max(az, bz, cz));
      }
    }
    // Squares about as wide as the triangles themselves, never wider than asked: a road's strip in squares of 128 m would hold
    // a thousand triangles for every question. A triangle on a square's border belongs to both, so the size changes no answer.
    let spread = 0; const border = Math.max(BORDER_M, Math.max(-minX, maxX, -minZ, maxZ) * ROUNDING);
    for (let o = 0; o < box.length; o += 4) { spread += Math.max(box[o + 1]! - box[o]!, box[o + 3]! - box[o + 2]!); box[o]! -= border; box[o + 1]! += border; box[o + 2]! -= border; box[o + 3]! += border; }
    minX -= 2 * border; minZ -= 2 * border; maxX += 2 * border; maxZ += 2 * border; this.cell = Math.min(cellSizeM, Math.max(1, spread / count * 1.5));
    // Squares grow where a surface is spread so wide that most of them would be empty, or so uneven that its large triangles would be in very many.
    for (;; this.cell *= 2) {
      const { cell } = this; this.x0 = Math.floor(minX / cell); this.z0 = Math.floor(minZ / cell); this.wide = Math.floor(maxX / cell) - this.x0 + 1; this.deep = Math.floor(maxZ / cell) - this.z0 + 1;
      if (this.wide * this.deep > MOST_SQUARES) continue;
      let entries = 0; for (let o = 0; o < box.length; o += 4) entries += (Math.floor(box[o + 1]! / cell) - Math.floor(box[o]! / cell) + 1) * (Math.floor(box[o + 3]! / cell) - Math.floor(box[o + 2]! / cell) + 1);
      if (entries <= count * 8 + 1024 || cell >= cellSizeM) break;
    }
    const { cell, x0, z0, wide } = this, start = this.start = new Uint32Array(wide * this.deep + 1);
    const each = (put: (square: number, id: number) => void) => {
      for (let t = 0, o = 0; t < count; t++, o += 4) for (let i = Math.floor(box[o]! / cell) - x0, i1 = Math.floor(box[o + 1]! / cell) - x0; i <= i1; i++) for (let j = Math.floor(box[o + 2]! / cell) - z0, j1 = Math.floor(box[o + 3]! / cell) - z0; j <= j1; j++) put(j * wide + i, t);
    };
    each(square => { start[square + 1]!++; });
    for (let c = 1; c < start.length; c++) start[c]! += start[c - 1]!;
    const list = this.list = new Uint32Array(start[start.length - 1]!), next = start.slice(0, -1);
    each((square, t) => { list[next[square]!++] = t; });
  }
  sampleHeight(x: number, z: number, minHeight = -Infinity, maxHeight = Infinity): number | undefined { return this.find(x, z, minHeight, maxHeight) < 0 ? undefined : this.height; }
  sample(x: number, z: number, minHeight = -Infinity, maxHeight = Infinity): SurfacePoint | undefined {
    const id = this.find(x, z, minHeight, maxHeight); if (id < 0) return undefined;
    const surfaceIndex = this.surfaceOf[id]!, offset = this.offsetOf[id]!, { positions: p, indices } = this.surfaces[surfaceIndex]!, a = indices[offset]! * 3, b = indices[offset + 1]! * 3, c = indices[offset + 2]! * 3;
    const ax = p[b]! - p[a]!, ay = p[b + 1]! - p[a + 1]!, az = p[b + 2]! - p[a + 2]!, bx = p[c]! - p[a]!, by = p[c + 1]! - p[a + 1]!, bz = p[c + 2]! - p[a + 2]!;
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, length = Math.hypot(nx, ny, nz);
    return { height: this.height, normal: { x: nx / length, y: ny / length, z: nz / length }, surfaceIndex, triangleIndex: offset / 3, barycentric: [this.u, this.v, 1 - this.u - this.v] };
  }
  /** Exact finite ray against the same indexed triangles. Historical
   * articulated-wheel support cannot be inferred from a vertical height
   * sample when the actual suspension ray leans across a triangle edge. */
  ray(origin:Vec3,direction:Vec3,length:number):{distance:number;normal:Vec3;surfaceIndex:number;triangleIndex:number}|undefined{
    if(!Number.isFinite(origin.x+origin.y+origin.z+direction.x+direction.y+direction.z+length)||length<0||Math.abs(Math.hypot(direction.x,direction.y,direction.z)-1)>1e-5)return;
    const endX=origin.x+direction.x*length,endZ=origin.z+direction.z*length,cell=this.cell;
    const x0=Math.max(0,Math.floor(Math.min(origin.x,endX)/cell)-this.x0),x1=Math.min(this.wide-1,Math.floor(Math.max(origin.x,endX)/cell)-this.x0),
      z0=Math.max(0,Math.floor(Math.min(origin.z,endZ)/cell)-this.z0),z1=Math.min(this.deep-1,Math.floor(Math.max(origin.z,endZ)/cell)-this.z0);
    const seen=new Set<number>();let hit:{distance:number;normal:Vec3;surfaceIndex:number;triangleIndex:number}|undefined;
    for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){
      const square=z*this.wide+x;
      for(let k=this.start[square]!;k<this.start[square+1]!;k++){
        const id=this.list[k]!;if(seen.has(id))continue;seen.add(id);
        const surfaceIndex=this.surfaceOf[id]!,offset=this.offsetOf[id]!,{positions:p,indices:f}=this.surfaces[surfaceIndex]!,a=f[offset]!*3,b=f[offset+1]!*3,c=f[offset+2]!*3;
        const ux=p[b]!-p[a]!,uy=p[b+1]!-p[a+1]!,uz=p[b+2]!-p[a+2]!,vx=p[c]!-p[a]!,vy=p[c+1]!-p[a+1]!,vz=p[c+2]!-p[a+2]!;
        const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,area=Math.hypot(nx,ny,nz),den=nx*direction.x+ny*direction.y+nz*direction.z;
        if(area<1e-9||Math.abs(den)<area*1e-10)continue;
        const t=(nx*(p[a]!-origin.x)+ny*(p[a+1]!-origin.y)+nz*(p[a+2]!-origin.z))/den;
        if(t<0||t>length||hit&&t>=hit.distance)continue;
        const wx=origin.x+direction.x*t-p[a]!,wy=origin.y+direction.y*t-p[a+1]!,wz=origin.z+direction.z*t-p[a+2]!;
        const uu=ux*ux+uy*uy+uz*uz,uv=ux*vx+uy*vy+uz*vz,vv=vx*vx+vy*vy+vz*vz,wu=wx*ux+wy*uy+wz*uz,wv=wx*vx+wy*vy+wz*vz,det=uu*vv-uv*uv;
        if(det<1e-12)continue;
        const s=(vv*wu-uv*wv)/det,r=(uu*wv-uv*wu)/det;
        if(s< -1e-7||r< -1e-7||s+r>1+1e-7)continue;
        hit={distance:t,normal:{x:nx/area,y:ny/area,z:nz/area},surfaceIndex,triangleIndex:offset/3};
      }
    }
    return hit;
  }
  /** What `find` found last. */
  private height = 0; private u = 0; private v = 0;
  /** The highest triangle under or over a point within the heights asked for, or -1. */
  private find(x: number, z: number, minHeight: number, maxHeight: number): number {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return -1;
    const i = Math.floor(x / this.cell) - this.x0, j = Math.floor(z / this.cell) - this.z0; if (i < 0 || j < 0 || i >= this.wide || j >= this.deep) return -1;
    const { list, box } = this, square = j * this.wide + i, end = this.start[square + 1]!; let found = -1;
    for (let k = this.start[square]!; k < end; k++) {
      const id = list[k]!, o = id * 4; if (x < box[o]! || x > box[o + 1]! || z < box[o + 2]! || z > box[o + 3]!) continue;
      const { positions: p, indices } = this.surfaces[this.surfaceOf[id]!]!, offset = this.offsetOf[id]!;
      const a = indices[offset]! * 3, b = indices[offset + 1]! * 3, c = indices[offset + 2]! * 3;
      const denominator = (p[b + 2]! - p[c + 2]!) * (p[a]! - p[c]!) + (p[c]! - p[b]!) * (p[a + 2]! - p[c + 2]!);
      if (Math.abs(denominator) < 1e-10) continue;
      const u = ((p[b + 2]! - p[c + 2]!) * (x - p[c]!) + (p[c]! - p[b]!) * (z - p[c + 2]!)) / denominator;
      const v = ((p[c + 2]! - p[a + 2]!) * (x - p[c]!) + (p[a]! - p[c]!) * (z - p[c + 2]!)) / denominator;
      const w = 1 - u - v;
      if (u < -1e-7 || v < -1e-7 || w < -1e-7) continue;
      const height = u * p[a + 1]! + v * p[b + 1]! + w * p[c + 1]!;
      if (height < minHeight || height > maxHeight || (found >= 0 && this.height >= height)) continue;
      found = id; this.height = height; this.u = u; this.v = v;
    }
    return found;
  }
}

export function mergeSurfaces(surfaces: readonly IndexedSurface[]): { positions: Float32Array; indices: Uint32Array } {
  const positions = new Float32Array(surfaces.reduce((sum, surface) => sum + surface.positions.length, 0));
  const indices = new Uint32Array(surfaces.reduce((sum, surface) => sum + surface.indices.length, 0));
  let positionOffset = 0, indexOffset = 0;
  for (const surface of surfaces) {
    positions.set(surface.positions, positionOffset);
    for (let i = 0; i < surface.indices.length; i++) indices[indexOffset + i] = surface.indices[i]! + positionOffset / 3;
    positionOffset += surface.positions.length; indexOffset += surface.indices.length;
  }
  return { positions, indices };
}
