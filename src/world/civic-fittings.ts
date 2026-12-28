import type {ThingBuilder,ThingsInput,Rgb} from './land-things';
import {THINGS,LAND} from './land-classes';
export function civicSite(input:ThingsInput,out:ThingBuilder,k:number,X:number,Z:number,nx:number,nz:number){
 const x=X-input.anchor.x,z=Z-input.anchor.z,y=input.sampler.sampleHeight(x,z);
 if(y===undefined||input.built(X,Z)||input.use.waterWithin(X,Z,2)||input.taken(X,Z)||!input.clearing(X,Z,0,2))return false;
 const radius=k===THINGS.bench?1:2.5;
 for(const i of [-radius,radius])for(const j of [-radius,radius]){
   if(input.use.at(X+i,Z+j)===LAND.street||input.built(X+i,Z+j)||Math.abs((input.sampler.sampleHeight(x+i,z+j)??Infinity)-y)>.25)return false;
 }
 const steel:Rgb=[89,99,101],wood:Rgb=[137,96,60],red:Rgb=[152,58,39];
 out.begin(x,z,true,true);
 const angle=Math.atan2(nx,-nz);
 function box(u:number,v:number,h:number,l:number,w:number,t:number,rgb:Rgb){
   out.box(x-u*nz+v*nx,y!+h,z+u*nx+v*nz,l,w,t,angle,rgb,rgb,0,0,0,0);
 }
 if(k===THINGS.bench||k===THINGS.park){
   box(0,0,.42,1.8,.44,.09,wood);box(0,.2,.51,1.8,.08,.39,wood);
   for(const s of [-1,1])box(.68*s,0,-.2,.11,.39,.62,steel);
   out.solid(x,y,z,.9,.22,.9,.25,angle);
 }else if(k<=THINGS.school){
   for(const s of [-1,1])box(s*1.5,0,-.25,.09,.09,2.55,steel);
   box(0,0,2.3,3.1,.1,.09,steel);
   if(k===THINGS.play){
     for(const s of [-1,1])box(s*.34,0,.46,.03,.03,1.86,steel);
     box(0,0,.4,.78,.33,.07,red);
   }
   for(const s of [-1,1])out.solid(x-s*1.5*nz,y,z+s*1.5*nx,0,.06,2.4);
 }else{
   const lumber=k===THINGS.mill,plant=k===THINGS.plant;
   for(let j=-1;j<=1;j++)box(0,j*.78,-.22,lumber?4:3,.74,plant?2.4:k===THINGS.pit?1.2:1.8,lumber?wood:k===THINGS.port?red:steel);
   if(plant)for(let j=-1;j<=1;j++)box(j,0,2.18,.25,.25,.61,steel);
   out.solid(x,y,z,2,1.2,plant?2.8:1.6,.3,angle);
 }
 return true;
}
