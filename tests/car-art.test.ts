import {afterEach,describe,expect,it} from 'vitest';
import {mkdirSync,writeFileSync} from 'node:fs';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {Ray} from '@babylonjs/core/Culling/ray';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {createCarVisual} from '../src/render/car';
import {VEHICLES,createVehicleState} from '../src/vehicles';
import {fightingFaces,type Face} from './support/fighting-faces';
import {carDesign} from '../src/render/car-design';
import {tyreSurface,triangulateContour} from '../src/render/car-surfaces';
const fixtures:Array<{scene:Scene;engine:NullEngine}>=[];
function fixture(){const engine=new NullEngine(),draws:Array<{text:string;x:number;y:number}>=[],context={fillStyle:'',font:'',fillRect(){},fillText(text:string,x:number,y:number){draws.push({text,x,y});},clearRect(){}};engine.createCanvas=(width,height)=>({width,height,getContext:()=>context,remove(){}}) as unknown as ReturnType<NullEngine['createCanvas']>;const scene=new Scene(engine);fixtures.push({scene,engine});return{scene,engine,draws};}
afterEach(()=>{for(const{scene,engine}of fixtures.splice(0)){scene.dispose();engine.dispose();}});
function world(node:TransformNode){if(node.parent)world(node.parent as TransformNode);return node.computeWorldMatrix(true);}
function exportMesh(scene:Scene,id:string,cog:number,eye:Vector3){if(process.env.TCR_EXPORT_CAR_ART!=='1')return;const meshes=scene.meshes.filter(mesh=>mesh.isEnabled()).map(item=>{const mesh=item as Mesh,positions=mesh.getVerticesData(VertexBuffer.PositionKind)!;if(!positions)return null;const matrix=world(mesh),normalMatrix=matrix.clone().invert().transpose(),vertices:number[]=[],exportNormals:number[]=[],normals=mesh.getVerticesData(VertexBuffer.NormalKind)!;for(let i=0;i<positions.length;i+=3){const point=Vector3.TransformCoordinates(Vector3.FromArray(positions,i),matrix);vertices.push(point.x,point.y+cog,point.z);const normal=Vector3.TransformNormal(Vector3.FromArray(normals,i),normalMatrix).normalize();exportNormals.push(normal.x,normal.y,normal.z);}const m=mesh.material as PBRMaterial;return{name:mesh.name,positions:vertices,normals:exportNormals,indices:[...mesh.getIndices()!],material:{name:m.name,color:m.albedoColor.asArray(),metallic:m.metallic,roughness:m.roughness,alpha:m.alpha,emission:m.emissiveColor.asArray(),emissiveTextureOmitted:Boolean(m.emissiveTexture),clearcoat:m.clearCoat.isEnabled?m.clearCoat.intensity:0}};}).filter(Boolean);mkdirSync('/tmp/tcr-car-art',{recursive:true});writeFileSync('/tmp/tcr-car-art/'+id+'.json',JSON.stringify({note:'Exact authored Babylon mesh data. Neutral offline asset inspection, not browser gameplay.',id,cockpitEye:[eye.x,eye.y+cog,eye.z],meshes}));}
describe('the surfaces of a car',()=>{
 for(const def of VEHICLES)it(`never lie on each other: ${def.id}`,()=>{
  const {scene}=fixture(),visual=createCarVisual(scene,def,true),faces:Face[]=[];
  for(const mesh of visual.meshes){if(!mesh.isEnabled())continue;const matrix=world(mesh),at=mesh.getVerticesData(VertexBuffer.PositionKind)!,order=mesh.getIndices()!,material=mesh.material!;
   for(let i=0;i<order.length;i+=3)faces.push({corners:[0,1,2].map(k=>{const v=Vector3.TransformCoordinates(Vector3.FromArray(at,order[i+k]!*3),matrix);return [v.x,v.y,v.z] as const;}),look:material.name,name:mesh.name,bothSides:!material.backFaceCulling});}
  expect(fightingFaces(faces,{nearM:.0007,leastM2:1e-4,cellM:.2})).toEqual([]);visual.dispose();
 });
});
describe('original vehicle art geometry and working presentation',()=>{
 for(const def of VEHICLES)it(def.id+' retains smooth tyres, real arch openings and cockpit sightline',()=>{
  const {scene}=fixture(),visual=createCarVisual(scene,def,true),state=createVehicleState(def);visual.update(state);const body=visual.meshes.find(mesh=>mesh.name==='sculpted-body')!;world(body);exportMesh(scene,def.id,def.cogHeightM,visual.cockpitEye);
  expect(visual.paint.clearCoat.isEnabled).toBe(true);expect(visual.meshes.find(mesh=>mesh.name==='swept-glazing')!.material!.alpha).toBeLessThan(.5);expect(visual.meshes.length).toBeLessThan(65);expect(visual.meshes.reduce((sum,mesh)=>sum+mesh.getTotalIndices()/3,0)).toBeLessThan(65_000);
  let collisions=0,worst=0;const contacts:unknown[]=[];
  // The drawn tyres themselves: the edges of the tread and of its rounded shoulders, on both sides, as wide as each really is.
  const tyreEdges=visual.wheels.map(wheel=>{const tyre=visual.meshes.find(mesh=>mesh.parent===wheel.spin&&mesh.material!.name.startsWith('rubber'))!,p=tyre.getVerticesData(VertexBuffer.PositionKind)!,edges:[number,number][]=[];
   for(const share of [.995,.95])for(const side of [-1,1]){let x=0,radius=0;for(let i=0;i<p.length;i+=3){const r=Math.hypot(p[i+1]!,p[i+2]!);if(r>=def.wheelRadiusM*share&&(radius===0||p[i]!*side>x*side)){x=p[i]!;radius=r;}}edges.push([x,radius]);}
   expect(edges[1]![0]-edges[0]![0]).toBeGreaterThan(.15);return edges;});
  for(const steer of [-def.maxSteerRad,0,def.maxSteerRad])for(const compression of [0,def.suspensionTravelM]){
   state.steeringAngleRad=steer;for(const wheel of Object.values(state.wheels))wheel.compressionM=compression;visual.update(state);
   for(const[index,wheel]of visual.wheels.entries()){const matrix=world(wheel.steer),origin=Vector3.TransformCoordinates(Vector3.Zero(),matrix);for(let step=0;step<24;step++)for(const [x,radius] of tyreEdges[index]!){const angle=step/24*Math.PI*2,end=Vector3.TransformCoordinates(new Vector3(x,Math.cos(angle)*radius,Math.sin(angle)*radius),matrix),delta=end.subtract(origin),ray=new Ray(origin,delta.normalizeToNew(),delta.length()-.006),hit=ray.intersectsMesh(body,false);if(hit.hit&&hit.distance<ray.length){collisions++;worst=Math.max(worst,ray.length-hit.distance);if(contacts.length<5)contacts.push({wheel:index,steer,compression,angle,distance:hit.distance,point:hit.pickedPoint});}}}
  }
  expect(collisions,`${worst.toFixed(3)} `+JSON.stringify(contacts)).toBe(0);visual.setInside!(true);expect(new Ray(visual.cockpitEye,new Vector3(0,0,1),def.lengthM*1.1).intersectsMesh(body,false).hit,'Solid body blocks driver forward view').toBe(false);
  const opaqueForward=scene.pickWithRay(new Ray(visual.cockpitEye,new Vector3(0,0,1),def.lengthM),mesh=>mesh.isEnabled()&&(mesh.material?.alpha??1)===1);expect(opaqueForward?.hit,(opaqueForward?.pickedMesh?.name??'')+' Opaque cockpit detail blocks the forward eye line').toBe(false);
  const wheelCenter=Vector3.TransformCoordinates(Vector3.Zero(),world(visual.wheels[0]!.steer)),towardWheel=wheelCenter.subtract(visual.cockpitEye),footwell=scene.pickWithRay(new Ray(visual.cockpitEye,towardWheel.normalizeToNew(),towardWheel.length()),mesh=>(mesh.material?.alpha??1)===1);expect(footwell?.hit,'Footwell has an open view into the wheel cavity').toBe(true);expect(footwell?.pickedMesh?.material?.name).not.toMatch(/rubber/);expect(footwell!.distance).toBeLessThan(towardWheel.length()-.20);
  visual.dispose();expect(scene.meshes).toHaveLength(0);expect(scene.materials.filter(material=>material.name!=='default material')).toHaveLength(0);
 });
 it('uses consistent outward tread faces and concave-cap triangulation',()=>{
  const tyre=tyreSurface(.35,.31,32);let outer=0;
  for(let i=0;i<tyre.indices.length;i+=3){const a=Vector3.FromArray(tyre.positions,tyre.indices[i]!*3),b=Vector3.FromArray(tyre.positions,tyre.indices[i+1]!*3),c=Vector3.FromArray(tyre.positions,tyre.indices[i+2]!*3),mid=a.add(b).add(c).scale(1/3),normal=Vector3.Cross(c.subtract(a),b.subtract(a));if(Math.hypot(mid.y,mid.z)>.346){expect(normal.y*mid.y+normal.z*mid.z).toBeGreaterThan(0);outer++;}}
  expect(outer).toBeGreaterThan(10);const polygon=[[0,0],[3,0],[3,3],[2,3],[2,1],[1,1],[1,3],[0,3]],indices=triangulateContour(polygon);expect(indices).toHaveLength((polygon.length-2)*3);let area=0;for(let i=0;i<indices.length;i+=3){const[a,b,c]=indices.slice(i,i+3).map(index=>polygon[index]!);const cross=(b![0]!-a![0]!)*(c![1]!-a![1]!)-(b![1]!-a![1]!)*(c![0]!-a![0]!);expect(cross).toBeGreaterThan(0);area+=cross/2;}expect(area).toBe(7);
 });
 it('applies metallic, wheel colour and stripe without rebuilding or mutating simulation state',()=>{
  const {scene}=fixture(),def=VEHICLES[0]!,visual=createCarVisual(scene,def,true),state=createVehicleState(def),before=JSON.stringify(state),counts=[scene.meshes.length,scene.materials.length,scene.transformNodes.length];visual.update(state);expect(JSON.stringify(state)).toBe(before);state.cosmetics={paint:'#a24031',metallic:.18,wheelColor:'#d4b77a',stripe:true};visual.update(state);expect(visual.paint.metallic).toBe(.18);expect(visual.paint.albedoColor.toHexString().toLowerCase()).toBe('#a24031');expect((scene.materials.find(m=>m.name.startsWith('wheel-alloy')) as PBRMaterial).albedoColor.toHexString().toLowerCase()).toBe('#d4b77a');expect(visual.meshes.filter(m=>m.name.endsWith('vinyl')).every(m=>m.isEnabled())).toBe(true);state.cosmetics.stripe=false;visual.update(state);expect(visual.meshes.filter(m=>m.name.endsWith('vinyl')).every(m=>!m.isEnabled())).toBe(true);expect([scene.meshes.length,scene.materials.length,scene.transformNodes.length]).toEqual(counts);visual.dispose();
 });
 it('keeps both gloves on the rim and restores a neutral posture for reduced motion',()=>{
  const {scene}=fixture(),def=VEHICLES[0]!,visual=createCarVisual(scene,def,true),state=createVehicleState(def);
  const grips=scene.transformNodes.filter(node=>node.name==='grip'),neck=scene.getTransformNodeByName('head-restraint')!;
  expect(grips).toHaveLength(2);
  const rest=grips.map(node=>node.position.clone());
  state.accelerationMps2=-9;
  for(const angle of [-.06,.06]){
   state.steeringAngleRad=angle;visual.update(state);
   const wheel=visual.steeringWheel!;
   expect(neck.rotation.x).toBeGreaterThan(0);
   expect(neck.rotation.z*angle).toBeLessThan(0);
   for(const [i,node] of grips.entries()){
    const at=Vector3.TransformCoordinates(world(node).getTranslation(),world(wheel).clone().invert());
    expect(at.x).toBeCloseTo((i?1:-1)*.172,2);
    expect(Math.abs(at.y)).toBeLessThan(.01);
    expect(Math.abs(at.z)).toBeLessThan(.001);
   }
  }
  visual.update(state,true,true);
  expect(neck.rotation.length()).toBe(0);
  grips.forEach((node,i)=>expect(node.position.equalsWithEpsilon(rest[i]!)).toBe(true));
  visual.dispose();
 });
 it('spins brake rotors with wheels, keeps calipers with steering and turns the cockpit wheel',()=>{
  const {scene}=fixture(),def=VEHICLES[0]!,visual=createCarVisual(scene,def,true),state=createVehicleState(def);state.steeringAngleRad=.3;state.wheels.frontLeft.angleRad=1.2;visual.update(state);const steer=visual.wheels[0]!.steer,spin=visual.wheels[0]!.spin;expect(visual.meshes.find(m=>m.parent===spin&&m.material!.name.startsWith('brake-steel'))).toBeDefined();expect(visual.meshes.find(m=>m.parent===steer&&m.material!.name.startsWith('caliper'))).toBeDefined();expect(spin.rotation.x).toBe(1.2);expect(steer.rotation.y).toBe(.3);expect(visual.steeringWheel!.rotation.z).toBeCloseTo(-3.15);visual.dispose();
 });
 it('redraws stationary RPM/gear/energy instruments and faces the display toward the driver',()=>{
  const {scene,draws}=fixture(),def=VEHICLES[0]!,visual=createCarVisual(scene,def,true),state=createVehicleState(def);visual.update(state);draws.length=0;state.engineRpm=3500;state.gear=3;state.fuelL*=.5;visual.update(state);expect(draws.some(d=>d.text==='RPM 3500')).toBe(true);expect(draws.some(d=>d.text==='3')).toBe(true);expect(draws.some(d=>d.text==='FUEL 50%')).toBe(true);const count=draws.length;visual.update(state);expect(draws.length).toBe(count);const panel=visual.meshes.find(m=>m.name==='live-display')!,material=panel.material as PBRMaterial;expect(material.emissiveColor.asArray(),'PBR multiplies the texture by this colour; black makes the actual display invisible').toEqual([1,1,1]);expect(material.emissiveTexture).toBeDefined();expect(material.unlit).toBe(true);expect(Vector3.Dot(Vector3.TransformNormal(new Vector3(0,0,-1),world(panel)),visual.cockpitEye.subtract(panel.position))).toBeGreaterThan(0);visual.dispose();
 });
 it('has distinct designs, a real open spider and central Longbow cockpit',()=>{
  expect(new Set(VEHICLES.map(def=>JSON.stringify(carDesign(def)))).size).toBe(10);const {scene}=fixture(),spiderDef=VEHICLES.find(def=>def.id==='kestrel-918')!,spider=createCarVisual(scene,spiderDef,true);expect(carDesign(spiderDef).openRoof).toBe(true);expect(scene.getMeshByName('curved-roof-panel')).toBeNull();spider.dispose();const longbow=createCarVisual(scene,VEHICLES.find(def=>def.id==='longbow-gt')!,true);expect(longbow.cockpitEye.x).toBe(0);longbow.dispose();
 });
 it('supports parked/sweeping wipers and wet paint without changing mesh counts',()=>{
  const {scene}=fixture(),visual=createCarVisual(scene,VEHICLES[0]!,true),state=createVehicleState(VEHICLES[0]!);visual.update(state);const dry=visual.paint.roughness,wipers=scene.transformNodes.filter(n=>n.name==='wiper-arm-angle'),count=scene.meshes.length;expect(wipers).toHaveLength(2);const parked=wipers[0]!.rotation.z;visual.setWeather!({wetness:1,wiperActive:true,timeS:.5});expect(visual.paint.roughness).toBeLessThan(dry!);expect(wipers[0]!.rotation.z).not.toBe(parked);visual.setWeather!({wetness:0,wiperActive:false,timeS:1});expect(wipers[0]!.rotation.z).toBe(parked);expect(visual.mirrorSurfaces).toHaveLength(3);expect(scene.meshes.length).toBe(count);visual.dispose();
 });
});

