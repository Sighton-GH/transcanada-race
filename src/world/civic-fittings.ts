import {pack7} from '../trials/pack-7';
import type {ThingBuilder,ThingsInput,Rgb} from './land-things';
import {THINGS,LAND} from './land-classes';
export function civicSite(input:ThingsInput,out:ThingBuilder,k:number,X:number,Z:number,nx:number,nz:number){
 const x=X-input.anchor.x,z=Z-input.anchor.z,y=input.sampler.sampleHeight(x,z);
 if(y===undefined||input.built(X,Z)||input.use.waterWithin(X,Z,2)||input.taken(X,Z)||!input.clearing(X,Z,0,2))return false;
 const detailed=pack7.civic==='c';
 const radius=k===THINGS.bench?1:2.5;
 const kind=input.use.at(X,Z);
 if(detailed&&k!==THINGS.bench&&!siteGround(k,kind))return false;
 for(const i of [-radius,radius])for(const j of [-radius,radius]){
   if(input.use.waterWithin(X+i,Z+j,.5)||input.taken(X+i,Z+j)||input.serviceLane?.(X+i,Z+j)||input.use.at(X+i,Z+j)===LAND.street||input.built(X+i,Z+j)||Math.abs((input.sampler.sampleHeight(x+i,z+j)??Infinity)-y)>.25)return false;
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
 }else if(detailed&&k===THINGS.pit){
   const point=(u:number,v:number,h:number)=>[x-u*nz+v*nx,y+h,z+u*nx+v*nz] as const;
   const ring=(r:number,h:number)=>Array.from({length:8},(_,i)=>point(r*Math.cos(i*Math.PI/4),r*Math.sin(i*Math.PI/4),h));
   out.skin([ring(2.2,-.28),ring(1.15,.85),ring(.31,1.4)],(_,i)=>i%2?[141,133,114]:[146,138,121]);
   out.solid(x,y,z,0,1.38,1.2);
 }else if(detailed&&k===THINGS.port){
   for(const side of [-1,1])box(0,side*.91,-.16,4,1.76,1.94,side>0?steel:red);
   box(0,.91,1.78,4,1.76,1.94,[96,122,133]);
   for(const i of [-1,0,1])out.solid(x+i*.91*nx,y,z+i*.91*nz,2,.88,i===1?3.72:1.78,.3,angle);
 }else if(detailed&&k===THINGS.mill){
   for(let j=0;j<3;j++)for(let i=0;i<3-j;i++)box(0,(i-1+j/2)*.66,j*.51,4,.64,.51,wood);
   out.solid(x,y,z,2,1,1.53,.3,angle);
 }else{
   const lumber=k===THINGS.mill,plant=k===THINGS.plant;
   for(let j=-1;j<=1;j++)box(0,j*.78,-.22,lumber?4:3,.74,plant?2.4:k===THINGS.pit?1.2:1.8,lumber?wood:k===THINGS.port?red:steel);
   if(plant)for(let j=-1;j<=1;j++)box(j,0,2.18,.25,.25,.61,steel);
   out.solid(x,y,z,2,1.2,plant?2.8:1.6,.3,angle);
 }
 return true;
}

export function siteGround(k:number,ground:number){
 if(k===THINGS.play||k===THINGS.park||k===THINGS.school||k===THINGS.pitch)
   return ground===LAND.pitch||ground===LAND.lawn||ground===LAND.civic;
 if(k===THINGS.pit)return ground===LAND.bare||ground===LAND.rock;
 if(k===THINGS.yard)return ground===LAND.railyard;
 return ground===LAND.industrial;
}
