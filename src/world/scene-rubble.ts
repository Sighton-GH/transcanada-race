import type {Surface} from './roadside-damage';
import type {Vec3} from '../vehicles';

export const rubble:{x:number;y:number;z:number;vx:number;vz:number;kind:Surface;time:number;wind:number;windZ:number;floor:number;vy:number;next:number;hit:number;seed:number}[]=[];
export function scatter(p:Vec3,n:Vec3,kind:Surface,strength:number){
 const count=Math.min(12,Math.floor(strength*.6));
 for(let i=0;i<count;i++){
  if(rubble.length===96)rubble.shift();
  const u=Math.sin(i*73+p.x)*1.25,v=.15+i*.09;
  rubble.push({x:p.x+n.z*u+n.x*v,y:p.y-.55,z:p.z-n.x*u+n.z*v,vx:n.x*v,vz:n.z*v,kind,time:0,wind:0,windZ:0,floor:p.y-.55,vy:v*2,next:0,hit:0,seed:i});
 }
}
/** Height of what a piece that is at a height falls on. It looks down from the piece and never up, or a chip under the eaves would jump on to the roof. */
type Ground=(x:number,z:number,y:number)=>number|undefined;
export function pushFragments(p:Vec3,heading:number,speed:number){
 if(Math.abs(speed)<=1)return 0;
 const s=Math.sin(heading),c=Math.cos(heading);
 let drag=0;
 for(const r of rubble){
  const dx=r.x-p.x,dz=r.z-p.z;
  if(r.time<=.15||r.time<r.hit||Math.abs(r.y-p.y)>=1.6||dx*dx+dz*dz>=3.6)continue;
  const side=dx*c-dz*s<0?-1:1;
  r.vx=s*speed*.31+c*side*3;r.vz=c*speed*.31-s*side*3;
  r.vy=Math.min(2,Math.abs(speed)*.07);r.hit=r.time+.09;
  drag+=r.kind==='glass'?.04:.42;
 }
 return Math.min(1.6,drag);
}
export function sweep(p:Vec3,heading:number,speed:number,dt:number,wind:number,ground?:Ground){
 const drag=pushFragments(p,heading,speed);
 let rays=4;
 for(const r of rubble){
  r.time+=dt;
  if(r.time<3.1){
   r.wind+=wind*dt*.16*Math.sin(heading);
   r.windZ+=wind*dt*.16*Math.cos(heading);
  }
  r.x+=r.vx*dt;r.z+=r.vz*dt;
  const moving=r.vx*r.vx+r.vz*r.vz>.0004;
  if(ground&&rays>0&&r.time>=r.next&&(moving||r.next===0||r.vy!==0)){
   rays--;r.next=r.time+.14;
   r.floor=ground(r.x,r.z,r.y)??r.floor;
  }
  if(r.y!==r.floor||r.vy!==0){
   r.vy-=9.81*dt;r.y+=r.vy*dt;
   if(r.y<=r.floor){
    r.y=r.floor;
    r.vy=r.vy<-.85?-r.vy*(r.kind==='metal'?.38:.21):0;
   }
  }
  const friction=r.y>r.floor?.45:3;
  const decay=moving?Math.max(0,1-friction*dt):0;
  r.vx*=decay;r.vz*=decay;
 }
 return drag;
}
/** What fell off a wall lies on the ground, as after a load. */
export function settle(ground:Ground){
 for(const r of rubble){
  r.y=r.floor=ground(r.x,r.z,r.y)??r.floor;
  r.vx=r.vz=r.vy=0;r.time=r.next=4;
 }
}
