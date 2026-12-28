import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import type {FacadeMesh} from '../world/facade-mesh';
import type {Vec3} from '../world/geodesy';
import {cutWall} from '../world/wall-cut';
import {onBreach} from '../world/roadside-damage';

/** Shows on a facade what crashes did to it: the wall is cut where it was struck, with a dark recess behind. */
export function damageFacade(mesh:Mesh,part:FacadeMesh,anchor:Readonly<Vec3>){
 let current=part;
 const upload=()=>{
  const engine=mesh.getScene().getEngine();
  mesh.setVerticesData('position',current.positions);
  mesh.setVerticesData('facadeCoords',current.coords,false,4);
  for(const [name,buffer] of [['normal',current.normals],['facadeCodes',current.codes],['facadeTint',current.tints]] as const)
   mesh.setVerticesBuffer(new VertexBuffer(engine,buffer,name,{size:4,type:name==='normal'?VertexBuffer.BYTE:VertexBuffer.UNSIGNED_BYTE,normalized:true}));
  mesh.setIndices(current.indices,current.positions.length/3);
 };
 const stop=onBreach((hole)=>{
  if(!hole){current=part;upload();return;}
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
  upload();
 },anchor);
 mesh.onDisposeObservable.addOnce(stop);
}
