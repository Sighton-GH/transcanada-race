import {afterEach,describe,expect,it,vi} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {FreeCamera} from '@babylonjs/core/Cameras/freeCamera';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {Matrix,Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {Scene} from '@babylonjs/core/scene';
import {ActorDetail,SMALL_PARTS_M,TRIM_PARTS_M,WHOLE_CAR_M} from '../src/render/actor-detail';
import {createActorVisual,createPlayerVisual,type ActorVisual} from '../src/render/actor-visual';
import {CarPalette,PALETTE_COLUMNS,PALETTE_ROWS} from '../src/render/car-palette';
import {createCarVisual} from '../src/render/car';
import {DistantCar} from '../src/render/distant-car';
import {createRoadVehicleVisual} from '../src/render/road-vehicles';
import {createVehicleState,getVehicleDefinition,VEHICLES,WHEEL_IDS,type VehicleState} from '../src/vehicles';
import {NPC_VEHICLES} from '../src/vehicles/npc-definitions';

// G15/G16/G22: rivals and traffic drawn as one mesh each. The picture must stay the one their separate parts gave.
const engines:NullEngine[]=[];afterEach(()=>{for(const engine of engines.splice(0))engine.dispose();});
const makeScene=()=>{const engine=new NullEngine();engines.push(engine);return new Scene(engine);};
const ALL=[...VEHICLES,...NPC_VEHICLES],road=(id:string)=>!!getVehicleDefinition(id).bodyStyle&&getVehicleDefinition(id).bodyStyle!=='hypercar';

/** A car in the middle of a bend, on its brakes, painted and (unless whole) crashed. */
function busy(id:string,crashed:boolean):VehicleState{
 const state=createVehicleState(id);state.steeringAngleRad=.55;state.cosmetics.paint='#ab34c7';
 WHEEL_IDS.forEach((wheel,i)=>{state.wheels[wheel].angleRad=.4+i;state.wheels[wheel].compressionM+=.01*(i-1);});
 if(!road(id)){state.cosmetics.wheelColor='#d0a040';state.cosmetics.metallic=.3;state.cosmetics.stripe=true;}
 if(crashed){state.damage.body=.8;state.damage.wheels.frontLeft=.95;state.damage.wheels.frontRight=.9;state.damage.wheels.rearLeft=.7;}
 return state;
}
/** Every finish of a car with the triangles that have it, summed: where they are, how large, and which way they face. */
type Summary=Map<string,number[]>;
function add(into:Summary,key:string,[a,b,c]:[Vector3,Vector3,Vector3],normal:Vector3){
 const sums=into.get(key)??[0,0,0,0,0,0,0,0,0],face=Vector3.Cross(b.subtract(a),c.subtract(a)),area=face.length()/2;into.set(key,sums);
 [1,area,area*(a.x+b.x+c.x),area*(a.y+b.y+c.y),area*(a.z+b.z+c.z),area*(a.x*a.y+b.x*b.y+c.x*c.y),area*(a.y*a.z+b.y*b.z+c.y*c.z),face.y,area*normal.y].forEach((value,i)=>{sums[i]!+=value;});
}
const bytes=(...values:number[])=>values.map(v=>Math.round(Math.min(1,Math.max(0,v))*255)).join(',');
function separate(rig:{root:Mesh['parent'];meshes:Mesh[]},all=false):Summary{
 const out:Summary=new Map();
 for(const mesh of rig.meshes){
  const m=mesh.material as PBRMaterial;if(!mesh.isEnabled(true)||m.needAlphaBlending()||/^(torn|cracked)-/.test(mesh.name)&&!all)continue;
  const p=mesh.getVerticesData(VertexBuffer.PositionKind)!,n=mesh.getVerticesData(VertexBuffer.NormalKind)!,order=mesh.getIndices()!,world=mesh.computeWorldMatrix(true),facing=Matrix.Transpose(Matrix.Invert(world)),c=m.clearCoat;
  const key=[bytes(m.albedoColor.r,m.albedoColor.g,m.albedoColor.b),bytes(m.roughness!,m.metallic!),bytes(m.emissiveColor.r/2.2,m.emissiveColor.g/2.2,m.emissiveColor.b/2.2),c.isEnabled?bytes(c.intensity,c.roughness):'0,0'].join('|');
  const v=Array.from({length:p.length/3},(_,i)=>Vector3.TransformCoordinates(new Vector3(p[i*3]!,p[i*3+1]!,p[i*3+2]!),world)),turned=world.determinant()<0;
  for(let i=0;i<order.length;i+=3){const [a,b,d]=[order[i]!,order[i+(turned?2:1)]!,order[i+(turned?1:2)]!],normal=Vector3.TransformNormal(new Vector3(n[a*3]!,n[a*3+1]!,n[a*3+2]!),facing).normalize();add(out,key,[v[a]!,v[b]!,v[d]!],normal);if(!m.backFaceCulling)add(out,key,[v[a]!,v[d]!,v[b]!],normal);}
 }
 return out;
}
function palette(scene:Scene){const p=CarPalette.of(scene) as unknown as {bytes:Record<string,Uint8Array>};return (u:number,v:number)=>{const at=(Math.floor(v*PALETTE_ROWS)*PALETTE_COLUMNS+Math.floor(u*PALETTE_COLUMNS))*4,three=(sheet:string)=>p.bytes[sheet]!.slice(at,at+3),s=three('surface');return[three('albedo').join(','),`${s[1]},${s[2]}`,three('glow').join(','),three('coat').slice(0,2).join(',')].join('|');};}
/** The same from the one mesh, as the shader places it: each vertex by its own node's matrix. */
function together(scene:Scene,visual:ActorVisual,box=false):Summary{
 const out:Summary=new Map(),finish=palette(scene),mesh=visual.skin.mesh,p=mesh.getVerticesData(VertexBuffer.PositionKind)!,n=mesh.getVerticesData(VertexBuffer.NormalKind)!,uv=mesh.getVerticesData(VertexBuffer.UVKind)!,nodes=mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)!,order=mesh.getIndices()!;
 mesh.skeleton!.prepare(true);const all=mesh.skeleton!.getTransformMatrices(mesh),world=mesh.computeWorldMatrix(true),matrices=mesh.skeleton!.bones.map((_,i)=>Matrix.FromArray(all,i*16).multiply(world));
 const v=Array.from({length:p.length/3},(_,i)=>Vector3.TransformCoordinates(new Vector3(p[i*3]!,p[i*3+1]!,p[i*3+2]!),matrices[nodes[i]!]!));
 if(box){const b=mesh.getBoundingInfo().boundingBox,back=Matrix.Invert(world);let out=0;for(const at of v){const l=Vector3.TransformCoordinates(at,back);out=Math.max(out,b.minimum.x-l.x,b.minimum.y-l.y,b.minimum.z-l.z,l.x-b.maximum.x,l.y-b.maximum.y,l.z-b.maximum.z);}expect(out).toBeLessThan(1e-6);}
 for(let i=mesh.subMeshes[0]!.indexStart,end=i+mesh.subMeshes[0]!.indexCount;i<end;i+=3){const [a,b,c]=[order[i]!,order[i+1]!,order[i+2]!];add(out,finish(uv[a*2]!,uv[a*2+1]!),[v[a]!,v[b]!,v[c]!],Vector3.TransformNormal(new Vector3(n[a*3]!,n[a*3+1]!,n[a*3+2]!),matrices[nodes[a]!]!).normalize());}
 return out;
}
function alike(a:Summary,b:Summary,says:string){expect([...a.keys()].sort(),says).toEqual([...b.keys()].sort());for(const [key,sums] of a){const other=b.get(key)!;expect(other[0],says+key).toBe(sums[0]);sums.forEach((value,i)=>expect(Math.abs(value-other[i]!),`${says} ${key} ${i}`).toBeLessThan(1e-3*Math.max(1,Math.abs(sums[1]!))));}}

