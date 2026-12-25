import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {VehicleDefinition} from '../vehicles';
import {axlePositions} from './car-design';
import {deformBody,raiseParts,type BodyFrame,type DamageZones} from './damage-shape';

/** Room the parts take up along and over the car, in its own frame. */
export function frameOf(positions:Iterable<ArrayLike<number>>,def:VehicleDefinition):BodyFrame{
 const [front,rear]=axlePositions(def),f:BodyFrame={lengthM:def.lengthM,widthM:def.widthM,tyres:{front:front+def.wheelRadiusM+.03,rear:rear-def.wheelRadiusM-.03},minY:Infinity,maxY:-Infinity,minZ:Infinity,maxZ:-Infinity};
 for(const p of positions)for(let i=0;i<p.length;i+=3){f.minY=Math.min(f.minY,p[i+1]!);f.maxY=Math.max(f.maxY,p[i+1]!);f.minZ=Math.min(f.minZ,p[i+2]!);f.maxZ=Math.max(f.maxZ,p[i+2]!);}return f;
}
/** Bends a body and every part fixed to it to the damage, so that nothing floats off a crushed nose. Call it once the parts are joined. */
export function bodyBender(root:TransformNode,meshes:readonly Mesh[],body:Mesh,frame:BodyFrame,apart:ReadonlySet<Mesh>):(zones:DamageZones)=>void{
 const base=Float32Array.from(body.getVerticesData(VertexBuffer.PositionKind)!),sound=Float32Array.from(body.getVerticesData(VertexBuffer.NormalKind)!),order=body.getIndices()!,out:number[]=[];
 const parts:{mesh:Mesh;base:Float32Array|null;normals:Float32Array|null;at:[number,number,number];out:number[];updatable:boolean}[]=[];
 for(const mesh of meshes){if(mesh===body||mesh.parent!==root||apart.has(mesh))continue;const plain=mesh.position.lengthSquared()===0&&!mesh.rotationQuaternion&&mesh.rotation.lengthSquared()===0&&mesh.scaling.equalsToFloats(1,1,1),p=plain?mesh.getVerticesData(VertexBuffer.PositionKind):null;parts.push({mesh,base:p?Float32Array.from(p):null,normals:p?Float32Array.from(mesh.getVerticesData(VertexBuffer.NormalKind)!):null,at:[mesh.position.x,mesh.position.y,mesh.position.z],out:[],updatable:false});}
 return zones=>{
  deformBody(base,out,frame,zones);let normals:number[]|Float32Array=sound;if(zones.body+zones.front+zones.rear+zones.left+zones.right>0)VertexData.ComputeNormals(out,order,normals=[]);
  body.updateVerticesData(VertexBuffer.PositionKind,out,true);body.updateVerticesData(VertexBuffer.NormalKind,normals);
  for(const part of parts){
   if(!part.base){const p=deformBody(part.at,part.out,frame,zones);part.mesh.position.set(p[0]!,p[1]!,p[2]!);continue;}
   deformBody(part.base,part.out,frame,zones);raiseParts(part.out,part.normals!,part.base,frame,zones);if(part.updatable)part.mesh.updateVerticesData(VertexBuffer.PositionKind,part.out,false);else{part.mesh.setVerticesData(VertexBuffer.PositionKind,part.out,true);part.updatable=true;}
  }
 };
}
