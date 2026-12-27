import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import type {FacadeMesh} from '../world/facade-mesh';
import type {Vec3} from '../world/geodesy';
import {cutWall} from '../world/wall-cut';
import {onBreach} from '../world/roadside-damage';
import {trials} from '../trials/pack-2';

export function damageFacade(mesh:Mesh,part:FacadeMesh,anchor:Readonly<Vec3>){
 if(trials.walls==='now')return;
 let current=part;
 const stop=onBreach((hole)=>{
  const p=current;
  const result=cutWall(p.positions,p.indices,anchor,hole,[p.normals,p.coords,p.codes,p.tints]);
  if(!result)return;
  const [normals,coords,codes,tints]=result.extra;
  const colours=Uint8Array.from(tints);
  for(let j=p.tints.length;j<colours.length;j+=4){
   const k=j/4*3;
   const depth=(result.points[k]+anchor.x-hole.x)*hole.nx+(result.points[k+2]+anchor.z-hole.z)*hole.nz;
   if(depth<-.06)for(let n=0;n<3;n++)colours[j+n]*=.28;
  }
  current={...p,positions:result.points,indices:result.faces,normals:Int8Array.from(normals),coords,codes:Uint8Array.from(codes),tints:colours};
  const engine=mesh.getScene().getEngine();
  mesh.setVerticesData('position',current.positions);
  mesh.setVerticesData('facadeCoords',coords,false,4);
  for(const [name,buffer] of [['normal',current.normals],['facadeCodes',current.codes],['facadeTint',colours]] as const)
   mesh.setVerticesBuffer(new VertexBuffer(engine,buffer,name,{size:4,type:name==='normal'?VertexBuffer.BYTE:VertexBuffer.UNSIGNED_BYTE,normalized:true}));
  mesh.setIndices(current.indices,current.positions.length/3);
 },anchor);
 mesh.onDisposeObservable.addOnce(stop);
}
