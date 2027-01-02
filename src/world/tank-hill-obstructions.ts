import type {Vec3} from './geodesy';
import type {IndexedSurface} from './surface-sampler';
import type {VehicleDefinition} from '../vehicles/types';
import {THING_STRIDE} from './solid-land';
export type TankHillBody=Pick<VehicleDefinition,'lengthM'|'widthM'|'heightM'|'cogHeightM'>;
interface Obstacle {x:number;z:number;y0:number;y1:number;a:number;b:number;angle:number;triangle?:readonly Vec3[]}
const CELL=16;
function overlap(p:Vec3,heading:number,length:number,width:number,o:Obstacle){
 const dx=o.x-p.x,dz=o.z-p.z,fx=Math.sin(heading),fz=Math.cos(heading),rx=fz,rz=-fx,ox=Math.cos(o.angle),oz=Math.sin(o.angle),qx=-oz,qz=ox;
 for(const [x,z] of [[fx,fz],[rx,rz],[ox,oz],[qx,qz]] as const){
  const dist=Math.abs(dx*x+dz*z),ours=length*Math.abs(fx*x+fz*z)+width*Math.abs(rx*x+rz*z),theirs=o.a*Math.abs(ox*x+oz*z)+o.b*Math.abs(qx*x+qz*z);
  if(dist>ours+theirs)return false;
 }
 return true;
}
/** Exact triangle versus the upright oriented body envelope after broad SAT.
 * A diagonal long retaining-wall triangle's axis-aligned bounding box is
 * not the wall itself and may extend several metres into a valid lane. */
function triangleHits(triangle:readonly Vec3[],p:Vec3,heading:number,a:number,b:number,y0:number,y1:number):boolean{
 const fx=Math.sin(heading),fz=Math.cos(heading),rx=fz,rz=-fx;
 let poly=triangle.map(q=>({x:(q.x-p.x)*fx+(q.z-p.z)*fz,y:q.y,z:(q.x-p.x)*rx+(q.z-p.z)*rz}));
 const planes:ReadonlyArray<readonly ['x'|'y'|'z',number,number]>=[['x',1,a],['x',-1,a],['z',1,b],['z',-1,b],['y',1,y1],['y',-1,-y0]];
 for(const [axis,sign,limit] of planes){
  const out:Vec3[]=[];if(!poly.length)return false;
  for(let i=0;i<poly.length;i++){
   const q=poly[i]!,r=poly[(i+1)%poly.length]!,dq=sign*q[axis]-limit,dr=sign*r[axis]-limit;
   if(dq<=0)out.push(q);
   if((dq<0&&dr>0)||(dq>0&&dr<0)){const t=dq/(dq-dr);out.push({x:q.x+(r.x-q.x)*t,y:q.y+(r.y-q.y)*t,z:q.z+(r.z-q.z)*t});}
  }
  poly=out;
 }
 return poly.length>0;
}
/** Conservative broad-phase witness against actual corrected structure and
 * solid-land buffers. It is only a fail-closed migration gate, never a
 * substitute for live vehicle collision. Triangle AABBs include vertical
 * walls, unlike a height-only sampler. */
export function tankHillObstacleCheck(mesh:IndexedSurface|undefined,solids:ArrayLike<number>|undefined){
 const rows:Obstacle[]=[],cells=new Map<string,number[]>();
 const add=(o:Obstacle)=>{
  const i=rows.length;rows.push(o);const c=Math.abs(Math.cos(o.angle)),s=Math.abs(Math.sin(o.angle)),rx=o.a*c+o.b*s,rz=o.a*s+o.b*c;
  for(let x=Math.floor((o.x-rx)/CELL);x<=Math.floor((o.x+rx)/CELL);x++)for(let z=Math.floor((o.z-rz)/CELL);z<=Math.floor((o.z+rz)/CELL);z++){
   const key=x+','+z,cell=cells.get(key);if(cell)cell.push(i);else cells.set(key,[i]);
  }
 };
 if(mesh)for(let i=0;i<mesh.indices.length;i+=3){
  const a=mesh.indices[i]!*3,b=mesh.indices[i+1]!*3,c=mesh.indices[i+2]!*3,p=mesh.positions,
   x0=Math.min(p[a]!,p[b]!,p[c]!),x1=Math.max(p[a]!,p[b]!,p[c]!),z0=Math.min(p[a+2]!,p[b+2]!,p[c+2]!),z1=Math.max(p[a+2]!,p[b+2]!,p[c+2]!);
  add({x:(x0+x1)/2,z:(z0+z1)/2,y0:Math.min(p[a+1]!,p[b+1]!,p[c+1]!),y1:Math.max(p[a+1]!,p[b+1]!,p[c+1]!),a:(x1-x0)/2,b:(z1-z0)/2,angle:0,triangle:[a,b,c].map(k=>({x:p[k]!,y:p[k+1]!,z:p[k+2]!}))});
 }
 if(solids)for(let i=0;i<solids.length;i+=THING_STRIDE)add({x:solids[i]!,z:solids[i+2]!,y0:solids[i+1]!-solids[i+6]!,y1:solids[i+1]!+solids[i+5]!,a:solids[i+3]!||solids[i+4]!,b:solids[i+4]!,angle:solids[i+7]!});
 return (p:Vec3,heading:number,def?:TankHillBody)=>{
  const a=(def?.lengthM??4.8)/2+.25,b=(def?.widthM??2)/2+.08,r=Math.hypot(a,b),lo=p.y-(def?.cogHeightM??.5)-.06,hi=lo+(def?.heightM??1.8)+.15,seen=new Set<number>();
  for(let x=Math.floor((p.x-r)/CELL);x<=Math.floor((p.x+r)/CELL);x++)for(let z=Math.floor((p.z-r)/CELL);z<=Math.floor((p.z+r)/CELL);z++){
   for(const i of cells.get(x+','+z)??[]){
    if(seen.has(i))continue;seen.add(i);const o=rows[i]!;
    // Mere contact with the support surface below the tyres is not a
    // body collision. A wall, thin roof or slab inside the body is.
    if(o.y1<=lo+.08||o.y0>=hi-.08)continue;
    if(overlap(p,heading,a,b,o)&&(!o.triangle||triangleHits(o.triangle,p,heading,a,b,lo+.08,hi-.08)))return true;
   }
  }
  return false;
 };
}