describe('one mesh for each rival and traffic car',()=>{
 it.each(ALL.map(def=>def.id))('draws %s with every part where it was, in its own finish, whole and crashed',id=>{
  const scene=makeScene(),def=getVehicleDefinition(id),visual=createActorVisual(scene,def),parts=road(id)?createRoadVehicleVisual(scene,def):createCarVisual(scene,def,false);
  for(const root of [visual.root,parts.root]){root.position.set(30,2,-12);root.rotationQuaternion=Quaternion.RotationYawPitchRoll(.8,.05,-.03);}
  for(const crashed of [false,true])for(const brake of [true,false]){
   const state=busy(id,crashed),weather={wetness:crashed?.8:0,wiperActive:false,timeS:1};
   for(const drawn of [visual,parts]){drawn.update(state,brake);drawn.setWeather?.(weather);drawn.setEmergency?.(crashed,.1,false);}
   alike(separate(parts),together(scene,visual,true),`${id} ${crashed} ${brake}`);
   // Torn bumpers hang from the same place.
   const torn=(meshes:Mesh[])=>meshes.filter(m=>m.name.startsWith('torn-')&&m.isEnabled(true)).map(m=>{const c=m.computeWorldMatrix(true);m.refreshBoundingInfo();return [m.name,...m.getBoundingInfo().boundingBox.centerWorld.asArray().map(x=>x.toFixed(4)),c.determinant().toFixed(3)].join();});
   expect(torn(visual.meshes)).toEqual(torn(parts.meshes));if(crashed&&!road(id))expect(torn(visual.meshes).length).toBeGreaterThan(0);
  }
  scene.dispose();
 });
 it('holds the tail lamps of the player and of the others to the share asked for, and lets go of it',()=>{
  const context=new Proxy({},{get:()=>()=>undefined,set:()=>true});vi.stubGlobal('OffscreenCanvas',class{constructor(readonly width:number,readonly height:number){}getContext(){return context;}});
  const scene=makeScene(),def=getVehicleDefinition('atlas-v16'),state=createVehicleState('atlas-v16'),night={beam:1,left:false,right:false,tail:.1},player=createPlayerVisual(scene,def,1),other=createActorVisual(scene,def,1),shown=vi.spyOn(other.skin,'glow'),column=other.skin.column('brake-light');
  const red=()=>shown.mock.calls.filter(call=>call[0]===column).at(-1)![1];
  for(const car of [player,other]){car.setLights!(night);car.update(state);}expect(player.lamps.emissiveColor.r).toBeCloseTo(.07);expect(red()).toBeCloseTo(.07);
  for(const car of [player,other]){car.setLights!({beam:1,left:false,right:false});car.update(state);}expect(player.lamps.emissiveColor.r).toBeCloseTo(.7);expect(red()).toBeCloseTo(.7);
  scene.dispose();
 });
 it.each(VEHICLES.map(def=>def.id))('draws the player\'s %s with its cockpit the same, wipers, steering wheel and filler included',id=>{
  const context=new Proxy({},{get:()=>()=>undefined,set:()=>true});vi.stubGlobal('OffscreenCanvas',class{constructor(readonly width:number,readonly height:number){}getContext(){return context;}});
  const scene=makeScene(),def=getVehicleDefinition(id),visual=createPlayerVisual(scene,def),parts=createCarVisual(scene,def,true);
  for(const root of [visual.root,parts.root]){root.position.set(30,2,-12);root.rotationQuaternion=Quaternion.RotationYawPitchRoll(.8,.05,-.03);}
  expect(visual.meshes.length).toBeLessThan(18);expect(visual.meshes.filter(m=>m.isEnabled(true)).length).toBeLessThan(8);expect(visual.mirrorSurfaces!.every(m=>!m.mesh.isDisposed())).toBe(true);
  for(const crashed of [false,true]){
   const state=busy(id,crashed);for(const drawn of [visual,parts]){drawn.update(state,crashed);drawn.setWeather!({wetness:.6,wiperActive:true,timeS:1.3});drawn.setFiller!(1,.6);}
   const mine:Summary=new Map(),skins=visual.meshes.filter(m=>m.skeleton);expect(skins.length).toBe(2);
   for(const [key,sums] of [...skins.flatMap(mesh=>[...together(scene,{skin:{mesh}} as unknown as ActorVisual,true)]),...separate({root:null,meshes:visual.meshes.filter(m=>!m.skeleton)},true)]){const at=mine.get(key);mine.set(key,at?at.map((v,i)=>v+sums[i]!):sums);}
   alike(separate(parts,true),mine,`${id} ${crashed}`);
  }
  parts.dispose();visual.dispose();expect([scene.meshes.length,scene.skeletons.length,scene.transformNodes.length]).toEqual([0,0,0]);scene.dispose();vi.unstubAllGlobals();
 });
 it('shares one material between all of them, and leaves the others alone when one goes',()=>{
  const scene=makeScene(),cars=['atlas-v16','northstar-rs','atlas-v16','traffic-van','police-sedan'].map(id=>createActorVisual(scene,getVehicleDefinition(id)));
  cars.forEach((car,i)=>{const state=createVehicleState(['atlas-v16','northstar-rs','atlas-v16','traffic-van','police-sedan'][i]!);state.cosmetics.paint=['#112233','#445566','#778899','#aabbcc','#ddeeff'][i]!;car.update(state);});
  expect(new Set(cars.slice(0,3).map(car=>car.skin.mesh.material)).size).toBe(1);expect(new Set(cars.map(car=>car.skin.row)).size).toBe(5);
  expect(new Set(cars.slice(0,3).map(car=>car.meshes[1]!.material)).size).toBe(1);
  const materials=scene.materials.length,textures=scene.textures.length,before=together(scene,cars[2]!);
  cars[0]!.dispose();expect(scene.materials.length).toBe(materials);expect(scene.textures.length).toBeLessThanOrEqual(textures);expect(cars[2]!.skin.mesh.material!.getScene()).toBe(scene);
  alike(before,together(scene,cars[2]!),'the car left');
  // Its row serves the next car, which shows none of the old one.
  const next=createActorVisual(scene,getVehicleDefinition('longbow-gt')),fresh=createVehicleState('longbow-gt');next.update(fresh);expect(next.skin.row).toBe(cars[0]!.skin.row);const parts=createCarVisual(scene,getVehicleDefinition('longbow-gt'),false);parts.update(fresh);alike(separate(parts),together(scene,next),'the next car');
  scene.dispose();
 });
 it('is never drawn before its wheels have been worked out once, however far away it comes into view',()=>{
  const scene=makeScene(),caps=scene.getEngine().getCaps();caps.textureFloat=true;caps.maxVertexTextureImageUnits=16;
  for(const level of [0,1,2] as const){const {mesh,skeleton}=((skin)=>{skin.detail(level);return {mesh:skin.mesh,skeleton:skin.mesh.skeleton!};})(createActorVisual(scene,getVehicleDefinition('vector-h')).skin);
   expect(skeleton.isUsingTextureForMatrices).toBe(true);skeleton.prepare();expect(skeleton.getTransformMatrixTexture(mesh),`${level}`).toBeTruthy();}
  scene.dispose();
 });
 it('comes and goes a thousand times without leaving anything, and is built from its parts only once',()=>{
  const scene=makeScene(),def=getVehicleDefinition('vector-h');createActorVisual(scene,def).dispose();
  const count=()=>[scene.meshes.length,scene.transformNodes.length,scene.materials.length,scene.geometries.length,scene.skeletons.length,scene.textures.length],empty=count();let made=0;const watch=scene.onNewMeshAddedObservable.add(()=>{made++;});
  const hurt=createVehicleState(def);hurt.damage.body=1;for(const wheel of WHEEL_IDS.slice(0,2))hurt.damage.wheels[wheel]=1;
  for(let i=0;i<1000;i++){const car=createActorVisual(scene,def);if(i%50===0){car.update(hurt);car.skin.mesh.skeleton!.prepare(true);}car.dispose();}
  watch.remove();expect(count()).toEqual(empty);expect(made).toBeLessThan(2100);scene.dispose();
 });
 it('leaves out small parts with distance, far away keeps only its lamps beside the one-mesh car, and casts its shadow in one draw',()=>{
  const scene=makeScene(),def=getVehicleDefinition('monarch-ss'),car=createActorVisual(scene,def),skin=car.skin,detail=new ActorDetail(car.meshes,new DistantCar(car.root,car.meshes,skin),skin),length=()=>skin.mesh.subMeshes[0]!.indexCount;
  car.update(createVehicleState(def));const casters:Mesh[]=[],shadow={addShadowCaster:(m:Mesh)=>casters.push(m),removeShadowCaster:(m:Mesh)=>casters.splice(casters.indexOf(m),1)};
  detail.update(5,5,shadow);const all=length();expect(all).toBe(skin.mesh.getTotalIndices());expect(casters).toEqual([skin.mesh]);
  detail.update(SMALL_PARTS_M*1.5,5,shadow);const trimmed=length();expect(trimmed).toBeLessThan(all);
  detail.update(TRIM_PARTS_M*1.2,5,shadow);const plain=length();expect(plain).toBeLessThan(trimmed);
  detail.update(WHOLE_CAR_M*1.2,WHOLE_CAR_M*1.2,shadow);expect(length()).toBeLessThan(plain*.1);expect(length()).toBeGreaterThan(0);expect(casters).toEqual([]);
  const drawn=scene.meshes.filter(m=>m.isEnabled()&&m.isVisible);expect(drawn.map(m=>m.name).sort()).toEqual(['distant-car','monarch-ss-skin']);
  // The far car stands on the same wheels: as low, and as wide, as the near one.
  const far=drawn.find(m=>m.name==='distant-car')!.getBoundingInfo().boundingBox;expect(far.minimum.y).toBeCloseTo(-def.cogHeightM,1);expect(far.maximum.x-far.minimum.x).toBeGreaterThan(def.widthM*.95);
  // A crash while it is far away shows when it is drawn again.
  const hurt=createVehicleState(def);hurt.damage.body=.9;car.update(hurt);detail.update(10,10,shadow);expect(length()).toBe(all);const meshes=scene.meshes.length;detail.update(400,400,shadow);expect(scene.meshes.length).toBe(meshes);
  car.dispose();expect(scene.meshes.length).toBe(0);scene.dispose();
 });
 it('updates the merged car immediately after damage while it stays at distant detail',()=>{
  const scene=makeScene(),def=getVehicleDefinition('monarch-ss'),car=createActorVisual(scene,def),skin=car.skin,detail=new ActorDetail(car.meshes,new DistantCar(car.root,car.meshes,skin),skin);
  try{
   car.update(createVehicleState(def));detail.update(400,400,null);
   const old=scene.getMeshByName('distant-car')!,positions=Array.from(old.getVerticesData('position')!);
   const hurt=createVehicleState(def);hurt.damage.body=.9;car.update(hurt);detail.update(400,400,null);
   const refreshed=scene.getMeshByName('distant-car')!;expect(refreshed!==old).toBe(true);expect(old.isDisposed()).toBe(true);
   expect(Array.from(refreshed.getVerticesData('position')!).some((value,i)=>Math.abs(value-positions[i]!)>.00001)).toBe(true);
   detail.update(400,400,null);expect(scene.getMeshByName('distant-car')===refreshed).toBe(true);
   detail.update(10,10,null);expect(refreshed.isEnabled()).toBe(false);
  }finally{car.dispose();scene.dispose();}
 });
 it('does not bring repaired cracks back when a distant car returns to near detail',()=>{
  const scene=makeScene(),def=getVehicleDefinition('monarch-ss'),car=createActorVisual(scene,def),skin=car.skin,detail=new ActorDetail(car.meshes,new DistantCar(car.root,car.meshes,skin),skin);
  const cracks=()=>car.meshes.filter(mesh=>/^cracked-/.test(mesh.name)&&mesh.isEnabled(true)&&mesh.isVisible);
  try{
   const wreck=createVehicleState(def),whole=createVehicleState(def);Object.assign(wreck.damage,{body:1,structure:.8});WHEEL_IDS.forEach(wheel=>{wreck.damage.wheels[wheel]=1;});
   car.update(wreck);expect(cracks().length).toBeGreaterThan(0);
   detail.update(400,400,null);expect(cracks()).toEqual([]);
   car.update(whole);detail.update(400,400,null);expect(cracks()).toEqual([]);
   detail.update(10,10,null);expect(cracks()).toEqual([]);
   car.update(whole);detail.update(10,10,null);expect(cracks()).toEqual([]);
   car.update(wreck);expect(cracks().length).toBeGreaterThan(0);
  }finally{car.dispose();scene.dispose();}
 });
 it('sends each changed finish to the graphics card once a frame, and nothing while nothing changes',()=>{
  const scene=makeScene(),cars=[0,1,2].map(()=>createActorVisual(scene,getVehicleDefinition('police-sedan'))),state=createVehicleState('police-sedan');new FreeCamera('camera',Vector3.Zero(),scene);
  const textures=(CarPalette.of(scene) as unknown as {textures:Record<string,{update(data:unknown):void}>}).textures;let sent=0;for(const texture of Object.values(textures)){const update=texture.update.bind(texture);texture.update=data=>{sent++;update(data);};}
  const frame=(brake:boolean,timeS:number)=>{for(const car of cars){car.update(state,brake);car.setEmergency!(true,timeS,false);}sent=0;scene.render();return sent;};
  frame(false,0);expect(frame(false,.05)).toBe(0);expect(frame(true,.05)).toBe(1);expect(frame(true,.25)).toBe(1);expect(frame(true,.3)).toBe(0);scene.dispose();
 });
});

