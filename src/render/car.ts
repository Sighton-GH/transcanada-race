import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {keepGlassDepthPass} from './glass-prepass';
import {Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {DynamicTexture} from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type {Scene} from '@babylonjs/core/scene';
import {dressCarGlass} from './car-palette';
import {damageZones,deformBody,looseBumperPose,wheelTilt,type BodyFrame,type DamageZones} from './damage-shape';
import {batchRigMeshes} from './mesh-geometry';
import {setRoughness} from './material-uniforms';
import {carDesign,bodyWidthAt,deckAt,axlePositions,wheelArchRadius} from './car-design';
import {carFiller,FILLER_RADIUS_M} from './car-filler';
import {surfaceMesh,bodySurface,bodyTopAt,bodyZAt,gridSurface,joinSurfaces,tyreSurface,annulusSurface,spokeSurface} from './car-surfaces';
import {WHEEL_IDS,type VehicleDefinition,type VehicleState} from '../vehicles/types';
export interface CarWeather{wetness:number;wiperActive:boolean;timeS:number;}
export interface CarMirrorSurface{mesh:Mesh;normal:Vector3;up:Vector3;}
export interface CarVisual{
 root:TransformNode;wheels:{steer:TransformNode;spin:TransformNode;front:boolean}[];paint:PBRMaterial;lamps:PBRMaterial;
 cockpitEye:Vector3;meshes:Mesh[];/** What parts move with besides the wheels, each after what carries it: a motorcycle's lean. */carriers?:TransformNode[];steeringWheel?:TransformNode;mirrorSurfaces?:CarMirrorSurface[];
 update:(state:VehicleState,brake?:boolean)=>void;setWeather?:(weather:CarWeather)=>void;/** Opens the fuel or charging cover on the car's left (-1) or right (1) by 0 to 1; 0 closes both. */setFiller?:(side:-1|0|1,open:number)=>void;
 /** From now on another copy of the bodywork (actor-visual.ts) is bent to the damage, not the parts made here. */handOverBody?:(bend:(zones:DamageZones)=>void)=>void;
 setEmergency?:(active:boolean,timeS:number,reducedMotion:boolean)=>void;dispose:()=>void;
}
/** Glow of the tail lamps, running and braking. */
export const RUNNING_GLOW=[.7,.035,.012] as const,BRAKE_GLOW=[2,.035,.012] as const;
export const paintRoughness=(metallic:number,wetness:number)=>.28-Math.max(0,metallic)*.10-wetness*.045,paintCoatRoughness=(wetness:number)=>.11-wetness*.05;
/** Turns, steers and springs the wheels of a car as its state has them, leaning on bent suspension. */
export function poseWheels(def:VehicleDefinition,wheels:CarVisual['wheels'],state:VehicleState,bent=true):void{
 for(let i=0;i<wheels.length;i++){const wheel=wheels[i]!,id=WHEEL_IDS[i]!,ws=state.wheels[id],share=wheel.front?def.frontWeightFraction:1-def.frontWeightFraction;
  wheel.steer.position.y=def.wheelRadiusM-def.cogHeightM+ws.compressionM-def.massKg*9.80665*share/(2*def.springRateNPerM);
  const tilt=bent?wheelTilt(id,state.damage.wheels[id]):null;wheel.steer.rotation.y=(wheel.front?state.steeringAngleRad:0)+(tilt?.toeRad??0);wheel.steer.rotation.z=tilt?.camberRad??0;wheel.spin.rotation.x=ws.angleRad;}
}
const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));
/** Original dimensioned surfaces. No manufacturer meshes, logos or design replicas. */
export function createCarVisual(scene:Scene,def:VehicleDefinition,detailed=true):CarVisual{
 const root=new TransformNode(def.id+'-rig',scene),meshes:Mesh[]=[],materials:PBRMaterial[]=[],textures:DynamicTexture[]=[],protectedMeshes=new Set<Mesh>();
 const design=carDesign(def),l=def.lengthM,w=def.widthM,h=def.heightM,cog=def.cogHeightM;
 const mat=(name:string,color:string,metallic=0,roughness=.5)=>{const m=new PBRMaterial(name+'-'+root.uniqueId,scene);m.albedoColor=Color3.FromHexString(color);m.metallic=metallic;m.roughness=roughness;materials.push(m);return m;};
 const paint=mat('paint',def.baseColor,.7,.21);paint.clearCoat.isEnabled=true;paint.clearCoat.intensity=.95;paint.clearCoat.roughness=.11;
 const carbon=mat('carbon','#151b20',.2,.39),rubber=mat('rubber','#131518',0,.88),alloy=mat('wheel-alloy','#929b9e',.9,.25),steel=mat('brake-steel','#697579',.95,.4),glass=mat('glass','#1c3038',0,.075),interior=mat('leather','#252b2e',0,.73),trim=mat('brushed-trim','#8b989b',.84,.35),caliper=mat('caliper',design.accent,.3,.4),lamps=mat('brake-light','#a81917',.1,.2),white=mat('led','#d8e5e7',.12,.17),stripeMat=mat('stripe','#e4e5dc',.2,.26),lens=mat('lamp-cover','#101922',.15,.11);lens.clearCoat.isEnabled=true;lens.clearCoat.intensity=1;lens.clearCoat.roughness=.055;
 dressCarGlass(glass);
 lamps.emissiveColor.set(...RUNNING_GLOW);white.emissiveColor.set(.7,.85,.92);
 const add=(mesh:Mesh,m:PBRMaterial,parent:TransformNode=root)=>{mesh.material=m;mesh.parent=parent;mesh.receiveShadows=true;meshes.push(mesh);return mesh;};
 const box=(name:string,width:number,height:number,depth:number,x:number,y:number,z:number,m:PBRMaterial,parent:TransformNode=root,relative=false)=>{const mesh=add(MeshBuilder.CreateBox(name,{width,height,depth},scene),m,parent);mesh.position.set(x,y-(relative?0:cog),z);return mesh;};
 // Small hardware/seat surfaces need smooth normals, not thousands of invisible pole triangles.
 const oval=(name:string,width:number,height:number,depth:number,x:number,y:number,z:number,m:PBRMaterial,parent:TransformNode=root,relative=false)=>{const mesh=add(MeshBuilder.CreateSphere(name,{diameter:1,segments:detailed?12:8},scene),m,parent);mesh.scaling.set(width,height,depth);mesh.position.set(x,y-(relative?0:cog),z);return mesh;};
 const tube=(name:string,path:Vector3[],radius:number,m:PBRMaterial,parent:TransformNode=root)=>add(MeshBuilder.CreateTube(name,{path,radius,tessellation:detailed?8:5,cap:Mesh.CAP_ALL},scene),m,parent);
 const local=(x:number,y:number,z:number)=>new Vector3(x,y-cog,z);
 const curve=(point:(t:number)=>Vector3,steps=detailed?24:10)=>Array.from({length:steps+1},(_,i)=>point(i/steps));
 const bodyData=bodySurface(def,design,detailed),body=add(surfaceMesh(scene,'sculpted-body',bodyData,true),paint);protectedMeshes.add(body);body.metadata={design:design.name,source:'original-authoring',units:'metres',wheelArchRadiusM:wheelArchRadius(def)};
 for(const axle of axlePositions(def))for(const side of [-1,1]){
  const radius=wheelArchRadius(def),centerX=side*def.trackM*.5;
  add(surfaceMesh(scene,'wheel-well-liner',gridSurface(detailed?28:14,2,(u,v)=>{const a=v*Math.PI;return local(centerX+side*(u-.5)*.36,def.wheelRadiusM+Math.sin(a)*(radius-.004),axle+Math.cos(a)*(radius-.004));},()=>new Vector3(0,-1,0))),carbon);
  tube('rolled-fender-lip',curve(t=>{const a=t*Math.PI,z=axle+Math.cos(a)*radius;return local(side*bodyWidthAt(def,design,z)*1.001,def.wheelRadiusM+Math.sin(a)*radius+.007,z);}),.009,paint);
 }
 const cabinHalf=w*design.cabinWidth*.5,roofHalf=cabinHalf*.77,cabBack=l*design.cabinBack,cabFront=l*design.cabinFront,roofBack=l*design.roofBack,roofFront=l*design.roofFront;
 const roofPoint=(u:number,v:number)=>{const side=2*u-1,half=roofHalf*(.96+.04*Math.sin(v*Math.PI));return local(side*half,h-design.roofCrown*side*side-.012*Math.sin(v*Math.PI),roofBack+(roofFront-roofBack)*v+.09*(2*v-1)*(1-side*side));};
 const windshield=(u:number,v:number)=>{const side=2*u-1,top=roofPoint(u,1),baseZ=cabFront+.10*(1-side*side),base=Math.max(h*.61,bodyTopAt(def,design,side*cabinHalf,baseZ)+.012),half=cabinHalf+(roofHalf*.96-cabinHalf)*v;return local(side*half,base*(1-v)+(top.y+cog)*v+.012*(1-side*side)*(1-v),baseZ+(top.z-baseZ)*v-.025*(1-side*side)*Math.sin(Math.PI*v));};
 const rearGlass=(u:number,v:number)=>{const side=2*u-1,top=roofPoint(u,0),baseZ=cabBack-.055*(1-side*side),half=cabinHalf*.96+(roofHalf*.96-cabinHalf*.96)*v,base=bodyTopAt(def,design,side*cabinHalf*.96,baseZ)+.012;return local(side*half,base*(1-v)+(top.y+cog)*v,baseZ+(top.z-baseZ)*v+.015*(1-side*side)*Math.sin(Math.PI*v));};
 const sideWindow=(side:number,u:number,v:number)=>{const lowZ=cabBack+(cabFront-cabBack)*u,top=roofPoint(side===-1?0:1,u),baseHalf=cabinHalf*(.96+.04*u),half=baseHalf+(Math.abs(top.x)-baseHalf)*v;return local(side*(half+.012*Math.sin(u*Math.PI)*Math.sin(v*Math.PI)),(bodyTopAt(def,design,side*baseHalf,lowZ)+.012)*(1-v)+(top.y+cog)*v,lowZ+(top.z-lowZ)*v);};
 const glazed=[gridSurface(detailed?12:5,detailed?20:8,windshield,()=>new Vector3(0,.6,1))];
 if(!design.openRoof){
  glazed.push(gridSurface(detailed?10:4,detailed?18:8,rearGlass,()=>new Vector3(0,.6,-1)));
  for(const side of [-1,1]){glazed.push(gridSurface(detailed?10:4,detailed?14:6,(u,v)=>sideWindow(side,u,v),()=>new Vector3(side,0,0)));add(surfaceMesh(scene,'formed-rear-sail-panel',gridSurface(detailed?10:4,4,(u,v)=>sideWindow(side,u*.14,v).add(new Vector3(side*.004,0,0)),()=>new Vector3(side,0,0))),paint);tube('side-window-seal',curve(t=>sideWindow(side,t,0).add(new Vector3(side*.003,0,0))),.006,carbon);}
  const roof=gridSurface(detailed?10:4,detailed?16:6,roofPoint,()=>Vector3.Up());if(design.glassRoof)glazed.push(roof);else add(surfaceMesh(scene,'curved-roof-panel',roof),paint);
 }
 const glazing=add(surfaceMesh(scene,'swept-glazing',joinSurfaces(glazed)),glass);keepGlassDepthPass(glazing);protectedMeshes.add(glazing);
 // Wide formed pillar bands join the roof and body; round exposed tubes read
 // as a roll cage and leave a visibly unfinished canopy outline.
 for(const side of [0,1]){add(surfaceMesh(scene,'formed-a-pillar',gridSurface(detailed?20:8,2,(u,v)=>windshield(side+(u-.5)*.045,v).add(new Vector3(0,.005,.003)),()=>new Vector3(0,.6,1))),paint);if(!design.openRoof){add(surfaceMesh(scene,'formed-c-pillar',gridSurface(detailed?20:8,2,(u,v)=>rearGlass(side+(u-.5)*.05,v).add(new Vector3(0,.005,-.003)),()=>new Vector3(0,.6,-1))),paint);add(surfaceMesh(scene,'formed-roof-rail',gridSurface(detailed?16:8,2,(u,v)=>roofPoint(side+(u-.5)*.045,v).add(new Vector3(0,.004,0)),()=>Vector3.Up())),paint);}}
 add(surfaceMesh(scene,'windshield-header',gridSurface(2,detailed?24:12,(u,v)=>windshield(u,.985+v*.035).add(new Vector3(0,.004,0)),()=>new Vector3(0,.6,1))),paint);
 tube('windshield-cowl',curve(t=>windshield(t,0)),.012,carbon);if(!design.openRoof)tube('rear-screen-base',curve(t=>rearGlass(t,0)),.009,carbon);
 const stripes:Mesh[]=[];
 const stripePatch=(name:string,start:number,end:number,roof=false)=>{for(const side of [-1,1]){const width=w*.041,center=side*w*.032,patch=gridSurface(detailed?30:14,2,(u,v)=>{const x=center+(u-.5)*width,z=start+(end-start)*v;if(roof){const p=roofPoint((x/roofHalf+1)/2,(z-roofBack)/(roofFront-roofBack));p.y+=.0025;return p;}return local(x,bodyTopAt(def,design,x,z)+.0025,z);},()=>Vector3.Up());const mesh=add(surfaceMesh(scene,name,patch),stripeMat);stripes.push(mesh);protectedMeshes.add(mesh);mesh.setEnabled(false);}};
 stripePatch('hood-vinyl',cabFront+.012,l*.493);stripePatch('deck-vinyl',-l*.493,cabBack-.012);if(!design.openRoof&&!design.glassRoof)stripePatch('roof-vinyl',roofBack,roofFront,true);
 const frontZ=l*.5,rearZ=-l*.5,rearHalf=bodyWidthAt(def,design,-l*.5),rearVentY=.17+(deckAt(def,design,-l*.5)-.17)*.42;
 const endDepth=(x:number,z:number)=>bodyZAt(def,design,x,Math.sign(z)*l*.5)+(z-Math.sign(z)*l*.5);
 const outline=(width:number,height:number,z:number,y:number)=>curve(t=>{const a=t*Math.PI*2,x=Math.sign(Math.cos(a))*Math.pow(Math.abs(Math.cos(a)),.48)*width*.5;return local(x,y+Math.sign(Math.sin(a))*Math.pow(Math.abs(Math.sin(a)),.48)*height*.5,endDepth(x,z));},detailed?32:16);
 const intake=(name:string,width:number,height:number,y:number,z:number)=>{add(surfaceMesh(scene,name,gridSurface(4,detailed?32:16,(u,v)=>{const x=(2*u-1)*width*.5,half=height*.5*Math.pow(Math.max(0,1-Math.abs(2*u-1)**4),.25);return local(x,y+(2*v-1)*half,endDepth(x,z));},()=>new Vector3(0,0,Math.sign(z)))),carbon);tube(name+'-rim',outline(width,height,z+(z>0?.006:-.006),y),.007,paint);};
 intake('front-air-inlet',w*design.intake,.14,h*.265,frontZ+.006);intake('rear-vent',rearHalf*1.65,.10,rearVentY,rearZ-.006);
 add(surfaceMesh(scene,'formed-front-splitter',gridSurface(2,detailed?24:12,(u,v)=>local((u*2-1)*w*.47,.155+.015*(1-(2*u-1)**2),l*.365+v*l*.137-.045*(2*u-1)**2),()=>Vector3.Up())),carbon);
 add(surfaceMesh(scene,'rear-diffuser',gridSurface(2,8,(u,v)=>local((u*2-1)*bodyWidthAt(def,design,-l*.5+v*l*.16)*.94,.14+v*.11,-l*.5+v*l*.16),()=>new Vector3(0,-1,-.2))),carbon);
 for(let fin=-2;fin<=2;fin++)box('diffuser-strake',.012,.12,l*.16,fin*rearHalf*.28,.18,-l*.425,carbon);
 for(const side of [-1,1]){
  const lampPoint=(x:number,z:number,offset:number)=>local(x,bodyTopAt(def,design,x,z)+offset,bodyZAt(def,design,x,z)),lampDx=side*w*.165,lampDz=-l*.075,lampLength=Math.hypot(lampDx,lampDz);
  add(surfaceMesh(scene,'flush-headlamp-lens',gridSurface(detailed?20:10,4,(u,v)=>{const width=.070*(.52+.48*Math.sin(Math.PI*v)),offset=(u-.5)*width,x=side*w*(.245+.165*v)+lampDz/lampLength*offset,z=l*(.465-.075*v)-lampDx/lampLength*offset;return lampPoint(x,z,.004);},()=>new Vector3(0,1,.3))),lens);
  const lightPath=curve(t=>lampPoint(side*w*(.245+.165*t),l*(.465-.075*t),.013),detailed?18:8);tube('daylight-signature',lightPath,.005,white);
  if(design.lamp==='split')tube('second-led-blade',curve(t=>lampPoint(side*w*(.245+.165*t),l*(.465-.075*t)-.018,.013),detailed?18:8),.0035,white);
  if(design.lamp==='arc'){const p=lightPath.at(-1)!;tube('curved-led-return',curve(t=>lampPoint(p.x-side*.045*Math.sin(t*Math.PI/2),p.z+.018*t,.013),10),.0045,white);}
  if(design.lamp==='blade'){const p=lightPath[0]!;tube('longitudinal-led-return',curve(t=>lampPoint(p.x,p.z+.045*t,.013),8),.004,white);}
  const tailWidth=rearHalf*.92,tailPoint=(t:number,offsetY:number,offsetZ:number)=>{const x=side*tailWidth*(.15+.8*t);return local(x,.17+(bodyTopAt(def,design,x,rearZ)-.17)*.80+offsetY,bodyZAt(def,design,x,rearZ)-offsetZ);};
  add(surfaceMesh(scene,'flush-tail-lamp-lens',gridSurface(detailed?20:10,2,(u,v)=>tailPoint(v,(u-.5)*.052,.004),()=>new Vector3(0,0,-1))),lens);
  tube('rear-light-ribbon',curve(t=>tailPoint(t,0,.013),16),.005,lamps);
  tube('formed-side-sill',curve(t=>{const z=l*(-.24+.48*t);return local(side*bodyWidthAt(def,design,z)*.986,.235+.018*Math.sin(Math.PI*t),z);}),.034,carbon);
  const sideIntake=oval('side-cooling-channel',.025,.17,l*.15,side*bodyWidthAt(def,design,-l*.10)*1.003,h*.43,-l*.11,carbon);sideIntake.rotation.y=side*.04;
  tube('door-shutline',curve(t=>{const z=l*(.16-.34*t);return local(side*bodyWidthAt(def,design,z)*1.002,h*(.59-.24*Math.sin(Math.PI*t)),z);}),.0038,carbon);
  box('flush-door-release',.012,.022,.115,side*bodyWidthAt(def,design,.04*l)*1.006,h*.56,.04*l,trim);
  if(def.propulsion!=='electric'){const exhaust=add(surfaceMesh(scene,'exhaust-tip',annulusSurface(.026,.035,.085,detailed?24:12)),steel);exhaust.rotation.y=Math.PI/2;exhaust.position.set(side*Math.min(w*.225,rearHalf*.65),.30-cog,bodyZAt(def,design,side*Math.min(w*.225,rearHalf*.65),rearZ)-.025);}
 }
 if(detailed){for(let row=0;row<2;row++)for(let j=-5;j<=5;j++)box('rear-grille-louvre',rearHalf*.13,.006,.012,j*rearHalf*.14,rearVentY+(row-.5)*.04,bodyZAt(def,design,j*rearHalf*.14,rearZ)-.018,steel);const emblem=box('original-waypoint-emblem',.045,.009,.055,0,deckAt(def,design,l*.39)+.018,l*.39,trim);emblem.rotation.y=Math.PI/4;}
 if(design.wing==='bridge'||design.wing==='blade'){const y=design.wing==='bridge'?h*.88:h*.66,z=-l*.37;if(design.wing==='bridge')for(const side of [-1,1])box('wing-upright',.035,h*.17,.10,side*w*.27,y-h*.10,z,carbon);add(surfaceMesh(scene,'swept-aero-wing',gridSurface(5,detailed?26:12,(u,v)=>{const side=2*u-1;return local(side*w*.46,y+.025*(1-side*side)+.025*Math.sin(v*Math.PI),z+(v-.5)*.25+.07*side*side);},()=>Vector3.Up())),carbon);}
 if(design.wing==='fins'){const finMat=mat('fin-carbon','#151b20',.2,.39);finMat.backFaceCulling=false;for(const side of [-1,1])add(surfaceMesh(scene,'dorsal-stability-fin',gridSurface(4,8,(u,v)=>local(side*w*(.23+.025*v),h*.60+u*.19*Math.sin(v*Math.PI),l*(-.41+.19*v)),()=>new Vector3(side,0,0))),finMat);}
 if(design.openRoof)for(const side of [-1,1]){tube('spider-roll-hoop',curve(t=>local(side*.34+Math.cos(t*Math.PI)*.155,h*.75+Math.sin(t*Math.PI)*h*.205,-l*.10),20),.027,trim);oval('sculpted-spider-buttress',.32,.19,l*.22,side*.34,h*.67,-l*.215,paint);}
 // The filler over each rear wheel (car-filler.ts): a seam round the cover, and under it a dark opening that shows only while the cover stands open.
 const fillers=(detailed?[-1,1] as const:[]).map(side=>{const seat=(name:string)=>{const node=new TransformNode(name,scene),{position,axis}=carFiller(def,side);node.parent=root;node.position.copyFrom(position);node.rotationQuaternion=Quaternion.FromUnitVectorsToRef(Vector3.Up(),axis,new Quaternion());return node;},r=FILLER_RADIUS_M;
  const seam=seat('filler-seam');add(MeshBuilder.CreateTorus('energy-service-seam',{diameter:r*2.3,thickness:.004,tessellation:28},scene),carbon,seam);
  const open=seat('open-filler');const well=add(MeshBuilder.CreateCylinder('energy-service-opening',{diameter:r*2,height:.02,tessellation:24},scene),rubber,open);add(MeshBuilder.CreateTorus('energy-service-collar',{diameter:r*2,thickness:.012,tessellation:24},scene),steel,open).position.y=.006;well.position.y=-.004;
  const hinge=new TransformNode('filler-cover-hinge',scene);hinge.parent=open;hinge.position.set(0,.006,r*1.2);const cover=add(MeshBuilder.CreateCylinder('energy-service-cover',{diameter:r*2.3,height:.008,tessellation:28},scene),paint,hinge);cover.position.z=-r*1.2;open.setEnabled(false);
  return{side,seam,open,hinge};});
 /** Opens the cover on one side (0 closes both). */
 const setFiller=(side:-1|0|1,amount:number)=>{for(const filler of fillers){const open=filler.side===side?clamp(amount,0,1):0;filler.open.setEnabled(open>0);filler.hinge.rotation.x=open*2;}};
 const mirrorSurfaces:CarMirrorSurface[]=[];
 // Aimed as a driver sets them: from the driver's eye each shows the road behind, the outer ones a little to their own side. Facing straight back they showed the sky.
 const eye=new Vector3(design.driverX,h*.845-cog,design.driverX===0?-.015:0);
 const aimMirror=(surface:Mesh,at:Vector3,behind:Vector3,standOffM=0)=>{const normal=eye.subtract(at).normalize().add(behind.normalize()).normalize();surface.position.copyFrom(at).addInPlace(normal.scale(standOffM));surface.rotation.set(Math.asin(normal.y),Math.atan2(-normal.x,-normal.z),0);protectedMeshes.add(surface);mirrorSurfaces.push({mesh:surface,normal,up:Vector3.Up()});};
 for(const side of [-1,1]){const mx=side*w*.535,my=h*.71,mz=l*.14;tube('mirror-stalk',[local(side*w*.45,my-.025,mz-.025),local(mx,my,mz)],.017,carbon);const shell=oval('aero-mirror-housing',.23,.10,.18,mx,my+.014,mz,paint);shell.rotation.y=side*.20;const mirrorMaterial=mat('mirror-silver','#e2e8ea',1,.02),surface=add(MeshBuilder.CreatePlane('side-mirror-surface',{width:.175,height:.067},scene),mirrorMaterial);aimMirror(surface,new Vector3(mx,my+.014-cog,mz),new Vector3(side*.1,-.03,-1),.094);}
 const wheels:CarVisual['wheels']=[];
 for(const front of [true,false])for(const side of [-1,1]){
  const steer=new TransformNode('wheel-steering',scene);steer.parent=root;steer.position.set(side*def.trackM*.5,def.wheelRadiusM-cog,def.wheelbaseM*(front?1-def.frontWeightFraction:-def.frontWeightFraction));const spin=new TransformNode('wheel-spin',scene);spin.parent=steer;
  add(surfaceMesh(scene,'rounded-performance-tyre',tyreSurface(def.wheelRadiusM,.31,detailed?56:28)),rubber,spin);
  add(surfaceMesh(scene,'wheel-barrel',annulusSurface(def.wheelRadiusM*.714,def.wheelRadiusM*.79,.27,detailed?48:24)),alloy,spin);
  const lip=add(surfaceMesh(scene,'polished-wheel-lip',annulusSurface(def.wheelRadiusM*.75,def.wheelRadiusM*.805,.018,detailed?48:24)),alloy,spin);lip.position.x=side*.154;
  const spokes=detailed?design.spokes:Math.min(7,design.spokes);for(let i=0;i<spokes;i++)add(surfaceMesh(scene,'swept-wheel-spoke',spokeSurface(def.wheelRadiusM,i/spokes*Math.PI*2,design.spokeSweep,side)),alloy,spin);
  const hub=add(MeshBuilder.CreateCylinder('wheel-centre',{diameter:def.wheelRadiusM*.36,height:.055,tessellation:detailed?24:12},scene),alloy,spin);hub.rotation.z=Math.PI/2;hub.position.x=side*.156;
  const rotor=add(surfaceMesh(scene,'ventilated-brake-rotor',annulusSurface(def.wheelRadiusM*.22,def.wheelRadiusM*.65,.022,detailed?48:24)),steel,spin);rotor.position.x=side*.108;
  const brake=oval('fixed-brake-caliper',.075,.21,.105,side*.118,.035,-def.wheelRadiusM*.54,caliper,steer,true);brake.rotation.x=-.12;
  if(detailed)for(let lug=0;lug<5;lug++){const a=lug/5*Math.PI*2,nut=add(MeshBuilder.CreateCylinder('lug-fastener',{diameter:.018,height:.018,tessellation:6},scene),steel,spin);nut.rotation.z=Math.PI/2;nut.position.set(side*.19,Math.cos(a)*.043,Math.sin(a)*.043);}
  wheels.push({steer,spin,front});
 }
 let steeringWheel:TransformNode|undefined,screen:DynamicTexture|undefined,lastScreenKey='',lastScreenS=-Infinity;const wipers:TransformNode[]=[];
 if(detailed){
  box('cockpit-tub',cabinHalf*1.65,.055,l*.39,0,.30,0,carbon);box('front-bulkhead',cabinHalf*1.72,h*.39,.045,0,h*.46,cabFront-.055,carbon);for(const side of [-1,1])box('footwell-side-wall',.025,h*.37,l*.23,side*cabinHalf*.85,h*.455,l*.08,interior);const driverX=design.driverX,seatXs=driverX===0?[0,-.43,.43]:[-.34,.34];
  for(const x of seatXs){const rear=driverX===0&&x!==0?-.30:0;oval('sculpted-seat-cushion',.40,.13,.49,x,.43,-.12+rear,interior);const back=oval('sculpted-seat-back',.41,.57,.115,x,.74,-.34+rear,interior);back.rotation.x=-.13;oval('seat-headrest',.24,.18,.105,x,.98,-.39+rear,interior);for(const side of [-1,1]){const bolster=oval('seat-bolster',.075,.47,.17,x+side*.175,.69,-.30+rear,carbon);bolster.rotation.z=side*.07;}tube('seat-piping',curve(t=>local(x-.17+.34*t,.48-.025*Math.sin(t*Math.PI),.035+rear),12),.004,trim);}
  add(surfaceMesh(scene,'contoured-dashboard',gridSurface(8,20,(u,v)=>{const x=(u*2-1)*cabinHalf*.92;return local(x,h*(.65+.065*Math.sin(v*Math.PI))-.018*(x/cabinHalf)**2,l*(.115+.075*v));},()=>new Vector3(0,1,-.2))),interior);box('center-console',.18,.14,.69,driverX===0?.27:0,.56,.04,carbon);
  const column=new TransformNode('steering-column',scene);column.parent=root;column.position.set(driverX,h*.65-cog,l*.095);column.rotation.x=.20;steeringWheel=new TransformNode('steering-wheel-input',scene);steeringWheel.parent=column;
  const wheel=add(MeshBuilder.CreateTorus('leather-steering-rim',{diameter:.315,thickness:.026,tessellation:40},scene),interior,steeringWheel);wheel.rotation.x=Math.PI/2;oval('steering-hub',.135,.082,.043,0,0,0,carbon,steeringWheel,true);
  for(const side of [-1,1]){const spoke=box('steering-spoke',.095,.035,.023,side*.09,0,0,trim,steeringWheel,true);spoke.rotation.z=side*.12;}box('lower-steering-spoke',.028,.095,.023,0,-.075,0,trim,steeringWheel,true);for(const side of [-1,1])box('shift-paddle',.035,.09,.014,side*.13,.025,.035,steel,column,true);
  const displayWidth=driverX===0?.36:.39,cluster=box('instrument-binnacle',displayWidth+.035,.155,.07,driverX,h*.765,l*.155,carbon);cluster.rotation.x=-.08;
  screen=new DynamicTexture('live-instruments',{width:512,height:256},scene,false);textures.push(screen);const screenMat=mat('cluster-emission','#111c21',0,.8);screenMat.emissiveTexture=screen;screenMat.emissiveColor=Color3.White();screenMat.albedoColor=Color3.Black();screenMat.unlit=true;const panel=add(MeshBuilder.CreatePlane('live-display',{width:displayWidth,height:.136},scene),screenMat);panel.position.set(driverX,h*.765-cog,l*.155-.038);panel.rotation.x=-.08;protectedMeshes.add(panel);
  for(const side of [-1,1]){box('dashboard-vent',.12,.035,.018,side*cabinHalf*.69,h*.71,l*.168,carbon);for(let i=-2;i<=2;i++)box('vent-vane',.105,.003,.006,side*cabinHalf*.69,h*.71+i*.005,l*.168-.011,trim);}
  if(!design.openRoof){const mirror=add(MeshBuilder.CreatePlane('rear-view-mirror',{width:.21,height:.065},scene),mat('interior-mirror','#e6ebec',1,.02));aimMirror(mirror,new Vector3(0,h*.91-cog,l*.11),new Vector3(0,-.012,-1));
   // Its frame, just behind the glass, and the stalk up to the roof.
   const frame=add(MeshBuilder.CreateBox('rear-view-mirror-frame',{width:.226,height:.079,depth:.016},scene),carbon);frame.position.copyFrom(mirror.position).addInPlace(mirrorSurfaces.at(-1)!.normal.scale(-.0095));frame.rotation.copyFrom(mirror.rotation);
   tube('rear-view-mirror-stalk',[local(0,h*.91+.02,l*.11+.02),local(0,h*.985,l*.11+.05)],.007,carbon);}
  for(const side of [-1,1]){const pivot=new TransformNode('wiper-sweep',scene);pivot.parent=root;pivot.position.copyFrom(windshield(.5+side*.18,.055).add(new Vector3(0,.012,.012)));pivot.rotation.x=Math.atan2(roofFront-cabFront,h*.36);const arm=new TransformNode('wiper-arm-angle',scene);arm.parent=pivot;arm.rotation.z=-.55;tube('windshield-wiper-arm',[new Vector3(0,0,0),new Vector3(0,.30,0)],.005,carbon,arm);box('windshield-wiper-blade',.012,.33,.012,0,.35,0,carbon,arm,true);wipers.push(arm);}
 }
 const cockpitEye=eye;let previousPaint='',previousWheel='',previousMetal=-1,previousStripe=false,wetness=0;
 const updateScreen=(state:VehicleState)=>{if(!screen)return;const speed=Math.round(Math.abs(state.speedMps)*3.6),rpm=Math.round(state.engineRpm/25)*25,energy=def.propulsion==='electric'?Math.round(state.batteryKwh/def.batteryCapacityKwh*100):Math.round(state.fuelL/def.fuelCapacityL*100),nitro=Math.round(state.nitro),key=[speed,rpm,state.gear,energy,nitro,state.limiterEnabled,state.cruiseActive].join(':');if(key===lastScreenKey)return;if(state.elapsedS>lastScreenS&&state.elapsedS-lastScreenS<1/15)return;lastScreenKey=key;lastScreenS=state.elapsedS;
  const ctx=screen.getContext();ctx.fillStyle='#081216';ctx.fillRect(0,0,512,256);ctx.fillStyle='#e4f2ef';ctx.font='bold 104px sans-serif';ctx.fillText(String(speed).padStart(3,'0'),20,137);ctx.font='24px sans-serif';ctx.fillStyle='#9aaeb4';ctx.fillText('km/h',215,137);ctx.fillStyle=design.accent;ctx.font='bold 68px sans-serif';ctx.fillText(state.gear===0?'N':String(state.gear),405,112);ctx.font='19px sans-serif';ctx.fillText((def.propulsion==='electric'?'MOTOR':'RPM')+' '+Math.round(rpm),24,179);ctx.fillStyle='#25383e';ctx.fillRect(24,193,462,12);ctx.fillStyle=rpm/def.redlineRpm>.88?'#ed8d60':design.accent;ctx.fillRect(24,193,clamp(rpm/def.redlineRpm,0,1)*462,12);ctx.font='18px sans-serif';ctx.fillStyle='#bdcdcf';ctx.fillText((def.propulsion==='electric'?'CHARGE':'FUEL')+' '+energy+'%',24,236);ctx.fillText('N2O '+nitro+'%',208,236);ctx.fillText(state.cruiseActive?'CRUISE':state.limiterEnabled?'LIMIT':'',381,236);screen.update();};
 // Damage shape (damage-shape.ts): directional crumple, side dents, torn bumpers, bent wheels.
 const frame:BodyFrame=(()=>{let minY=Infinity,maxY=-Infinity,minZ=Infinity,maxZ=-Infinity;const p=bodyData.positions;for(let i=0;i<p.length;i+=3){minY=Math.min(minY,p[i+1]!);maxY=Math.max(maxY,p[i+1]!);minZ=Math.min(minZ,p[i+2]!);maxZ=Math.max(maxZ,p[i+2]!);}return{lengthM:l,widthM:w,minY,maxY,minZ,maxZ};})();
 const bumpers=([1,-1] as const).map(sign=>{const pivot=new TransformNode(sign>0?'torn-front-bumper-hinge':'torn-rear-bumper-hinge',scene);pivot.parent=root;const piece=box(sign>0?'torn-front-bumper':'torn-rear-bumper',w*.62,.075,.06,-w*.31,0,0,paint,pivot,true);protectedMeshes.add(piece);pivot.setEnabled(false);return{sign,pivot};});
 let previousShape='';const deformed:number[]=[];
 // Every other static body part (grille, lamps, arches, trim) follows the same crumple so nothing floats off a crushed nose.
 const deformables:Array<{mesh:Mesh;base:Float32Array|number[]|null;origin:Vector3;out:number[];updatable:boolean}>=[];
 let bend:((zones:DamageZones)=>void)|null=null;
 const updateDamage=(damage:VehicleState['damage'])=>{const zones=damageZones(damage),key=[zones.body,zones.front,zones.rear,zones.left,zones.right].map(v=>Math.round(v*400)).join(':');if(key===previousShape)return;previousShape=key;if(bend)bend(zones);else{deformBody(bodyData.positions,deformed,frame,zones);const normals:number[]=[];VertexData.ComputeNormals(deformed,bodyData.indices,normals);body.updateVerticesData(VertexBuffer.PositionKind,deformed,true);body.updateVerticesData(VertexBuffer.NormalKind,normals);
  for(const part of deformables){if(part.base){deformBody(part.base,part.out,frame,zones);if(part.updatable)part.mesh.updateVerticesData(VertexBuffer.PositionKind,part.out,false);else{part.mesh.setVerticesData(VertexBuffer.PositionKind,part.out,true);part.updatable=true;}}else{const p=deformBody([part.origin.x,part.origin.y,part.origin.z],part.out,frame,zones);part.mesh.position.set(p[0]!,p[1]!,p[2]!);}}}
  for(const {side,seam,open} of fillers){const at=carFiller(def,side,damage).position;seam.position.copyFrom(at);open.position.copyFrom(at);}
  for(const {sign,pivot} of bumpers){looseBumperPose(pivot,sign,sign>0?zones.front:zones.rear,frame);}};
 const update=(state:VehicleState,brake=false)=>{if(state.cosmetics.paint!==previousPaint){previousPaint=state.cosmetics.paint;paint.albedoColor.copyFrom(Color3.FromHexString(previousPaint));}if(state.cosmetics.wheelColor!==previousWheel){previousWheel=state.cosmetics.wheelColor;alloy.albedoColor.copyFrom(Color3.FromHexString(previousWheel));}if(state.cosmetics.metallic!==previousMetal){previousMetal=state.cosmetics.metallic;paint.metallic=previousMetal;paint.roughness=paintRoughness(previousMetal,wetness);}if(state.cosmetics.stripe!==previousStripe){previousStripe=state.cosmetics.stripe;for(const stripe of stripes)stripe.setEnabled(previousStripe);}
  poseWheels(def,wheels,state);if(steeringWheel)steeringWheel.rotation.z=-state.steeringAngleRad*10.5;{const [r,g,b]=brake?BRAKE_GLOW:RUNNING_GLOW;lamps.emissiveColor.set(r,g,b);}updateDamage(state.damage);updateScreen(state);};
 const setWeather=(weather:CarWeather)=>{wetness=clamp(weather.wetness,0,1);setRoughness(paint,paintRoughness(previousMetal,wetness));paint.clearCoat.roughness=paintCoatRoughness(wetness);const angle=weather.wiperActive?-.55+(Math.sin(weather.timeS*Math.PI*2*.68-Math.PI/2)+1)*.6:-.55;for(const arm of wipers)arm.rotation.z=angle;};
 batchRigMeshes(meshes,protectedMeshes);
 for(const mesh of meshes){if(mesh===body||mesh.parent!==root||protectedMeshes.has(mesh))continue;const plain=mesh.position.lengthSquared()===0&&!mesh.rotationQuaternion&&mesh.rotation.lengthSquared()===0&&mesh.scaling.equalsToFloats(1,1,1),positions=plain?mesh.getVerticesData(VertexBuffer.PositionKind):null;deformables.push({mesh,base:positions?Array.from(positions):null,origin:mesh.position.clone(),out:[],updatable:false});}
 if(screen)updateScreen({speedMps:0,engineRpm:def.idleRpm,batteryKwh:def.batteryCapacityKwh,fuelL:def.fuelCapacityL,nitro:100,gear:1,elapsedS:0,limiterEnabled:false,cruiseActive:false} as VehicleState);
 let disposed=false;return{root,wheels,paint,lamps,cockpitEye,meshes,steeringWheel,mirrorSurfaces,update,setWeather,setFiller,handOverBody:take=>{bend=take;},dispose:()=>{if(disposed)return;disposed=true;for(const texture of textures)texture.dispose();root.dispose(false);for(const m of materials)m.dispose();}};
}

