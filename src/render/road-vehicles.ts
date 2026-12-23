import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {Scene} from '@babylonjs/core/scene';
import {WHEEL_IDS,type VehicleDefinition} from '../vehicles/types';
import {batchRigMeshes,visualIndices} from './mesh-geometry';
import type {CarVisual} from './car';
import {createMotorcycleVisual} from './police-motorcycle';

/** Glow of a police car's blue and red lamps: they take turns, or both stay lit with reduced motion. */
export function emergencyGlow(active:boolean,timeS:number,reducedMotion:boolean):{blue:[number,number,number];red:[number,number,number]}{
 const blue=active&&(reducedMotion||Math.floor(timeS*5)%2===0),red=active&&(reducedMotion||!blue);return{blue:[0,blue?.8:0,blue?2.2:0],red:[red?2.2:0,red?.12:0,0]};
}
/** Original metre-scale ordinary transport. Each body class has its own silhouette;
 * a van or delivery truck never uses a player hypercar mesh. */
export function createRoadVehicleVisual(scene:Scene,def:VehicleDefinition):CarVisual {
 if(!def.bodyStyle||def.bodyStyle==='hypercar')throw new Error('An ordinary body definition is required');
 if(def.bodyStyle==='motorcycle')return createMotorcycleVisual(scene,def);
 const root=new TransformNode(def.id+'-rig',scene),coach=new TransformNode('coachwork',scene);coach.parent=root;
 const meshes:Mesh[]=[],materials:PBRMaterial[]=[];
 function mat(name:string,color:string,metallic=0,roughness=.5){const m=new PBRMaterial(name+'-'+root.uniqueId,scene);m.albedoColor=Color3.FromHexString(color);m.metallic=metallic;m.roughness=roughness;materials.push(m);return m;}
 const paint=mat('road-paint',def.baseColor,.65,.29),trim=mat('road-trim','#20282b',.1,.7),rubber=mat('road-tires','#15191b',0,.85),metal=mat('road-alloy','#899397',.86,.3),glass=mat('road-glazing','#193d4b',.15,.16);
 const lamps=mat('road-tail-lights','#c02218',.1,.26),headlamps=mat('road-headlamps','#e1eddf',.1,.23),white=mat('road-ivory','#e0e5de',.12,.4);
 lamps.emissiveColor.set(.65,.018,.008);headlamps.emissiveColor.set(.8,.83,.71);
 const blue=mat('waypoint-blue','#2c83be',.1,.24),red=mat('waypoint-red','#cb4329',.1,.24);
 const add=(mesh:Mesh,material:PBRMaterial,parent:TransformNode=coach)=>{mesh.parent=parent;mesh.material=material;mesh.receiveShadows=true;meshes.push(mesh);return mesh;};
 const box=(name:string,width:number,height:number,depth:number,x:number,y:number,z:number,material:PBRMaterial,parent:TransformNode=coach)=>{const mesh=add(MeshBuilder.CreateBox(name,{width,height,depth},scene),material,parent);mesh.position.set(x,y-def.cogHeightM,z);return mesh;};
 const w=def.widthM,l=def.lengthM,h=def.heightM,style=def.bodyStyle;
 const axles=[def.wheelbaseM*(1-def.frontWeightFraction),-def.wheelbaseM*def.frontWeightFraction];
 function lowerBody(){
  const r=def.wheelRadiusM*1.12,controls=[-.5,-.42,-.22,.23,.43,.5],widths=[.81,.97,1,1,.94,.78];
  const rows=[...new Set([...controls.map(z=>z*l),...axles.flatMap(a=>Array.from({length:13},(_,i)=>a+Math.cos(i/12*Math.PI)*r))])].filter(z=>Math.abs(z)<=l*.5).sort((a,b)=>a-b);
  const positions:number[]=[],indices:number[]=[],uvs:number[]=[];
  for(const z of rows){let k=0;while(k<4&&z/l>controls[k+1]!)k++;const t=(z/l-controls[k]!)/(controls[k+1]!-controls[k]!),width=w*.5*(widths[k]!+(widths[k+1]!-widths[k]!)*t);
   const opening=Math.max(.22,...axles.map(a=>Math.abs(z-a)<r?def.wheelRadiusM+Math.sqrt(Math.max(0,r*r-(z-a)**2)):.22));
   const top=h*(z>l*.28?.46:.57),fender=Math.max(top*.92,opening+.04);
   const ring=[[-width*.86,top],[-width,fender],[-width,opening],[-width*.72,.2],[width*.72,.2],[width,opening],[width,fender],[width*.86,top]];
   for(let j=0;j<8;j++){positions.push(ring[j]![0]!,ring[j]![1]!-def.cogHeightM,z);uvs.push(j/7,z/l+.5);}
  }
  for(let i=0;i<rows.length-1;i++)for(let j=0;j<8;j++){const a=i*8+j,b=i*8+(j+1)%8;indices.push(a,b,a+8,b,b+8,a+8);}
  const end=(rows.length-1)*8;for(let j=1;j<7;j++)indices.push(0,j+1,j,end,end+j,end+j+1);
  const body=new Mesh('ordinary-formed-panels',scene),data=new VertexData(),normals:number[]=[];data.positions=positions;data.indices=visualIndices(indices);data.uvs=uvs;VertexData.ComputeNormals(positions,data.indices,normals);data.normals=normals;data.applyToMesh(body);add(body,paint);
 }
 function cabin(back:number,front:number,roofBack:number,roofFront:number,bottom:number,top:number,width:number){
  const positions=[-width/2,bottom-def.cogHeightM,back,width/2,bottom-def.cogHeightM,back,-width*.43,top-def.cogHeightM,roofBack,width*.43,top-def.cogHeightM,roofBack,-width*.43,top-def.cogHeightM,roofFront,width*.43,top-def.cogHeightM,roofFront,-width/2,bottom-def.cogHeightM,front,width/2,bottom-def.cogHeightM,front];
  const indices=[0,1,2,1,3,2,2,3,4,3,5,4,4,5,6,5,7,6,0,2,6,2,4,6,1,7,3,3,7,5];
  const mesh=new Mesh('ordinary-window-surfaces',scene),data=new VertexData(),normals:number[]=[];data.positions=positions;data.indices=indices;VertexData.ComputeNormals(positions,indices,normals);data.normals=normals;data.applyToMesh(mesh);add(mesh,glass);
  box('formed-roof',width*.86,.055,roofFront-roofBack,0,top+.018,(roofBack+roofFront)/2,paint);
  for(const side of [-1,1]){
   const pillar=box('central-door-pillar',.045,top-bottom,.085,side*width*.47,(top+bottom)/2,(roofBack+roofFront)/2,trim);pillar.rotation.z=side*.05;
   box('window-belt-trim',.025,.025,front-back,side*width*.5,bottom+.01,(front+back)/2,metal);
  }
 }
 if(style==='sedan'||style==='estate'){
  lowerBody();const estate=style==='estate';cabin(-l*(estate?.42:.30),l*.24,-l*(estate?.34:.17),l*.10,h*.57,h*.98,w*.84);
  for(const side of [-1,1]){
   for(const z of [-l*.14,l*.12]){box('door-handle',.032,.028,.14,side*w*.497,h*.52,z,metal);box('door-shut-line',.006,h*.32,.009,side*w*.5,h*.36,z+.15,trim);}
   box('rocker-trim',.035,.06,l*.54,side*w*.48,.25,0,trim);
   if(estate)box('estate-roof-rail',.045,.05,l*.44,side*w*.31,h*1.015,-l*.1,metal);
  }
 }else if(style==='van'){
  lowerBody();box('van-load-body',w*.97,h*.67,l*.69,0,h*.64,-l*.15,paint);
  cabin(l*.12,l*.48,l*.14,l*.36,h*.53,h*.96,w*.90);
  for(const side of [-1,1]){box('van-side-protection',.035,.12,l*.77,side*w*.49,.72,-l*.08,trim);box('van-sliding-track',.02,.022,l*.37,side*w*.49,h*.73,-l*.10,metal);box('van-door-handle',.035,.04,.20,side*w*.494,h*.53,l*.09,trim);}
  box('cargo-door-division',.012,h*.63,.012,0,h*.64,-l*.496,trim);
  for(const x of [-w*.3,w*.3])box('cargo-door-hinge',.055,.13,.025,x,h*.52,-l*.499,metal);
 }else{
  box('truck-frame',w*.62,.23,l*.87,0,.87,-l*.02,trim);
  box('freight-box',w*.97,h*.65,l*.70,0,h*.665,-l*.13,white);
  box('cab-lower',w*.94,h*.34,l*.20,0,h*.36,l*.39,paint);
  cabin(l*.26,l*.498,l*.28,l*.45,h*.51,h*.82,w*.94);
  box('cab-roof-fairing',w*.87,.18,l*.17,0,h*.86,l*.36,paint);
  for(const side of [-1,1]){
   box('freight-graphic-band',.012,.19,l*.56,side*w*.489,h*.55,-l*.13,paint);
   box('freight-edge-rail',.03,.05,l*.70,side*w*.49,h*.99,-l*.13,metal);
   box('truck-entry-step',.28,.055,.63,side*w*.43,.59,l*.36,metal);
   for(let z=-l*.46;z<l*.2;z+=1.2)box('freight-panel-rib',.018,h*.60,.022,side*w*.492,h*.66,z,metal);
  }
  for(const x of [-w*.27,w*.27])box('freight-door-lock',.035,h*.5,.03,x,h*.66,-l*.483,metal);
 }
 const bumperY=style==='truck'?.83:.35;
 for(const side of [-1,1]){
  const lamp=box('headlamp-module',w*.21,style==='truck'?.14:.10,.04,side*w*.30,style==='truck'?1.15:h*.43,l*.497,headlamps);lamp.rotation.y=side*-.07;
  box('rear-signal-cluster',w*.12,.13,.035,side*w*.37,style==='truck'?1.0:h*.43,-l*.501,lamps);
  box('mirror-stalk',.14,.028,.04,side*w*.53,h*(style==='truck'?.67:.64),l*(style==='truck'?.37:.17),trim);
  box('mirror-housing',.13,.12,.21,side*w*.58,h*(style==='truck'?.67:.64),l*(style==='truck'?.37:.17),paint);
  box('mirror-reflector',.11,.085,.008,side*w*.58,h*(style==='truck'?.67:.64),l*(style==='truck'?.37:.17)-.108,metal);
 }
 box('front-bumper',w*.91,.12,.09,0,bumperY,l*.485,trim);box('rear-bumper',w*.91,.10,.10,0,bumperY,-l*.487,trim);
 box('grille',w*.46,.12,.025,0,h*(style==='truck'?.29:.43),l*.504,def.propulsion==='electric'?paint:trim);
 box('registration-panel',.31,.095,.012,0,bumperY+.1,-l*.506,white);
 if(def.emergencyRole==='police'){
  // The fast one: a push bar in front and a lip on the boot tell it from the patrol saloons.
  if(def.id==='police-interceptor'){box('pursuit-boot-lip',w*.78,.05,.2,0,h*.66,-l*.47,trim);box('pursuit-push-bar',w*.42,.05,.06,0,.56,l*.525,trim);for(const side of [-1,1])box('pursuit-push-post',.05,.36,.06,side*w*.17,.42,l*.522,trim);}
  for(const side of [-1,1]){box('waypoint-ivory-band',.014,.15,l*.53,side*w*.499,h*.46,-.02,white);}
 }
 const emergencyParts:Mesh[]=[];
 if(def.emergencyRole==='police'){
  box('waypoint-lightbar-base',w*.66,.045,.20,0,h+0.07,-.1,trim);
  emergencyParts.push(box('waypoint-blue-lamp',w*.30,.08,.17,-w*.16,h+.13,-.1,blue),box('waypoint-red-lamp',w*.30,.08,.17,w*.16,h+.13,-.1,red));
  box('waypoint-antenna',.012,.32,.012,w*.22,h+.18,-l*.2,trim);
 }
 const wheels:CarVisual['wheels']=[];
 for(const front of [true,false])for(const side of [-1,1]){
  const steer=new TransformNode('road-wheel-steer',scene);steer.parent=root;steer.position.set(side*def.trackM/2,def.wheelRadiusM-def.cogHeightM,axles[front?0:1]!);
  const spin=new TransformNode('road-wheel-spin',scene);spin.parent=steer;
  const width=style==='truck'?.29:.24;
  const tire=add(MeshBuilder.CreateCylinder('ordinary-tire',{diameter:def.wheelRadiusM*2,height:width,tessellation:20},scene),rubber,spin);tire.rotation.z=Math.PI/2;
  const disc=add(MeshBuilder.CreateCylinder('ordinary-wheel-disc',{diameter:def.wheelRadiusM*1.45,height:width+.012,tessellation:16},scene),metal,spin);disc.rotation.z=Math.PI/2;
  const hub=add(MeshBuilder.CreateCylinder('ordinary-wheel-hub',{diameter:def.wheelRadiusM*.42,height:width+.035,tessellation:12},scene),trim,spin);hub.rotation.z=Math.PI/2;
  for(let k=0;k<5;k++){const angle=k*Math.PI*.4;const aperture=add(MeshBuilder.CreateCylinder('wheel-vent',{diameter:def.wheelRadiusM*.19,height:.01,tessellation:7},scene),trim,spin);aperture.rotation.z=Math.PI/2;aperture.position.set(side*(width/2+.01),Math.cos(angle)*def.wheelRadiusM*.49,Math.sin(angle)*def.wheelRadiusM*.49);}
  if(style==='truck'&&!front){const dual=add(MeshBuilder.CreateCylinder('truck-inner-dual',{diameter:def.wheelRadiusM*2,height:width,tessellation:20},scene),rubber,spin);dual.rotation.z=Math.PI/2;dual.position.x=-side*.31;}
  wheels.push({steer,spin,front});
 }
 batchRigMeshes(meshes,new Set(emergencyParts));
 return {root,wheels,paint,lamps,meshes,cockpitEye:new Vector3(-w*.2,h*.75-def.cogHeightM,l*.06),
  update(state,brake=false){paint.albedoColor=Color3.FromHexString(state.cosmetics.paint);coach.scaling.y=1-state.damage.body*.08;lamps.emissiveColor.set(brake?2:.65,.018,.008);
   for(let i=0;i<wheels.length;i++){const wheel=wheels[i]!,ws=state.wheels[WHEEL_IDS[i]!],load=def.massKg*9.80665*(wheel.front?def.frontWeightFraction:1-def.frontWeightFraction)/2;
    wheel.steer.position.y=def.wheelRadiusM-def.cogHeightM+ws.compressionM-load/def.springRateNPerM;wheel.steer.rotation.y=wheel.front?state.steeringAngleRad:0;wheel.spin.rotation.x=ws.angleRad;}
  },
  setEmergency(active,time,reducedMotion){const glow=emergencyGlow(active,time,reducedMotion);blue.emissiveColor.set(...glow.blue);red.emissiveColor.set(...glow.red);},
  dispose(){root.dispose(false);for(const material of materials)material.dispose();},
 };
}
