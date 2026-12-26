import type {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {CarKit} from './car-kit';

/** Webbing runs up the chest and back into the seat. The wide axis stays
 * across the shoulders as the narrow axis follows the bend over the yoke. */
export function webbing(path:readonly Vector3[]){
 const positions:number[]=[],indices:number[]=[],uvs:number[]=[];
 for(const [i,p] of path.entries()){
  const d=path[Math.min(path.length-1,i+1)]!.subtract(path[Math.max(i-1,0)]!);
  const t=.003/Math.hypot(d.y,d.z);
  for(const j of [0,1,2,3]){
   const h=j<2?-t:t,w=j===1||j===2?1:-1;
   positions.push(p.x+w*.023,p.y-d.z*h,p.z+d.y*h);uvs.push((w+1)/2,i/(path.length-1));
   if(i){const a=(i-1)*4+j,b=(i-1)*4+(j+1)%4;indices.push(a,b,a+4,b,b+4,a+4);}
  }
 }
 const k=positions.length/3-4;
 indices.push(0,2,1,0,3,2,k,k+1,k+2,k,k+2,k+3);
 return {positions,indices,uvs};
}

export function restraint(kit:CarKit,x:number,y:number,z:number,pad:PBRMaterial,belt:PBRMaterial,road:boolean){
 const name=road?'road':'driver';
 const path=[[-.115,-.24,.038],[-.114,-.187,-.052],[-.105,-.15,-.125],[0,-.135,-.152],
  [.105,-.15,-.125],[.114,-.187,-.052],[.115,-.24,.038]] as const;
 kit.tube(name+'-restraint',path.map(([dx,dy,dz])=>kit.local(x+dx,y+dy,z+dz)),.029,pad,kit.root,6);
 kit.cylinder(name+'-collar',.166,.091,[x,y-.16,z-.04],pad,{sides:10});
 const front=road?.02:0;
 for(const s of [-1,1]){
  const strap=[[.047,-.565,.091+front],[.11,-.29,.05+front],[.112,-.209,.041],
   [.113,-.156,-.056],[.104,-.127,-.134],[.1,road?-.19:-.228,road?-.234:-.40]] as const;
  kit.surface(name+'-harness',webbing(strap.map(([dx,dy,dz])=>kit.local(x+s*dx,y+dy,z+dz))),belt);
 }
}
