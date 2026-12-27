import { SurfaceSampler } from '../world/surface-sampler';
import type { SurfaceMesh } from '../render/world';
import type { Vec3 } from '../vehicles';

/** Only actual drawn triangles can displace a car. Coordinates remain in the route frame across rebases. */
export class WaterSheets {
  private sheets = new Set<(p: Vec3, level: number) => number>();
  vx = 0;
  vz = 0;
  add(mesh: SurfaceMesh & {flow?:Float32Array}, anchor: Vec3) {
    const { positions: p, indices } = mesh;
    let left = Infinity, right = -Infinity, low = Infinity, high = -Infinity, top = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      left = Math.min(left,p[i]!); right = Math.max(right,p[i]!); top = Math.max(top,p[i+1]!);
      low = Math.min(low,p[i+2]!); high = Math.max(high,p[i+2]!);
    }
    // Only index sheets whose bounding box an off-road car actually enters.
    let grid: SurfaceSampler | undefined;
    const sample = (point: Vec3, level: number) => {
      const x = point.x-anchor.x, z = point.z-anchor.z;
      if (x < left || x > right || z < low || z > high || point.y-anchor.y > top) return level;
      grid ??= new SurfaceSampler([mesh],48);
      const hit = grid.sample(x,z,level-anchor.y);
      if (!hit) return level;
      const offset = hit.triangleIndex*3;
      const a = indices[offset]!*2, b = indices[offset+1]!*2, c = indices[offset+2]!*2;
      const [u,v,w] = hit.barycentric, flow = mesh.flow;
      this.vx = flow ? flow[a]!*u+flow[b]!*v+flow[c]!*w : 0;
      this.vz = flow ? flow[a+1]!*u+flow[b+1]!*v+flow[c+1]!*w : 0;
      return hit.height+anchor.y;
    };
    this.sheets.add(sample);
    return () => this.sheets.delete(sample);
  }
  depth(point: Vec3) {
    this.vx = this.vz = 0;
    let level = point.y;
    for (const sample of this.sheets) level = sample(point,level);
    return Math.max(0,level-point.y);
  }
}

export function immersion(depth: number, speed: number, seconds: number) {
  const fraction = Math.min(1,depth/.85);
  return { drag: Math.min(12, fraction*(.65+.26*speed)),
    buoyancy: fraction*1.25*Math.max(0,Math.min(1,(4-seconds)/2)) };
}
