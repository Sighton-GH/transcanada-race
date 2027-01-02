import { LocalFrame, type Geodetic } from './geodesy';
import { SurfaceSampler } from './surface-sampler';
import { SCHKAM_BANK_ROWS as rows, SCHKAM_BANK_COLUMNS as columns, SCHKAM_BANK_POINTS as points } from './generated/schkam-lake-bank';

/** A bounded native 30m terrain survey around the complete Schkam Lake source
 * outline. The lake level is estimated independently. Cap only procedural
 * downward dry-bank excavation, never raise or alter the original ground.
 * The outer two native cells fade to the ordinary bank rules. */
let cached: { origin: Geodetic; limit: (x:number,z:number,y:number,down:number)=>number }|undefined;
export function schkamLakeBank(origin:Geodetic){
 if(cached&&cached.origin.lat===origin.lat&&cached.origin.lon===origin.lon&&cached.origin.height===origin.height)return cached.limit;
 const frame=new LocalFrame(origin),positions=new Float64Array(points.length),weights=new Float64Array(rows*columns),indices:number[]=[];
 let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
 for(let r=0;r<rows;r++)for(let c=0;c<columns;c++){
  const i=r*columns+c,j=i*3,p=frame.toLocal({lat:points[j]!,lon:points[j+1]!,height:points[j+2]!});positions.set([p.x,p.y,p.z],j);
  x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);z0=Math.min(z0,p.z);z1=Math.max(z1,p.z);
  const t=Math.min(1,Math.min(r,c,rows-1-r,columns-1-c)/2);weights[i]=t*t*(3-2*t);
  if(r<rows-1&&c<columns-1)indices.push(i,i+columns,i+1,i+1,i+columns,i+columns+1);
 }
 const source=new SurfaceSampler([{positions,indices}],32);
 const limit=(x:number,z:number,y:number,down:number)=>{
  if(down<=0||x<x0||x>x1||z<z0||z>z1)return down;
  const hit=source.sample(x,z);if(!hit)return down;
  const i=hit.triangleIndex*3,u=hit.barycentric;
  const weight=Math.max(0,Math.min(1,weights[indices[i]!]!*u[0]+weights[indices[i+1]!]!*u[1]+weights[indices[i+2]!]!*u[2]));
  // As with the established native Fraser bank cap, allow modest survey
  // uncertainty and ordinary bed cutting, not a deep artificial dry gorge.
  const allowed=Math.max(0,y-hit.height+5);
  return down-Math.max(0,down-allowed)*weight;
 };
 cached={origin:{...origin},limit};return limit;
}
