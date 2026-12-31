export function styleFor(id:string){
 switch(id){
  case 'atlas-v16':case 'monarch-ss':return 'classic';
  case 'aurora-e':case 'vesper-e':return 'wide';
  case 'longbow-gt':case 'northstar-rs':case 'boreal-absolut':return 'race';
  default:return 'tour';
 }
}

import type {Lamp} from './look/scene-light';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {Vec3} from '../vehicles';
export function cabinLight(leather:PBRMaterial,metal:PBRMaterial,carbon:PBRMaterial,glass:PBRMaterial,cloth?:()=>PBRMaterial|undefined){
 const l=leather.albedoColor.clone(),m=metal.albedoColor.clone();let bag:PBRMaterial|undefined,white=l;
 return (sun:number,lamps:readonly Lamp[],eye:Vec3,heading:number)=>{
  const c=Math.cos(heading),s=Math.sin(heading);
  let left=0,right=0;
  for(const lamp of lamps){
   const x=lamp.x-eye.x,y=lamp.y-eye.y,z=lamp.z-eye.z;
   const sq=x*x+y*y+z*z;
   if(sq>lamp.range*lamp.range||sq<2.25)continue;
   const dot=-x*(lamp.dx??0)-y*(lamp.dy??0)-z*(lamp.dz??0);
   if(lamp.kind!=='point'&&dot<0)continue;
   const pool=Math.min(.25,(lamp.colour[0]+lamp.colour[1]+lamp.colour[2])*.07/(1+sq))*(1-sq/(lamp.range*lamp.range));
   const side=Math.max(-1,Math.min(1,(x*c-z*s)*.3));
   left+=pool*(1-side);right+=pool*(1+side);
  }
  const fill=.32+.68*sun;
  l.scaleToRef(fill,leather.albedoColor);m.scaleToRef(fill,metal.albedoColor);
  // The airbag is white cloth, and would glow in a dark cabin.
  if(!bag){bag=cloth?.();if(bag)white=bag.albedoColor.clone();}
  if(bag)white.scaleToRef(fill,bag.albedoColor);
  leather.emissiveColor.set(.11*left,.083*left,.057*left);
  metal.emissiveColor.set(.28*right,.25*right,.21*right);
  carbon.emissiveColor.set(.035*right,.041*right,.046*right);
  glass.emissiveColor.set(.014*left,.016*left,.018*left);
 };
}
