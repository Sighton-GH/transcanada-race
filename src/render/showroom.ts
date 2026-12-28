import {TransformNode} from '@babylonjs/core/Meshes/transformNode'
import {CreateBox} from '@babylonjs/core/Meshes/Builders/boxBuilder'
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial'
import type {Scene} from '@babylonjs/core/scene'
import type {Vector3} from '@babylonjs/core/Maths/math.vector'
import {PointLight} from '@babylonjs/core/Lights/pointLight'
import {Vector3 as V} from '@babylonjs/core/Maths/math.vector'
export class Showroom {
 private root:TransformNode
 constructor(scene:Scene){
  const root=this.root=new TransformNode('display-bay',scene)
  const finish=(name:string,r:number,g:number,b:number,rough:number)=>{
   const m=new PBRMaterial(name,scene)
   m.albedoColor.set(r,g,b);m.roughness=rough;m.metallic=.19
   return m
  }
  const slate=finish('polished-slate',.086,.098,.112,.22)
  const wall=finish('bay-wall',.23,.26,.28,.68)
  const rail=finish('bay-rail',.036,.041,.052,.34)
  const strip=finish('bay-strip',1,1,1,.15);strip.emissiveColor.set(3.2,3.5,4)
  function box(x:number,y:number,z:number,width:number,height:number,depth:number,m:PBRMaterial){
   const part=CreateBox('display-'+m.name,{width,height,depth},scene)
   part.parent=root;part.position.set(x,y,z);part.material=m;part.isPickable=false
  }
  box(0,-.075,0,30,.18,30,slate)
  box(0,7,0,30,.25,30,rail)
  for(const side of [-1,1]){
   box(14*side,3.5,0,.25,7,28,wall);box(0,3.5,14*side,28,7,.25,wall)
   box(0,1.15,13.83*side,28,.12,.12,strip)
   box(13.83*side,1.15,0,.12,.12,28,strip)
   for(let i=-3;i<=3;i++)box(i*3,3.5,13.71*side,.13,7,.22,rail)
   box(side*2.1,5.5,0,.4,.1,11,strip)
   box(side*1.65,.02,0,.048,.01,7,rail)
   const key=new PointLight('display-key',new V(side*2.1,4,side*1.3),scene)
   key.parent=root;key.intensity=27;key.radius=1.5;key.range=12
  }
  root.setEnabled(false)
 }
 show(active:boolean,pos:Vector3,heading:number,drop:number){
  this.root.setEnabled(active)
  if(active){this.root.position.copyFrom(pos);this.root.position.y-=drop;this.root.rotation.y=heading}
 }
}
