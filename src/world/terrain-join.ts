import type { Vec3 } from '../vehicles';

interface Patch {
  mesh: { positions: Float32Array };
  anchor: Vec3;
}

/** Neighbouring tiles are graded in separate local frames. Match coincident
 * survey points before creating either the incoming collider or its visual mesh.
 * Only visit the original ground grid, never bridge, skirt or tunnel vertices. */
export function joinTerrain(incoming: Patch, neighbour: Patch, count: number, otherCount: number) {
  const a = incoming.mesh.positions, b = neighbour.mesh.positions;
  const dx = neighbour.anchor.x - incoming.anchor.x, dy = neighbour.anchor.y - incoming.anchor.y;
  const dz = neighbour.anchor.z - incoming.anchor.z;
  const points = new Map<number, number>();
  const key = (x: number, z: number) => Math.round(x*10)*1e7 + Math.round(z*10);
  for (let i=0; i<otherCount; i+=3) points.set(key(b[i]!+dx,b[i+2]!+dz),i);
  for (let i=0; i<count; i+=3) {
    const j = points.get(key(a[i]!,a[i+2]!));
    if (j===undefined) continue;
    const x=b[j]!+dx, y=b[j+1]!+dy, z=b[j+2]!+dz;
    if (Math.hypot(a[i]!-x,a[i+2]!-z)>.02 || Math.abs(a[i+1]!-y)>1.5) continue;
    a[i]=x; a[i+1]=y; a[i+2]=z;
  }
}
