import {fragments} from '../trials/pack-5';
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
   const k=count*16,j=count*4,glass=r.kind==='glass',a=(fragments==="now"?i:r.seed)*31,c=Math.cos(a),s=Math.sin(a);
   const thin=!dust&&fragments!=="now"&&(r.kind==="wood"||r.kind==="metal");
   const size=thin?.46:dust?.22+t*.36:glass?.06:.12+(i%5)*.035;
   const h=thin?.035:dust?size:glass?.014:size*.48;
   matrices[k]=c*size;matrices[k+2]=s*size;matrices[k+5]=h;
   const depth=thin?.086:size*.6;matrices[k+8]=-s*depth;matrices[k+10]=c*depth;
   matrices[k+12]=r.x-origin.x+(dust?r.wind:0);
   matrices[k+13]=r.y-origin.y+h/2+(dust?.55*Math.sin(t*Math.PI/3):0);
   matrices[k+14]=r.z-origin.z+(dust?r.windZ:0);matrices[k+15]=1;
   const rgb=dust?0xc2b39e:pigments[r.kind],gain=glass?1.2+.6*Math.cos(i+t*4):1;
   colors[j]=(rgb>>16)/255*gain;colors[j+1]=(rgb>>8&255)/255*gain;colors[j+2]=(rgb&255)/255*gain;colors[j+3]=dust?1-t/3:1;
   count++;
  }
  mesh.setEnabled(count>0);
  if(count){mesh.thinInstanceCount=count;mesh.thinInstanceBufferUpdated('matrix');mesh.thinInstanceBufferUpdated('color')}
 };
}
import {loads} from '../world/scene-loads';
import {Quaternion} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
export function cargoLayer(scene:Scene){
 const used=[0,0,0,0];
 const slots=used.map((_,k)=>{
  const mat=new StandardMaterial('load',scene);
  mat.diffuseColor=Color3.FromHexString(['#724533','#b89c51','#777469','#ad8047'][k]);
  return Array.from({length:12},()=>{
   const m=k===0?MeshBuilder.CreateCylinder('timber',{diameter:.4,height:2.32,tessellation:9},scene):
    k===2?MeshBuilder.CreateSphere('stone',{diameter:.38,segments:3},scene):
    MeshBuilder.CreateBox(k===1?'bale':'parcel',{width:.84,height:.66,depth:.72},scene);
   m.material=mat;m.rotationQuaternion=Quaternion.Identity();m.setEnabled(false);return m;
  });
 });
 return (o:Vec3,recorded?:readonly import('../world/scene-loads').Load[])=>{
  used.fill(0);
  for(const p of recorded??loads){
   const m=slots[p.kind][used[p.kind]++];if(!m)continue;
   m.setEnabled(true);m.position.set(p.x-o.x,p.y-o.y,p.z-o.z);m.rotationQuaternion!.set(p.q.x,p.q.y,p.q.z,p.q.w);
  }
  for(let k=0;k<4;k++)for(let j=used[k];j<12;j++)if(slots[k][j].isEnabled())slots[k][j].setEnabled(false);
 };
}