it('cracks the glass and tears the bumpers of every car at every level, with its number plate drawn or not',()=>{
 for(const def of ALL)for(const level of [0,1,2,3]){
  const scene=makeScene(),visual=createActorVisual(scene,def,level),state=createVehicleState(def.id);
  Object.assign(state.damage,{body:1,structure:.8});WHEEL_IDS.forEach(wheel=>{state.damage.wheels[wheel]=1;});
  expect(()=>visual.update(state,true),`${def.id} level ${level}`).not.toThrow();
  if(!road(def.id))expect(visual.meshes.some(mesh=>/^cracked-/.test(mesh.name)),`${def.id} level ${level} cracks`).toBe(true);
  visual.dispose();scene.dispose();
 }
});

it('clears the cracks from the glass once the car is repaired, on the player\'s car and on every other',()=>{
 for(const def of VEHICLES)for(const level of [1,3]){
  const scene=makeScene();for(const visual of [createActorVisual(scene,def,level),createCarVisual(scene,def,false,level)]){
   const cracked=()=>visual.meshes.filter(mesh=>/^cracked-/.test(mesh.name)&&mesh.isEnabled(true)).map(mesh=>mesh.name),wreck=createVehicleState(def.id),whole=createVehicleState(def.id);
   Object.assign(wreck.damage,{body:1,structure:.8});WHEEL_IDS.forEach(wheel=>{wreck.damage.wheels[wheel]=1;});
   visual.update(wreck);const broken=cracked();expect(broken.length,`${def.id} level ${level}`).toBeGreaterThan(0);
   visual.update(whole);expect(cracked(),`${def.id} level ${level} repaired`).toEqual([]);
   visual.update(wreck);expect(cracked()).toEqual(broken);visual.dispose();
  }
  scene.dispose();
 }
});

