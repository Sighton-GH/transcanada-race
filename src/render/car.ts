import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {DynamicTexture} from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type {Scene} from '@babylonjs/core/scene';
import {batchRigMeshes,visualIndices} from './mesh-geometry';
import {WHEEL_IDS,type VehicleDefinition,type VehicleState} from '../vehicles/types';
export interface CarVisual {root:TransformNode;wheels:{steer:TransformNode;spin:TransformNode;front:boolean}[];paint:PBRMaterial;lamps:PBRMaterial;cockpitEye:Vector3;meshes:Mesh[];update:(state:VehicleState,brake?:boolean)=>void;setEmergency?:(active:boolean,timeS:number,reducedMotion:boolean)=>void;dispose:()=>void;}
function material(scene:Scene,name:string,color:string,metallic=0,roughness=0.5){const m=new PBRMaterial(name,scene);m.albedoColor=Color3.FromHexString(color);m.metallic=metallic;m.roughness=roughness;return m;}
/** Original parameterized body panels, not replicas of the cited performance-reference cars. */
export function createCarVisual(scene:Scene,def:VehicleDefinition,detailed=true):CarVisual {
  const root=new TransformNode(def.id+'-rig',scene),meshes:Mesh[]=[],materials:PBRMaterial[]=[];
  const paint=material(scene,'paint-'+root.uniqueId,def.baseColor,0.72,0.21);paint.clearCoat.isEnabled=true;paint.clearCoat.intensity=0.9;paint.clearCoat.roughness=0.12;
  const carbon=material(scene,'carbon-'+root.uniqueId,'#141b20',0.35,0.4),rubber=material(scene,'rubber-'+root.uniqueId,'#16191b',0,0.8),alloy=material(scene,'alloy-'+root.uniqueId,'#9aabad',0.95,0.22),glass=material(scene,'glass-'+root.uniqueId,'#344c58',0.65,0.13),interior=material(scene,'interior-'+root.uniqueId,'#202329',0.1,0.8),red=material(scene,'caliper-'+root.uniqueId,'#d34f2d',0.5,0.35),lamps=material(scene,'brake-light-'+root.uniqueId,'#b01b13',0.1,0.25),white=material(scene,'led-'+root.uniqueId,'#dbf9ff',0.1,0.2);
  lamps.emissiveColor=new Color3(0.7,0.035,0.012);white.emissiveColor=new Color3(1.2,1.5,1.6);
  materials.push(paint,carbon,rubber,alloy,glass,interior,red,lamps,white);
  const add=(m:Mesh,mat:PBRMaterial,parent:TransformNode=root)=>{m.material=mat;m.parent=parent;m.receiveShadows=true;meshes.push(m);return m;};
  const box=(name:string,w:number,h:number,d:number,x:number,y:number,z:number,mat:PBRMaterial,parent=root)=>{const m=add(MeshBuilder.CreateBox(name,{width:w,height:h,depth:d},scene),mat,parent);m.position.set(x,y-def.cogHeightM,z);return m;};
  const ellipsoid=(name:string,w:number,h:number,d:number,x:number,y:number,z:number,mat:PBRMaterial)=>{const m=add(MeshBuilder.CreateSphere(name,{diameter:1,segments:16},scene),mat);m.scaling.set(w,h,d);m.position.set(x,y-def.cogHeightM,z);return m;};
  const l=def.lengthM,w=def.widthM,h=def.heightM;
  const shapes={longtail:[0.83,0.98,1,0.95,0.69],wedge:[0.88,1,1,0.96,0.76],sculpted:[0.87,1,0.93,1,0.79],canopy:[0.79,1,0.95,0.92,0.65],tourer:[0.9,1,0.98,0.95,0.81],spider:[0.84,1,0.91,0.97,0.73]};
  const widths=shapes[def.silhouette],controls=[-0.5,-0.31,0,0.31,0.5];
  const axleZ=[def.wheelbaseM*(1-def.frontWeightFraction),-def.wheelbaseM*def.frontWeightFraction],archRadius=def.wheelRadiusM*1.13;
  const zs=[...new Set([...controls.map(z=>z*l),...axleZ.flatMap(axle=>Array.from({length:13},(_,i)=>axle+Math.cos(i/12*Math.PI)*archRadius))])].filter(z=>Math.abs(z)<=l/2).sort((a,b)=>a-b);
  const verts:number[]=[],uvs:number[]=[],indices:number[]=[];
  for(const z of zs){let k=0;while(k<3&&z/l>controls[k+1]!)k++;const t=(z/l-controls[k]!)/(controls[k+1]!-controls[k]!);
    const width=w*(widths[k]!+(widths[k+1]!-widths[k]!)*t)/2,heights=[.65,.75,.75,.64,.4],top=h*(heights[k]!+(heights[k+1]!-heights[k]!)*t);
    const opening=Math.max(.27,...axleZ.map(axle=>Math.abs(z-axle)<archRadius?def.wheelRadiusM+Math.sqrt(Math.max(0,archRadius**2-(z-axle)**2)):.27));
    const shoulder=Math.max(top*.86,opening+.035);
    const ring=[[-width*0.72,top],[-width,shoulder],[-width,opening],[-width*0.72,.17],[width*0.72,.17],[width,opening],[width,shoulder],[width*0.72,top]];
    for(let j=0;j<ring.length;j++){verts.push(ring[j]![0]!,ring[j]![1]!-def.cogHeightM,z);uvs.push(j/7,(z/l+.5));}
  }
  for(let k=0;k<zs.length-1;k++)for(let j=0;j<8;j++){const a=k*8+j,b=k*8+(j+1)%8,c=a+8,d=b+8;indices.push(a,b,c,b,d,c);}
  const end=(zs.length-1)*8;for(let j=1;j<7;j++)indices.push(0,j+1,j,end,end+j,end+j+1);
  const body=new Mesh('sculpted-body',scene),data=new VertexData();data.positions=verts;data.indices=visualIndices(indices);data.uvs=uvs;const normals:number[]=[];VertexData.ComputeNormals(verts,data.indices,normals);data.normals=normals;data.applyToMesh(body);add(body,paint);
  // Swept cabin with thin metal roof, glazing and four structural pillars.
  const cabinW=w*0.62,back=-l*0.2,front=l*0.21,roofBack=-l*0.105,roofFront=l*0.065;
  const cabin=new Mesh('swept-glazing',scene),cd=new VertexData();
  cd.positions=[-cabinW/2,0.69*h-def.cogHeightM,back,cabinW/2,0.69*h-def.cogHeightM,back,-cabinW*0.4,h-def.cogHeightM,roofBack,cabinW*0.4,h-def.cogHeightM,roofBack,-cabinW*0.4,h-def.cogHeightM,roofFront,cabinW*0.4,h-def.cogHeightM,roofFront,-cabinW/2,0.62*h-def.cogHeightM,front,cabinW/2,0.62*h-def.cogHeightM,front];
  cd.indices=[0,1,2,1,3,2,2,3,4,3,5,4,4,5,6,5,7,6,0,2,6,2,4,6,1,7,3,3,7,5];const cn:number[]=[];VertexData.ComputeNormals(cd.positions,cd.indices,cn);cd.normals=cn;cd.applyToMesh(cabin);add(cabin,glass);glass.backFaceCulling=true;
  box('roof-panel',cabinW*0.8,0.036,roofFront-roofBack,0,h+0.005,(roofFront+roofBack)/2,paint);
  box('front-splitter',w*0.93,0.045,l*0.16,0,0.19,l*0.43,carbon);
  box('rear-diffuser',w*0.83,0.07,l*0.2,0,0.19,-l*0.41,carbon);
  box('front-intake',w*0.6,0.14,0.035,0,0.35,l*0.5+0.005,carbon);
  box('rear-grille',w*0.75,0.13,0.035,0,0.48,-l*0.5-0.005,carbon);
  for(const side of [-1,1]){
    const head=box('headlamp',w*0.23,0.035,0.045,side*w*0.305,0.48,l*0.46,white);head.rotation.y=side*-0.15;
    box('rear-light',w*0.35,0.032,0.028,side*w*0.21,0.64,-l*0.5-0.021,lamps);
    box('side-sill',0.075,0.075,l*0.52,side*w*0.497,0.23,0,carbon);
    box('side-inlet',0.026,0.19,0.55,side*w*0.472,0.49,-l*0.11,carbon);
    const mirror=ellipsoid('mirror',0.24,0.115,0.19,side*w*0.55,0.83,l*0.12,carbon);mirror.rotation.z=side*-0.08;
    box('door-seam',0.009,0.32,0.012,side*w*0.48,0.48,l*0.18,carbon);
  }
  if(def.silhouette==='wedge'||def.silhouette==='sculpted'){
    for(const side of [-1,1])box('wing-stanchion',0.05,0.22,0.12,side*w*0.26,0.87,-l*0.38,carbon);
    box('rear-wing',w*0.92,0.045,0.32,0,1.0,-l*0.39,carbon);
  }
  const wheels:CarVisual['wheels']=[];
  for(const frontWheel of [true,false])for(const side of [-1,1]){
    const steer=new TransformNode('wheel-steering',scene);steer.parent=root;steer.position.set(side*def.trackM/2,def.wheelRadiusM-def.cogHeightM,def.wheelbaseM*(frontWheel?1-def.frontWeightFraction:-def.frontWeightFraction));
    const spin=new TransformNode('wheel-spin',scene);spin.parent=steer;
    const tyre=add(MeshBuilder.CreateCylinder('tyre',{diameter:def.wheelRadiusM*2,height:0.31,tessellation:detailed?36:16},scene),rubber,spin);tyre.rotation.z=Math.PI/2;
    const hub=add(MeshBuilder.CreateCylinder('wheel-hub',{diameter:def.wheelRadiusM*1.5,height:0.322,tessellation:detailed?32:12},scene),carbon,spin);hub.rotation.z=Math.PI/2;
    const rim=add(MeshBuilder.CreateTorus('machined-rim',{diameter:def.wheelRadiusM*1.58,thickness:0.025,tessellation:detailed?32:16},scene),alloy,spin);rim.rotation.z=Math.PI/2;rim.position.x=side*0.165;
    if(detailed){
      const disc=add(MeshBuilder.CreateCylinder('brake-rotor',{diameter:def.wheelRadiusM*1.26,height:0.018,tessellation:32},scene),alloy,steer);disc.rotation.z=Math.PI/2;disc.position.x=side*0.145;
      const caliper=add(MeshBuilder.CreateBox('brake-caliper',{width:0.05,height:0.20,depth:0.08},scene),red,steer);caliper.position.set(side*0.15,0,-0.19);
      for(let k=0;k<10;k++){const a=k/10*Math.PI*2;const spoke=add(MeshBuilder.CreateBox('alloy-spoke',{width:0.028,height:0.035,depth:def.wheelRadiusM*0.72},scene),alloy,spin);spoke.position.set(side*0.176,Math.sin(a)*def.wheelRadiusM*0.4,Math.cos(a)*def.wheelRadiusM*0.4);spoke.rotation.x=-a;}
    }
    wheels.push({steer,spin,front:frontWheel});
  }
  if(detailed){
    box('cockpit-floor',w*0.6,0.06,l*0.4,0,0.31,0,interior);
    for(const x of [-0.36,0.36]){box('seat-cushion',0.43,0.12,0.5,x,0.47,-0.1,interior);const seat=box('seat-back',0.43,0.57,0.12,x,0.77,-0.34,interior);seat.rotation.x=-0.14;}
    box('dashboard',w*0.61,0.18,0.31,0,0.82,l*0.15,interior);
    box('center-console',0.2,0.2,0.65,0,0.58,0,carbon);
    const steering=add(MeshBuilder.CreateTorus('steering-wheel',{diameter:0.32,thickness:0.033,tessellation:28},scene),carbon);steering.rotation.x=Math.PI/2+0.25;steering.position.set(-0.34,0.84-def.cogHeightM,l*0.12);
    box('steering-hub',0.15,0.055,0.04,-0.34,0.84,l*0.12,carbon);
    const cluster=box('instrument-display',0.36,0.13,0.015,-0.34,0.91,l*0.18-0.16,carbon);cluster.rotation.x=0.15;
    const screen=new DynamicTexture('live-instruments',{width:512,height:256},scene,false);const screenMat=material(scene,'cluster-emission','#ffffff',0,0.7);screenMat.emissiveTexture=screen;screenMat.albedoColor=Color3.Black();materials.push(screenMat);
    const panel=add(MeshBuilder.CreatePlane('live-display',{width:0.35,height:0.125},scene),screenMat);panel.position.copyFrom(cluster.position);panel.position.z-=0.014;panel.rotation.y=Math.PI;
    let lastSpeed=-1;
    const updateScreen=(speed:number,rpm:number)=>{if(speed===lastSpeed)return;lastSpeed=speed;const ctx=screen.getContext();ctx.fillStyle='#07171c';ctx.fillRect(0,0,512,256);ctx.fillStyle='#a7e6e4';ctx.font='bold 110px sans-serif';ctx.fillText(String(speed),26,152);ctx.font='28px sans-serif';ctx.fillText('km/h',300,150);ctx.fillStyle='#f4a273';ctx.fillRect(26,205,Math.min(460,rpm/def.redlineRpm*460),14);screen.update();};
    const visual:CarVisual={root,wheels,paint,lamps,cockpitEye:new Vector3(-0.34,0.99-def.cogHeightM,0.05),meshes,update:(state,brake=false)=>{updateRig(state,brake);updateScreen(Math.round(Math.abs(state.speedMps)*3.6),state.engineRpm);},dispose:()=>{screen.dispose();root.dispose(false);materials.forEach(m=>m.dispose());}};
    function updateRig(state:VehicleState,brake:boolean){paint.albedoColor=Color3.FromHexString(state.cosmetics.paint);for(let i=0;i<wheels.length;i++){const wheel=wheels[i]!,ws=state.wheels[WHEEL_IDS[i]!];const staticCompression=def.massKg*9.80665*(wheel.front?def.frontWeightFraction:1-def.frontWeightFraction)/(2*def.springRateNPerM);wheel.steer.position.y=def.wheelRadiusM-def.cogHeightM+(ws?.compressionM??staticCompression)-staticCompression;wheel.steer.rotation.y=wheel.front?state.steeringAngleRad:0;wheel.spin.rotation.x=ws?.angleRad??0;}lamps.emissiveColor=new Color3(brake?2:0.7,0.035,0.012);body.scaling.y=1-state.damage.body*0.07;}
    batchRigMeshes(meshes,new Set([body,panel]));updateScreen(0,def.idleRpm);return visual;
  }
  batchRigMeshes(meshes,new Set([body]));
  return {root,wheels,paint,lamps,cockpitEye:new Vector3(0,0.6,0.1),meshes,update:(state,brake=false)=>{paint.albedoColor=Color3.FromHexString(state.cosmetics.paint);lamps.emissiveColor.set(brake?2:.7,.035,.012);body.scaling.y=1-state.damage.body*.07;for(let i=0;i<wheels.length;i++){const wheel=wheels[i]!,ws=state.wheels[WHEEL_IDS[i]!];const staticCompression=def.massKg*9.80665*(wheel.front?def.frontWeightFraction:1-def.frontWeightFraction)/(2*def.springRateNPerM);wheel.steer.position.y=def.wheelRadiusM-def.cogHeightM+ws.compressionM-staticCompression;wheel.steer.rotation.y=wheel.front?state.steeringAngleRad:0;wheel.spin.rotation.x=ws.angleRad;}},dispose:()=>{root.dispose(false);materials.forEach(m=>m.dispose());}};
}
