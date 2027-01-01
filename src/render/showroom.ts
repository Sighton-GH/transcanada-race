/**
 * The room the garage shows the car in: a dark bay with strips of light, so that paint, glass and wheels are seen and not the road they stand on.
 * It is built the first time the garage opens. While it is open the camera sees this room and the car alone: the road goes on under it.
 */
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {CreateBox} from '@babylonjs/core/Meshes/Builders/boxBuilder';
import {CreateGround} from '@babylonjs/core/Meshes/Builders/groundBuilder';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture';
import {PointLight} from '@babylonjs/core/Lights/pointLight';
import {Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector';
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh';
import type {Camera} from '@babylonjs/core/Cameras/camera';
import type {Scene} from '@babylonjs/core/scene';
import {NEAR_LAYERS} from './atmosphere';

/** What the camera sees while the room is open. */
export const ROOM_LAYER=0x20000000;
/* 14 m: the upright garage camera stands 13.2 m from the car (solveGarageCameraPose in menu-camera.ts),
   and from outside the room the wall is between it and the car. */
const HALF_M=14,HIGH_M=4.6,SHADE_PX=256;
export interface ShownCar {readonly root:TransformNode;readonly meshes:readonly AbstractMesh[]}

export class Showroom {
 private root:TransformNode|null=null;private readonly lights:PointLight[]=[];private readonly parts:AbstractMesh[]=[];private car:ShownCar|null=null;private open=false;
 constructor(private readonly scene:Scene){}
 private build():TransformNode{
  const {scene}=this,root=new TransformNode('showroom',scene);
  const finish=(name:string,r:number,g:number,b:number,rough:number)=>{const m=new PBRMaterial('showroom-'+name,scene);m.albedoColor.set(r,g,b);m.roughness=rough;m.metallic=0;return m;};
  const floor=finish('floor',.055,.06,.068,.24),wall=finish('wall',.16,.18,.2,.72),frame=finish('frame',.03,.034,.042,.4),strip=finish('strip',1,1,1,.3);strip.emissiveColor.set(2.6,2.8,3.1);
  const box=(x:number,y:number,z:number,width:number,height:number,depth:number,m:PBRMaterial)=>{const part=CreateBox(m.name,{width,height,depth},scene);part.parent=root;part.position.set(x,y,z);part.material=m;this.parts.push(part);};
  box(0,HIGH_M+.1,0,HALF_M*2,.2,HALF_M*2,frame);
  for(const side of [-1,1]){
   box(HALF_M*side,HIGH_M/2,0,.2,HIGH_M,HALF_M*2,wall);box(0,HIGH_M/2,HALF_M*side,HALF_M*2,HIGH_M,.2,wall);
   for(let i=-2;i<=2;i++){box(i*3.4,HIGH_M/2,(HALF_M-.16)*side,.1,HIGH_M,.14,frame);box((HALF_M-.16)*side,HIGH_M/2,i*3.4,.14,HIGH_M,.1,frame);}
   box(0,.9,(HALF_M-.14)*side,HALF_M*2-.4,.05,.05,strip);box((HALF_M-.14)*side,.9,0,.05,.05,HALF_M*2-.4,strip);
   // Two long lamps over the car, which its paint and glass mirror.
   box(1.9*side,HIGH_M-.12,0,.32,.06,9,strip);
   const lamp=new PointLight('showroom-lamp',new Vector3(1.9*side,HIGH_M-.6,1.2*side),scene);lamp.parent=root;lamp.intensity=21;lamp.radius=.8;lamp.range=14;this.lights.push(lamp);
  }
  // The car's own shade on the floor: lamps this near throw it soft all round. It takes the mirrored light too, or the car would seem to float.
  const px=new Uint8Array(SHADE_PX*SHADE_PX*4).fill(255),smooth=(t:number)=>{const v=Math.min(1,Math.max(0,t));return v*v*(3-2*v);};
  for(let j=0;j<SHADE_PX;j++)for(let i=0;i<SHADE_PX;i++){
   const x=Math.max(0,Math.abs((i+.5)/SHADE_PX-.5)*HALF_M*2-.62),z=Math.max(0,Math.abs((j+.5)/SHADE_PX-.5)*HALF_M*2-1.75),open=smooth(Math.hypot(x,z)/.95),at=(j*SHADE_PX+i)*4;px[at]=px[at+1]=px[at+2]=Math.round(255*(.03+.97*open));
  }
  const shade=RawTexture.CreateRGBATexture(px,SHADE_PX,SHADE_PX,scene,true,false);shade.name='showroom-shade';floor.ambientTexture=shade;floor.ambientTextureImpactOnAnalyticalLights=1;
  const ground=CreateGround('showroom-floor',{width:HALF_M*2,height:HALF_M*2},scene);ground.parent=root;ground.material=floor;this.parts.push(ground);
  for(const part of this.parts){part.isPickable=false;part.layerMask=ROOM_LAYER;}
  return this.root=root;
 }
 get isOpen():boolean{return this.open;}
 /** Once a frame. The room stands on the wheels' own ground and turns and leans with the car, wherever the road under it goes. */
 show(open:boolean,car:ShownCar,size:{cogHeightM:number},camera:Camera):void{
  if(!open){if(this.open){this.open=false;this.root!.setEnabled(false);camera.layerMask=NEAR_LAYERS;}return;}
  const root=this.root??this.build();
  if(!this.open){this.open=true;root.setEnabled(true);}
  camera.layerMask=ROOM_LAYER;
  if(car!==this.car){
   this.car=car;for(const mesh of car.meshes)mesh.layerMask|=ROOM_LAYER;
   // Only these are lit by the lamps, so no other material needs a new shader for two more lights.
   for(const lamp of this.lights)lamp.includedOnlyMeshes=[...this.parts,...car.meshes];
  }
  const turn=car.root.absoluteRotationQuaternion??Quaternion.Identity();(root.rotationQuaternion??=new Quaternion()).copyFrom(turn);
  root.position.set(0,-size.cogHeightM,0);root.position.rotateByQuaternionToRef(turn,root.position);root.position.addInPlace(car.root.getAbsolutePosition());
 }
}
