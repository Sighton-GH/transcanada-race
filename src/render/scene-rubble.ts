import {rubble} from '../world/scene-rubble';
import type {Scene} from '@babylonjs/core/scene';
import type {Vec3} from '../vehicles';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import '@babylonjs/core/Meshes/thinInstanceMesh';
const pigments={wood:0x966844,shed:0x94765c,stucco:0xc5b499,concrete:0x858581,metal:0x656f77,brick:0x984833,glass:0xb7edff};
export function rubbleLayer(scene:Scene,dust=false){
 const mesh=dust?MeshBuilder.CreateSphere('settling dust',{segments:4},scene):MeshBuilder.CreateBox('masonry',{},scene);
 const material=new StandardMaterial(mesh.name,scene);
 mesh.material=material;mesh.isPickable=false;mesh.alwaysSelectAsActiveMesh=true;
 if(dust)material.alpha=.13;
 const matrices=new Float32Array(96*16),colors=new Float32Array(96*4);
 mesh.thinInstanceSetBuffer('matrix',matrices,16,false);
 mesh.thinInstanceSetBuffer('color',colors,4,false);
 mesh.setEnabled(false);
 return (origin:Vec3,detail:number)=>{
  let count=0;
  for(let i=rubble.length-1;i>=0&&count<(detail<2?16:detail<4?48:96);i--){
   const r=rubble[i],t=r.time;
   if(dust&&(t>=3||r.kind==='glass'))continue;
   const k=count*16,j=count*4,glass=r.kind==='glass',a=i*31,c=Math.cos(a),s=Math.sin(a);
   const size=dust?.22+t*.36:glass?.06:.12+(i%5)*.035;
   const h=dust?size:glass?.014:size*.48;
   matrices[k]=c*size;matrices[k+2]=s*size;matrices[k+5]=h;
   matrices[k+8]=-s*size*.6;matrices[k+10]=c*size*.6;
   matrices[k+12]=r.x-origin.x+(dust?r.wind:0);
   matrices[k+13]=r.y-origin.y+h/2+(dust?.55*Math.sin(t*Math.PI/3):0);
   matrices[k+14]=r.z-origin.z;matrices[k+15]=1;
   const rgb=dust?0xc2b39e:pigments[r.kind],gain=glass?1.2+.6*Math.cos(i+t*4):1;
   colors[j]=(rgb>>16)/255*gain;colors[j+1]=(rgb>>8&255)/255*gain;colors[j+2]=(rgb&255)/255*gain;colors[j+3]=dust?1-t/3:1;
   count++;
  }
  mesh.setEnabled(count>0);
  if(count){mesh.thinInstanceCount=count;mesh.thinInstanceBufferUpdated('matrix');mesh.thinInstanceBufferUpdated('color')}
 };
}
