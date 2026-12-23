import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Vector3,Quaternion} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {SpotLight} from '@babylonjs/core/Lights/spotLight';
import type {Scene} from '@babylonjs/core/scene';
import type {ReplayAircraft} from '../race/replay';
import type {Vec3} from '../vehicles';
import {batchRigMeshes} from './mesh-geometry';

/** Original fictional Waypoint observation aircraft. Rotor and flight transforms
 * are supplied by recorded/authoritative aircraft state, never by a visual timer. */
export class HelicopterVisual {
 readonly root:TransformNode;readonly meshes:Mesh[]=[];
 private readonly rotor:TransformNode;private readonly tailRotor:TransformNode;
 private readonly materials:(PBRMaterial|StandardMaterial)[]=[];
 private readonly beam:Mesh;private readonly light:SpotLight;private readonly ownsLight:boolean;
 constructor(scene:Scene,sharedLight?:SpotLight){
  const root=this.root=new TransformNode('waypoint-observation-aircraft',scene);
  const mat=(name:string,color:string,metallic=.2,roughness=.4)=>{const m=new PBRMaterial(name,scene);m.albedoColor=Color3.FromHexString(color);m.metallic=metallic;m.roughness=roughness;this.materials.push(m);return m;};
  const paint=mat('waypoint-airframe','#d2dcd6',.5,.27),trim=mat('airframe-trim','#18333e',.35,.38),glass=mat('airframe-glazing','#173c4b',.15,.15),metal=mat('airframe-metal','#647379',.75,.32),rubber=mat('rotor-composite','#202a2e',.1,.6);
  const add=(mesh:Mesh,material:PBRMaterial,parent:TransformNode=root)=>{mesh.parent=parent;mesh.material=material;mesh.receiveShadows=true;this.meshes.push(mesh);return mesh;};
  const ellipsoid=(name:string,x:number,y:number,z:number,sx:number,sy:number,sz:number,material:PBRMaterial)=>{const mesh=add(MeshBuilder.CreateSphere(name,{diameter:1,segments:20},scene),material);mesh.position.set(x,y,z);mesh.scaling.set(sx,sy,sz);return mesh;};
  const box=(name:string,width:number,height:number,depth:number,x:number,y:number,z:number,material:PBRMaterial,parent:TransformNode=root)=>{const mesh=add(MeshBuilder.CreateBox(name,{width,height,depth},scene),material,parent);mesh.position.set(x,y,z);return mesh;};
  ellipsoid('formed-cabin',0,0,.25,1.95,1.8,4.75,paint);
  ellipsoid('cockpit-glazing',0,.15,1.88,1.72,1.35,2.0,glass);
  ellipsoid('cockpit-lower-keel',0,-.48,1.8,1.72,.65,1.95,paint);
  ellipsoid('engine-fairing',0,1.02,-.7,1.25,.75,2.5,trim);
  const boom=add(MeshBuilder.CreateCylinder('tapered-tail-boom',{height:5.8,diameterBottom:.72,diameterTop:.23,tessellation:16},scene),paint);boom.rotation.x=-Math.PI/2;boom.position.set(0,.18,-3.9);
  const fin=box('vertical-tail',.08,1.6,1.05,0,.82,-6.5,trim);fin.rotation.x=-.2;
  box('tail-stabilizer',2.15,.06,.58,0,.3,-5.8,paint);
  for(const side of [-1,1]){
   box('aircraft-door-window',.03,.62,1.1,side*.91,.28,.22,glass);
   box('aircraft-door-handle',.045,.035,.22,side*.95,-.12,.46,trim);
   const skid=add(MeshBuilder.CreateTube('landing-skid',{path:[new Vector3(side*.95,-1.15,2.25),new Vector3(side*.95,-1.35,1.95),new Vector3(side*.95,-1.35,-1.6),new Vector3(side*.95,-1.2,-1.85)],radius:.055,tessellation:8},scene),metal);
   skid.receiveShadows=true;
   for(const z of [-.95,1.25])add(MeshBuilder.CreateTube('skid-strut',{path:[new Vector3(side*.62,-.58,z),new Vector3(side*.95,-1.35,z)],radius:.045,tessellation:8},scene),metal);
   box('airframe-identification-band',.025,.13,1.5,side*.97,-.14,-.25,trim);
  }
  const mast=add(MeshBuilder.CreateCylinder('main-rotor-mast',{height:.62,diameter:.10,tessellation:12},scene),metal);mast.position.y=1.53;
  this.rotor=new TransformNode('main-rotor-spin',scene);this.rotor.parent=root;this.rotor.position.y=1.88;
  const hub=add(MeshBuilder.CreateCylinder('main-rotor-hub',{height:.12,diameter:.38,tessellation:14},scene),metal,this.rotor);
  hub.position.y=.025;
  for(let i=0;i<4;i++){const bladeRoot=new TransformNode('rotor-blade-pitch',scene);bladeRoot.parent=this.rotor;bladeRoot.rotation.y=i*Math.PI/2;const blade=box('composite-rotor-blade',.23,.025,4.55,0,0,2.43,rubber,bladeRoot);blade.rotation.z=.06;}
  this.tailRotor=new TransformNode('tail-rotor-spin',scene);this.tailRotor.parent=root;this.tailRotor.position.set(.33,.58,-6.46);
  for(let i=0;i<3;i++){const blade=box('tail-rotor-blade',.035,.87,.12,0,0,0,rubber,this.tailRotor);blade.rotation.x=i*Math.PI/3;}
  const sensor=ellipsoid('observation-gimbal',0,-.89,1.55,.34,.33,.34,trim);sensor.receiveShadows=false;
  batchRigMeshes(this.meshes);
  const beamMaterial=new StandardMaterial('aircraft-searchlight-haze',scene);beamMaterial.disableLighting=true;beamMaterial.emissiveColor=new Color3(.78,.83,.66);beamMaterial.alpha=.05;beamMaterial.backFaceCulling=false;this.materials.push(beamMaterial);
  this.beam=MeshBuilder.CreateCylinder('searchlight-volume',{height:1,diameterTop:12,diameterBottom:.05,tessellation:20,cap:Mesh.NO_CAP},scene);fadeAlong(this.beam);this.beam.material=beamMaterial;this.beam.isPickable=false;this.beam.setEnabled(false);
  this.ownsLight=!sharedLight;this.light=sharedLight??new SpotLight('waypoint-searchlight',Vector3.Zero(),new Vector3(0,-1,0),Math.PI/7,4,scene);this.light.diffuse=new Color3(1,.98,.83);this.light.intensity=0;this.light.range=180;
 }
 /** `darkness` (0 day to 1 night): by day the lamp hardly shows, and its beam in the air not at all. */
 update(state:ReplayAircraft,origin:Vec3,target:Vec3,darkness=1){
  this.root.position.set(state.position.x-origin.x,state.position.y-origin.y,state.position.z-origin.z);
  this.root.rotationQuaternion=Quaternion.FromEulerAngles(0,state.heading,state.bankRad);
  this.rotor.rotation.y=state.rotorAngleRad;this.tailRotor.rotation.x=state.rotorAngleRad*4.6;
  const active=state.searchlight&&state.lineOfSight&&state.phase!=='disabled';
  this.beam.setEnabled(active&&darkness>.15);this.beam.visibility=Math.min(1,darkness);this.light.intensity=active?6*darkness:0;
  if(active){
   const start=this.root.position.add(new Vector3(0,-.8,0)),end=new Vector3(target.x-origin.x,target.y-origin.y,target.z-origin.z),direction=end.subtract(start),length=direction.length();
   if(length<1){this.beam.setEnabled(false);this.light.intensity=0;return;}
   direction.scaleInPlace(1/length);this.light.position.copyFrom(start);this.light.direction.copyFrom(direction);this.light.range=length+15;
   this.beam.position.copyFrom(start.add(direction.scale(length/2)));this.beam.scaling.set(length/65,length,length/65);
   this.beam.rotationQuaternion=Quaternion.FromUnitVectorsToRef(Vector3.Up(),direction,this.beam.rotationQuaternion??new Quaternion());
  }
 }
 dispose(){if(this.ownsLight)this.light.dispose();this.beam.dispose();this.root.dispose(false);for(const material of this.materials)material.dispose();}
}
/** The beam thins out towards the ground: it ends round the car, where the camera is, and an edge there would cut across the picture. */
function fadeAlong(beam:Mesh):void{
 const p=beam.getVerticesData(VertexBuffer.PositionKind)!,colors=new Float32Array(p.length/3*4);
 for(let i=0;i<p.length/3;i++)colors.set([1,1,1,Math.max(0,.5-p[i*3+1]!)**1.5],i*4);
 beam.setVerticesData(VertexBuffer.ColorKind,colors);beam.hasVertexAlpha=true;
}
