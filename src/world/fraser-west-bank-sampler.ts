/** Native 30 m survey for the steep west side of the Fraser near km 223.375.
 * The 500 m fallback missed the gorge floor; retain all detailed corridor
 * terrain, and fade this bounded correction at the perimeter. */
import { LocalFrame, type Geodetic } from './geodesy';
import { SurfaceSampler } from './surface-sampler';
import { FRASER_WEST_ROWS, FRASER_WEST_COLUMNS, FRASER_WEST_POINTS, FRASER_WEST_WEIGHT } from './generated/fraser-west-bank';
import { FRASER_228_ROWS, FRASER_228_COLUMNS, FRASER_228_POINTS, FRASER_228_WEIGHT } from './generated/fraser-228-bank';

export function fraserWestBankSampler(id: string, origin: Geodetic): ((x: number, z: number, base: number) => number) | undefined {
  if (id !== 'hwy1-hope-cache-creek-dev-v1') return undefined;
  return bankSurvey(origin, FRASER_WEST_ROWS, FRASER_WEST_COLUMNS, FRASER_WEST_POINTS, FRASER_WEST_WEIGHT);
}

/** Additional retained MRDEM window near km228: source where the coarse
 * fallback misses the bank, outside the detailed road strip. */
export function fraser228BankSampler(id:string,origin:Geodetic){
  if(id!=='hwy1-hope-cache-creek-dev-v1')return undefined;
  return bankSurvey(origin,FRASER_228_ROWS,FRASER_228_COLUMNS,FRASER_228_POINTS,FRASER_228_WEIGHT);
}

function bankSurvey(origin:Geodetic, rows:number,columns:number,points:readonly number[],surveyWeight:readonly number[]):(x:number,z:number,base:number)=>number{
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
