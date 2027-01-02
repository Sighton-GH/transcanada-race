/** Pinned native HRDEM bare-earth survey at Petch Creek, upstream of the highway.
 * The existing terrain triangles are demonstrably too high there; this
 * narrowly replaces their elevations, not their plan geometry, before the
 * normal road formation and inland-water generators run. */
import { LocalFrame } from './geodesy';
import { SurfaceSampler } from './surface-sampler';
import type { WorldRoute } from './route';
import { PETCH_CREEK_ROWS as rows, PETCH_CREEK_COLUMNS as columns, PETCH_CREEK_POINTS as points } from './generated/petch-creek-ground';

export function petchCreekGround(route: WorldRoute) {
  const frame=new LocalFrame(route.frame.origin),positions=new Float64Array(points.length),weights=new Float64Array(rows*columns),indices:number[]=[];
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
  for(let r=0;r<rows;r++)for(let c=0;c<columns;c++){
    const i=r*columns+c,j=i*3,p=frame.toLocal({lat:points[j]!,lon:points[j+1]!,height:points[j+2]!});
    positions.set([p.x,p.y,p.z],j);
    x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);z0=Math.min(z0,p.z);z1=Math.max(z1,p.z);
    const t=Math.min(1,Math.min(r,c,rows-1-r,columns-1-c)/6);weights[i]=t*t*(3-2*t);
    if(r<rows-1&&c<columns-1)indices.push(i,i+columns,i+1,i+1,i+columns,i+columns+1);
  }
  const surface=new SurfaceSampler([{positions,indices}],16);
  return (x:number,z:number,base:number) => {
    if(x<x0||x>x1||z<z0||z>z1)return base;
    const hit=surface.sample(x,z);if(!hit)return base;
    // Keep existing highway formation and the mapped culvert approach intact.
    const distance=route.project(x,z,58800,500).distance;
    const t=Math.max(0,Math.min(1,(distance-12)/12));
    const edge=hit.triangleIndex*3,u=hit.barycentric;
    const weight=Math.max(0,Math.min(1,weights[indices[edge]!]!*u[0]+weights[indices[edge+1]!]!*u[1]+weights[indices[edge+2]!]!*u[2]));
    return base+(hit.height-base)*weight*t*t*(3-2*t);
  };
}
