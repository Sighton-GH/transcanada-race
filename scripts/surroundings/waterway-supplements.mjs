/** Additional pinned OSM river centrelines for gaps where the area extract has
 * no water polygon. Modelled width is labelled in the source record; retain
 * the nodes, clipped into the same cells as any other mapped brook. */
import { CELL_M,STEP_M,clipLine,packPoints } from './land-common.mjs';
import { LAND } from '../../src/world/land-classes.ts';
const PAD=24;
function unpack(flat,ox,oz){const out=[];let x=0,z=0;for(let i=0;i<flat.length;i+=2){x+=flat[i];z+=flat[i+1];out.push([ox+x*STEP_M,oz+z*STEP_M]);}return out;}
function inside(p,ring){let yes=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])yes=!yes;}return yes;}
function near(p,line){for(let k=1;k<line.length;k++){const a=line[k-1],b=line[k],dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/(dx*dx+dz*dz||1)));if(Math.hypot(p[0]-a[0]-dx*t,p[1]-a[1]-dz*t)<1.5)return true;}return false;}
function densify(points){const out=[points[0]];for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i],n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/5));for(let j=1;j<=n;j++)out.push([a[0]+(b[0]-a[0])*j/n,a[1]+(b[1]-a[1])*j/n]);}return out;}
export function supplementWaterways(route,cells,records){
 const changes=[];
 for(const record of records){
  if(route.id!==record.routeId)continue;
  if(record.tags.waterway!=='river'||!Number.isSafeInteger(record.wayId)||!Number.isFinite(record.halfWidthM)||record.halfWidthM<=0||record.halfWidthM>12||!record.widthEvidence||record.points.length<2)throw Error('Invalid pinned waterway supplement '+record.wayId);
  if(record.points.some(([id,lat,lon])=>!Number.isSafeInteger(id)||!Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lon)||Math.abs(lon)>180))throw Error('Invalid OSM node '+record.wayId);
  const points=record.points.map(([,lat,lon])=>{const {x,z}=route.frame.toLocal({lat,lon,height:route.frame.origin.height});return [x,z];}),segments=densify(points);
  for(const [key,c] of Object.entries(cells)){
   const ox=c.i*CELL_M,oz=c.j*CELL_M,clipped=clipLine(segments,ox-PAD,oz-PAD,ox+CELL_M+PAD,oz+CELL_M+PAD);if(!clipped.length)continue;
   const water=c.land.filter(a=>a[0]===LAND.water).map(a=>a[1].map(r=>unpack(r,ox,oz))),existing=c.rivers.map(r=>unpack(r[1],ox,oz));
   const runs=[];
   for(const line of clipped){let run=[];for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    // Existing polygon (with holes) or the same mapped centreline takes precedence.
    const covered=water.some(rings=>rings.reduce((f,r)=>f!==inside(mid,r),false))||existing.some(l=>near(mid,l));
    if(covered){if(run.length>1)runs.push(run);run=[];continue;}
    if(!run.length)run.push(a);run.push(b);
   }if(run.length>1)runs.push(run);}
   let count=0,metres=0;
   for(const run of runs){const packed=packPoints(run,ox,oz);if(packed.length<=2)continue;c.rivers.push([Math.round(record.halfWidthM*10),packed]);count++;for(let i=1;i<run.length;i++)metres+=Math.hypot(run[i][0]-run[i-1][0],run[i][1]-run[i-1][1]);}
   if(count)changes.push({way:record.wayId,key,count,metres});
  }
 }
 return changes;
}
