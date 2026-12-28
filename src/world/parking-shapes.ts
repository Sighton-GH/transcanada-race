import {parkingModels} from '../render/road-models';
import {along} from '../render/car-design';
import type {ThingBuilder,Rgb} from './land-things';

export function parkedModel(seed:number){
 return parkingModels[Math.min(parkingModels.length-1,Math.floor(seed*parkingModels.length))];
}
export function parkVehicle(out:ThingBuilder,x:number,y:number,z:number,angle:number,paint:Rgb,seed:number,wear:number,fine:boolean){
 const model=parkedModel(seed),{design:d,heightM:h}=model,c=d.canopy;
 const length=h>1.7?4.8:4.42,dx=Math.cos(angle),dz=Math.sin(angle);
 const at=(s:number,v:number,w:number)=>[x+s*dx-w*dz,y+v,z+s*dz+w*dx] as const;
 const glass:Rgb=[36,50,58],rubber:Rgb=[24,22,21],mud:Rgb=[83,74,61];
 const covered=wear<.07,roof:Rgb=covered?[111,118,115]:fine&&wear>.94?[225,232,237]:paint;
 const body=(fine?[-.5,-.43,-.24,.2,.4,.5]:[-.5,-.36,.32,.5]).map(t=>{
   const w=.91*along(d.plan,t),s=t*length,top=along(d.deck,t);
   return [at(s,.24,-w*.91),at(s,top,-w),at(s,top,w),at(s,.24,w*.91)];
 });
 out.skin(body,(_,k)=>k===3||wear<.22&&k===0?mud:paint);
 const cabin=[c.end,c.rearHeader,c.header,c.front].map(t=>{
   const s=t*length,w=Math.min(.89,along(c.belt,t)),r=Math.min(w,along(c.rail,t));
   const base=along(d.deck,t)-.045,top=Math.max(base+.065,along(c.roof,t)*h);
   return [at(s,base,-w),at(s,top,-r),at(s,top,r),at(s,base,w)];
 });
 out.skin(cabin,(i,k)=>covered||k===1&&i===1?roof:glass);
 for(const side of [-1,1])for(const end of [-1,1]){
   const n=fine?8:6,r=h>1.7?.36:.31;
   const disc=(radius:number,offset:number)=>Array.from({length:n},(_,i)=>{
     const a=side*i*Math.PI*2/n;
     return at(end*length*.31+Math.cos(a)*radius,r+Math.sin(a)*radius,side*offset);
   });
   out.face(disc(r,.922),rubber);
   if(fine)out.face(disc(r*.58,.93),[138,140,139]);
   const s=end*(length/2+.012),v=along(d.deck,end*.5)-.16;
   const lamp=[at(s,v,.43*side),at(s,v+.125,.43*side),at(s,v+.125,.71*side),at(s,v,.71*side)];
   out.face(side===end?lamp:lamp.reverse(),end>0?[220,219,197]:[145,32,27]);
 }
 out.solid(x,y,z,length/2,.93,h,.3,angle);
}