it('replays the actual traffic brake lamp at the same acceleration threshold as live rendering',async()=>{
 const {briefRecord,replayVehicleState}=await import('../src/render/replay-vehicle');
 const {ReplayRecorder,importReplay,sampleReplay}=await import('../src/race/replay');const {createCampaign}=await import('../src/race/campaign');
 const engine=new NullEngine(),scene=new Scene(engine),def=getVehicleDefinition('traffic-sedan'),state=createVehicleState(def);
 const live=createActorVisual(scene,def),replayed=createActorVisual(scene,def),liveGlow=vi.spyOn(live.skin,'glow'),replayGlow=vi.spyOn(replayed.skin,'glow');
 const campaign=createCampaign({carId:'atlas-v16',vehicleIds:['atlas-v16'],seed:42}),recorder=new ReplayRecorder('fixture','hash');
 const accelerations=[-.49,-.5,-.51,-.6,-.79,-.8,-.81,0];
 try{
  accelerations.forEach((a,i)=>{state.accelerationMps2=a;const base={id:'traffic',carId:def.id,x:0,y:1,z:0,heading:0,speedMps:10,steer:0,wheelAngle:0,damage:0};expect(recorder.record({timeS:i,worldUtcMs:campaign.worldUtcMs+i*1000,progressM:0,weather:campaign.weather,events:[],vehicles:[briefRecord(base,state)]})).toBe(true);});
  const data=importReplay(recorder.export(),'fixture','hash');
  for(const [i,a] of accelerations.entries()){
   state.accelerationMps2=a;const replay=replayVehicleState(sampleReplay(data,i)!.vehicles[0]!);
   for(const [car,s] of [[live,state],[replayed,replay]] as const){car.update(s,s.accelerationMps2<-.5);car.setLights!({beam:0,left:false,right:false,tail:.5});}
   const light=(car:typeof live,spy:typeof liveGlow)=>spy.mock.calls.filter(call=>call[0]===car.skin.column('brake-light')).at(-1)?.slice(1);
   expect.soft(light(replayed,replayGlow),String(a)).toEqual(light(live,liveGlow));
  }
 }finally{live.dispose();replayed.dispose();engine.dispose();}
});
