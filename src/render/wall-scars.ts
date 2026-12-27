import {cutWall} from '../world/wall-cut';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {bindWall} from '../world/roadside-damage';
import type {LandThingPart} from '../world/land-things';
import {trials} from '../trials/pack-2';
export function wallScars(parent:Mesh,part:LandThingPart){
 if(trials.walls==='now'||part.small||part.fine)return;
 let wallPositions=part.positions,indices0:Uint16Array|Uint32Array=part.indices;
 let colours=part.colours,normals0=part.normals,coords=part.coords;
 const release=bindWall(part,(x,y,z,nx,nz,d,material)=>{
  const open=trials.walls==='b'&&d>.24;
  if(!part.posts?.length){
   const result=cutWall(wallPositions,indices0,{x:0,y:0,z:0},{x,y,z,nx,nz,width:open?1.4+d:.2+d,height:open?1.6+d:.16+d*.65,depth:open?0:.38*d},[normals0,colours,coords]);
   if(result){
    wallPositions=result.points;indices0=result.faces;normals0=Int8Array.from(result.extra[0]);colours=Uint8Array.from(result.extra[1]);coords=result.extra[2];
    const engine=parent.getScene().getEngine();
    parent.setVerticesData('position',wallPositions);
    parent.setVerticesBuffer(new VertexBuffer(engine,normals0,'normal',{size:4,normalized:true,type:VertexBuffer.BYTE}));
    parent.setVerticesBuffer(new VertexBuffer(engine,colours,'thingColour',{size:4,normalized:true,type:VertexBuffer.UNSIGNED_BYTE}));
    parent.setVerticesData('thingCoords',coords,false,4);
    parent.setIndices(indices0,wallPositions.length/3);
    if(open)return;
   }
  }
  const mesh=new Mesh('wall fracture',parent.getScene()),data=new VertexData();
  mesh.parent=parent;mesh.isPickable=false;
  const positions:number[]=[],indices:number[]=[],colors:number[]=[];
  const radius=.16+d*.86;
  const panel=trials.walls==="b"&&d>.22;
  function vertex(u:number,v:number,depth:number,shade:number){
   positions.push(x+nz*u+nx*depth,y+v,z-nx*u+nz*depth);
   colors.push(shade,shade*.86,shade*.73,1);
  }
  vertex(0,0,.012,panel?.004:.035);
  for(let i=0;i<16;i++){
   const a=i*Math.PI/8,r=panel?radius/Math.max(Math.abs(Math.cos(a)),Math.abs(Math.sin(a))):radius*(.8+.2*Math.sin(i*57));
   const u=r*Math.cos(a),v=r*Math.sin(a)*(material==='wood'?.38:.73);
   vertex(u,v,panel?.12:.025+d*.06,panel?.015:.22);
   vertex(u*1.14,v*1.14,.009,.09);
   vertex(u*1.5,v*1.5,.009,.025);
   const b=1+i*3,c=1+(i+1)%16*3;
   indices.push(0,b,c,b,b+1,c,c,b+1,c+1,b+1,b+2,c+1);
  }
  data.positions=positions;data.indices=indices;data.colors=colors;
  const normals:number[]=[];VertexData.ComputeNormals(positions,indices,normals);data.normals=normals;
  data.applyToMesh(mesh);
 });
 parent.onDisposeObservable.addOnce(release);
}
