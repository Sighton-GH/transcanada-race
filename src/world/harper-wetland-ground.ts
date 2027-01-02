/** Retained 30 m native survey around an unnamed real lake and wetland.
 * Only use where the source package terrain is coarse or absent. */
import { LocalFrame, type Geodetic } from './geodesy';
import { SurfaceSampler } from './surface-sampler';
import { HARPER_WETLAND_ROWS as rows, HARPER_WETLAND_COLUMNS as columns, HARPER_WETLAND_POINTS as points, HARPER_WETLAND_WEIGHT as surveyWeight } from './generated/harper-wetland-ground';

export function harperWetlandGroundSampler(id: string, origin: Geodetic): ((x: number, z: number, base: number) => number) | undefined {
  if (id !== 'hwy1-kamloops-salmon-arm-dev-v1') return undefined;
  const frame = new LocalFrame(origin);
  const positions = new Float64Array(points.length), weights = new Float64Array(rows * columns), indices: number[] = [];
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
  for(let r=0;r<rows;r++)for(let c=0;c<columns;c++){
    const i=r*columns+c,j=i*3,p=frame.toLocal({lat:points[j]!,lon:points[j+1]!,height:points[j+2]!});
    positions.set([p.x,p.y,p.z],j); x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);z0=Math.min(z0,p.z);z1=Math.max(z1,p.z);
    weights[i]=surveyWeight[i]!;
    if(r<rows-1&&c<columns-1)indices.push(i,i+columns,i+1,i+1,i+columns,i+columns+1);
  }
  const surface=new SurfaceSampler([{positions,indices}],60);
  return (x,z,base)=>{
    if(x<x0||x>x1||z<z0||z>z1)return base;
    const hit=surface.sample(x,z);if(!hit)return base;
    const t=hit.triangleIndex*3,u=hit.barycentric;
    const w=Math.max(0,Math.min(1,weights[indices[t]!]!*u[0]+weights[indices[t+1]!]!*u[1]+weights[indices[t+2]!]!*u[2]));
    return base+(hit.height-base)*w;
  };
}
