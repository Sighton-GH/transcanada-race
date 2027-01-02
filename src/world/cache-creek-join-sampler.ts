/** The two independently compiled 500 m fallback grids differ sharply at Cache Creek's
 * far terrain join. Use one retained, licensed native 30 m survey crop in both frames.
 * The existing detailed road-strip survey still takes precedence; this only augments
 * TerrainGrid's coarse fallback on the southern far hillside, and fades to the original
 * grid across the outer 240 m and the bounded road-distance transition. */
import { LocalFrame, type Geodetic } from './geodesy';
import { SurfaceSampler } from './surface-sampler';
import { CACHE_CREEK_JOIN_ROWS as rows, CACHE_CREEK_JOIN_COLUMNS as columns, CACHE_CREEK_JOIN_POINTS as points, CACHE_CREEK_JOIN_WEIGHT as surveyWeight } from './generated/cache-creek-join-ground';

const feather = 8;
const relevant = new Set(['hwy1-hope-cache-creek-development', 'hwy1-cache-creek-kamloops-development']);
export function cacheCreekJoinSampler(id: string, source: string, origin: Geodetic): ((x: number, z: number, base: number) => number) | undefined {
  if (!relevant.has(id) || source !== 'nrcan-mrdem-30-dtm') return undefined;
  const frame = new LocalFrame(origin);
  const positions = new Float64Array(points.length), weights = new Float64Array(rows * columns), indices: number[] = [];
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
  for(let r=0;r<rows;r++)for(let c=0;c<columns;c++){
    const i=r*columns+c,j=i*3,p=frame.toLocal({lat:points[j]!,lon:points[j+1]!,height:points[j+2]!});
    positions.set([p.x,p.y,p.z],j); x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);z0=Math.min(z0,p.z);z1=Math.max(z1,p.z);
    const t=Math.min(1,Math.min(r,c,rows-1-r,columns-1-c)/feather);weights[i]=t*t*(3-2*t)*surveyWeight[i]!;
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
