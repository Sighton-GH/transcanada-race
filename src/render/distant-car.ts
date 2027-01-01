import {Matrix,Vector3} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {Scene} from '@babylonjs/core/scene';

/**
 * A car far away: its body, glass, wheels and trim merged into one mesh with the parts' colours, so it takes one draw
 * instead of about twenty and none of its thirty-odd parts is posed. Lamps stay their own meshes: they glow and change.
 */
const LAMPS=/^(brake-light|led|headlight|signal|signal-left|marker|road-tail-lights|waypoint-(blue|red))-/;
const materials=new WeakMap<Scene,PBRMaterial>();
function sharedMaterial(scene:Scene):PBRMaterial{
 let material=materials.get(scene);
 if(!material){material=new PBRMaterial('distant-car',scene);material.albedoColor=Color3.White();material.metallic=.35;material.roughness=.32;materials.set(scene,material);}
 return material;
}
/** A car whose solid parts are already one mesh (actor-visual.ts): it gives its own copy of them and keeps its lamps lit. */
export interface FarSource{readonly mesh:Mesh;readonly version:number;lampsOnly(on:boolean):void;appendFar(positions:number[],normals:number[],colors:number[],indices:number[]):void;}
export class DistantCar {
 private merged:Mesh|null=null;private shape=NaN;private hidden:TransformNode[]=[];private readonly hiddenVisual=new Map<Mesh,boolean>();private active=false;
 constructor(private readonly root:TransformNode,private readonly parts:readonly Mesh[],private readonly skin:FarSource|null=null){}
 get shown():boolean{return this.active;}
 show():void{
  if(this.shown)return;
  // A crash bends the body's own vertices; the merged copy follows the current skin version.
  const shape=this.skin?this.skin.version:this.parts.reduce((sum,part)=>{const p=part.getVerticesData(VertexBuffer.PositionKind);if(p)for(let i=0;i<p.length;i+=7)sum+=p[i]!*(i%13+1);return sum;},0);
  if(!this.merged||shape!==this.shape){this.merged?.dispose(false,false);this.merged=this.merge();this.shape=shape;}
  this.merged.setEnabled(true);this.active=true;
  for(const node of this.root.getChildTransformNodes(true)){
   if(node===this.skin?.mesh){this.skin.lampsOnly(true);continue;}
   if(node===this.merged||node instanceof Mesh&&LAMPS.test(node.material?.name??''))continue;
   // The skinned actor owns the enabled state of damage overlays and fragments.
   // LOD only hides their drawing, so repairs while distant remain repaired.
   if(this.skin&&node instanceof Mesh){this.hiddenVisual.set(node,node.isVisible);node.isVisible=false;continue;}
   if(!node.isEnabled(false))continue;
   node.setEnabled(false);this.hidden.push(node);
  }
 }
 /** A skinned car may be dented while it remains far away. Only rebuild on a new skin version, not each frame. */
 refresh():void{if(this.shown&&this.skin&&this.skin.version!==this.shape){this.hide();this.show();}}
 hide():void{if(!this.shown)return;this.active=false;this.skin?.lampsOnly(false);for(const node of this.hidden)node.setEnabled(true);this.hidden=[];for(const [mesh,visible] of this.hiddenVisual)mesh.isVisible=visible;this.hiddenVisual.clear();this.merged?.setEnabled(false);}
 private merge():Mesh{
  this.root.computeWorldMatrix(true);
  const back=Matrix.Invert(this.root.getWorldMatrix()),positions:number[]=[],normals:number[]=[],colors:number[]=[],indices:number[]=[],at=new Vector3();
  this.skin?.appendFar(positions,normals,colors,indices);
  for(const part of this.parts){
   if(part===this.skin?.mesh)continue;
   const p=part.getVerticesData(VertexBuffer.PositionKind),n=part.getVerticesData(VertexBuffer.NormalKind),order=part.getIndices(),material=part.material;
   if(!p||!n||!order||!part.isEnabled(true)||!(material instanceof PBRMaterial)||LAMPS.test(material.name))continue;
   const local=part.computeWorldMatrix(true).multiply(back),first=positions.length/3,{r,g,b}=material.albedoColor;
   for(let i=0;i<p.length;i+=3){
    Vector3.TransformCoordinatesFromFloatsToRef(p[i]!,p[i+1]!,p[i+2]!,local,at);positions.push(at.x,at.y,at.z);
    Vector3.TransformNormalFromFloatsToRef(n[i]!,n[i+1]!,n[i+2]!,local,at);at.normalize();normals.push(at.x,at.y,at.z);
    colors.push(r,g,b,1);
   }
   // A mirrored part (the other side's wheel) turns its triangles over: turned back, or they would be drawn from inside.
   const mirrored=local.determinant()<0;
   for(let i=0;i<order.length;i+=3)indices.push(first+order[i]!,first+order[i+(mirrored?2:1)]!,first+order[i+(mirrored?1:2)]!);
  }
  const mesh=new Mesh('distant-car',this.root.getScene()),data=new VertexData();
  data.positions=positions;data.normals=normals;data.colors=colors;data.indices=indices;data.applyToMesh(mesh);
  mesh.material=sharedMaterial(this.root.getScene());mesh.receiveShadows=false;mesh.isPickable=false;mesh.parent=this.root;
  return mesh;
 }
}
