/** Retained native 1 m terrain around the unnamed mapped Fraser tributary at km 232.332.
 * The detailed ground mesh ends here. Restore only that bounded fallback and
 * prevent the much lower main-river datum from excavating the tributary bank.
 * Neither operation assigns a water level or changes the mapped water outline. */
import { LocalFrame, type Geodetic } from './geodesy';
import { SurfaceSampler } from './surface-sampler';
import { FRASER_232_ROWS as rows, FRASER_232_COLUMNS as columns, FRASER_232_POINTS as points } from './generated/fraser-232-tributary';

export function fraser232Survey(origin: Geodetic) {
  const frame=new LocalFrame(origin),positions=new Float64Array(points.length),weights=new Float64Array(rows*columns),indices:number[]=[];
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
  for(let r=0;r<rows;r++) for(let c=0;c<columns;c++){
    const i=r*columns+c,j=i*3,p=frame.toLocal({lat:points[j]!,lon:points[j+1]!,height:points[j+2]!});
    positions.set([p.x,p.y,p.z],j);
    x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);z0=Math.min(z0,p.z);z1=Math.max(z1,p.z);
    const t=Math.min(1,Math.min(r,c,rows-1-r,columns-1-c)/4);weights[i]=t*t*(3-2*t);
    if(r<rows-1&&c<columns-1)indices.push(i,i+columns,i+1,i+1,i+columns,i+columns+1);
  }
  const surface=new SurfaceSampler([{positions,indices}],16);
  const sample=(x:number,z:number)=>{
    if(x<x0||x>x1||z<z0||z>z1)return;
    const hit=surface.sample(x,z);if(!hit)return;
    const i=hit.triangleIndex*3,u=hit.barycentric;
    const weight=Math.max(0,Math.min(1,weights[indices[i]!]!*u[0]+weights[indices[i+1]!]!*u[1]+weights[indices[i+2]!]!*u[2]));
    return {height:hit.height,weight};
  };
  return {
    ground:(x:number,z:number,base:number)=>{const hit=sample(x,z);return hit?base+(hit.height-base)*hit.weight:base;},
    excavation:(x:number,z:number,y:number,down:number)=>{
      if(down<=0)return down;const hit=sample(x,z);if(!hit)return down;
      const allowed=Math.max(0,y-hit.height+5);
      return down-Math.max(0,down-allowed)*hit.weight;
    }
  };
}
