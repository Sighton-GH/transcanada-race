import type {Surface} from './roadside-damage';
import type {Vec3} from '../vehicles';

export const rubble:{x:number;y:number;z:number;vx:number;vz:number;kind:Surface;time:number;wind:number}[]=[];
export function scatter(p:Vec3,n:Vec3,kind:Surface,strength:number){
 const count=Math.min(12,Math.floor(strength*.6));
 for(let i=0;i<count;i++){
  if(rubble.length===96)rubble.shift();
  const u=Math.sin(i*73+p.x)*1.25,v=.15+i*.09;
  rubble.push({x:p.x+n.z*u+n.x*v,y:p.y-.55,z:p.z-n.x*u+n.z*v,vx:n.x*v,vz:n.z*v,kind,time:0,wind:0});
 }
}
export function sweep(p:Vec3,heading:number,speed:number,dt:number,wind:number){
 let drag=0;
 for(const r of rubble){
  const dx=r.x-p.x,dz=r.z-p.z;
  r.time+=dt;r.wind+=wind*dt*.16;
  if(Math.abs(r.y-p.y)<1.6&&dx*dx+dz*dz<3.6&&Math.abs(speed)>1&&r.time>.15){
   const s=Math.sin(heading),c=Math.cos(heading),side=dx*c-dz*s<0?-1:1;
   r.vx=s*speed*.31+c*side*3;r.vz=c*speed*.31-s*side*3;
   drag+=r.kind==='glass'?.04:.42;
  }
  r.x+=r.vx*dt;r.z+=r.vz*dt;
  r.vx*=Math.max(0,1-3*dt);r.vz*=Math.max(0,1-3*dt);
 }
 return Math.min(1.6,drag);
}
