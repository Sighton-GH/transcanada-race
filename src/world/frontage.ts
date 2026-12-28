import {LAND} from './land-classes';
import type {PlacedBuilding} from './roadside-buildings';
export function frontage(b:PlacedBuilding,at:(x:number,z:number)=>number){
 let best=Infinity,chosen;
 for(let i=0;i<b.ring.length;i++){
   const p=b.ring[i],q=b.ring[(i+1)%b.ring.length],u=q.x-p.x,v=q.z-p.z,len=Math.hypot(u,v);
   if(len<3)continue;
   const dx=v/len,dz=-u/len,t=len>9?2.8:len>7?1.65:len/2;
   const x=p.x+u*t/len,z=p.z+v*t/len;
   for(let k=1;k<=42&&k<best;k++){
     const kind=at(x+k*dx,z+k*dz);
     if(kind===LAND.water||kind===LAND.rail)break;
     if(kind===LAND.street){
       if(k>=3){best=k;chosen={i,x,z,dx,dz,length:k};}
       break;
     }
   }
 }
 return chosen;
}
