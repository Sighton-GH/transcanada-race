import type { SurfaceMesh } from '../render/world';
import type { Vec3 } from '../vehicles';

/** Only actual drawn triangles can displace a car. Coordinates remain in the route frame across rebases. */
export class WaterSheets {
  private sheets = new Set<(p: Vec3) => number>();
  vx = 0;
  vz = 0;
  add(mesh: SurfaceMesh & {flow?:Float32Array}, anchor: Vec3) {
    const { positions: p, indices } = mesh;
    let left = Infinity, right = -Infinity, low = Infinity, high = -Infinity, top = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      left = Math.min(left,p[i]!); right = Math.max(right,p[i]!); top = Math.max(top,p[i+1]!);
      low = Math.min(low,p[i+2]!); high = Math.max(high,p[i+2]!);
    }
    let last = 0;
    const sample = (point: Vec3) => {
      const x = point.x-anchor.x, z = point.z-anchor.z;
      if (x < left || x > right || z < low || z > high || point.y-anchor.y > top) return -Infinity;
      for (let k = 0; k < indices.length; k += 3) {
        const i = (last+k)%indices.length;
        const a = indices[i]!*3, b = indices[i+1]!*3, c = indices[i+2]!*3;
        const dx = x-p[a]!, dz = z-p[a+2]!, bx = p[b]!-p[a]!, bz = p[b+2]!-p[a+2]!, cx = p[c]!-p[a]!, cz = p[c+2]!-p[a+2]!;
        const det = bx*cz-bz*cx;
        if (Math.abs(det)<1e-8) continue;
        const u = (dx*cz-dz*cx)/det, v = (dz*bx-dx*bz)/det;
        if (u>=0 && v>=0 && u+v<=1) {
          last = i;
          const flow = mesh.flow;
          const at = (axis:number) => flow ? flow[a/3*2+axis]!*(1-u-v)+flow[b/3*2+axis]!*u+flow[c/3*2+axis]!*v : 0;
          this.vx = at(0);
          this.vz = at(1);
          return anchor.y+p[a+1]!*(1-u-v)+p[b+1]!*u+p[c+1]!*v;
        }
      }
      return -Infinity;
    };
    this.sheets.add(sample);
    return () => this.sheets.delete(sample);
  }
  depth(point: Vec3) {
    this.vx = this.vz = 0;
    let level = -Infinity;
    for (const sample of this.sheets) level = Math.max(level,sample(point));
    return Math.max(0,level-point.y);
  }
}

export function immersion(depth: number, speed: number, seconds: number) {
  const fraction = Math.min(1,depth/.85);
  return { drag: Math.min(12, fraction*(.65+.26*speed)),
    buoyancy: fraction*1.25*Math.max(0,Math.min(1,(4-seconds)/2)) };
}
