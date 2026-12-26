import {Vector3} from '@babylonjs/core/Maths/math.vector';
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
 // Balaclava tucked into the neckline. The nape is higher and farther
 // back than the throat, continuing into the raised shoulders of the suit.
 const rings=[
  [-.241,0,0,-.069],[-.225,.105,.101,-.069],[-.182,.111,.101,-.058],[-.154,.093,.087,-.051],
  [-.143,.087,.081,-.047],[-.128,.078,.077,-.040],
  [-.112,.076,.079,-.034],[-.081,.083,.084,-.022],[-.052,.075,.069,-.018],[-.041,0,0,-.018]
 ] as const;
 const n=kit.grade===2?20:10;
 const at=(u:number,i:number)=>{
  const [h,w,d,back]=rings[i]!,a=u*Math.PI*2,c=Math.cos(a);
  return kit.local(x+w*Math.sin(a),y+h-.016*c,z+back+d*c);
 };
 const normal=(u:number,v:number)=>new Vector3(Math.sin(u*2*Math.PI),v<.12?-1:v>.88?1:.23,Math.cos(u*2*Math.PI));
 kit.grid(name+'-hood',pad,rings.length-1,n,(u,v)=>at(u,Math.round(v*(rings.length-1))),normal);
 if(!road&&kit.grade===2){
  const edge=Array.from({length:n+1},(_,i)=>at(i/n,4));
  kit.tube('collar-seam',edge,.0022,belt,kit.root,5);
 }
 const front=road?.02:0;
 for(const s of [-1,1]){
  const strap=[[.047,-.565,.091+front],[.11,-.29,.05+front],[.112,-.209,.041],
   [.113,-.156,-.056],[.104,-.127,-.134],[.1,road?-.19:-.228,road?-.234:-.40]] as const;
  kit.surface(name+'-harness',webbing(strap.map(([dx,dy,dz])=>kit.local(x+s*dx,y+dy,z+dz))),belt);
 }
}
