import {expect,it,vi} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {FreeCamera} from '@babylonjs/core/Cameras/freeCamera';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {WebGPUEngine} from '@babylonjs/core/Engines/webgpuEngine';
import {WebGPUDrawContext} from '@babylonjs/core/Engines/WebGPU/webgpuDrawContext';
import {AUTO_TIERS,AdaptiveQuality,TOO_SLOW_MS,whileDriving,type QualityProfile} from '../src/render/quality';
import {keepBundles} from '../src/render/keep-bundles';
import {crashed,wreckSamples} from '../src/render/prepare-damage';
import {drawLoadedMaterials} from '../src/render/prepare-passes';
import {CrashEffects} from '../src/render/crash-effects';
import {rubbleLayer} from '../src/render/scene-rubble';
import {GameRenderer} from '../src/render/renderer';
import {WeatherVisual} from '../src/render/weather';
import {Atmosphere} from '../src/render/atmosphere';
import {TransCanadaGame} from '../src/app/game';
import {Foreseen} from '../src/app/world-streaming-pilot';
import {getVehicleDefinition} from '../src/vehicles';
import {damageZones,looseBumper} from '../src/render/damage-shape';
import {cutWall} from '../src/world/wall-cut';

/** What every shader and render target is made for: another value mid-drive builds tens of pipelines. */
const SHADER_FIELDS=['samples','post','shadows','detail','farView','clouds','anisotropy','reflectionSize','scale'] as const satisfies readonly (keyof QualityProfile)[];

it('keeps everything that shaders are built for when Auto changes its step in a drive',()=>{
 for(const prepared of AUTO_TIERS)for(const wanted of AUTO_TIERS){
  const drawn=whileDriving(prepared,wanted);
  for(const field of SHADER_FIELDS)expect(drawn[field]).toBe(prepared[field]);
  expect(drawn.farTerrainStep>0).toBe(prepared.farTerrainStep>0);
  expect([drawn.viewDistance,drawn.trees]).toEqual([wanted.viewDistance,wanted.trees]);
 }
});

type Level={render(ms:number):unknown;setLevelWhileDriving:()=>void;setQuality:()=>void;onLevelChange:()=>void;onLevelNeeded:()=>void;adaptive:AdaptiveQuality};
vi.stubGlobal('devicePixelRatio',1);
const context=new Proxy({},{get:()=>()=>undefined,set:()=>true});vi.stubGlobal('OffscreenCanvas',class{constructor(readonly width:number,readonly height:number){}getContext(){return context;}});
const renderer=(tier:number,preparedTier:number)=>{
 const adaptive=new AdaptiveQuality();adaptive.tier=tier;adaptive.sample=()=>1;
 const made=Object.create(GameRenderer.prototype) as Level;
 Object.assign(made,{settings:{quality:'Auto',targetFps:0,renderDistanceM:0},mode:'chase',adaptive,preparedTier,autoTier:preparedTier,lastScale:1,rememberedAtS:Infinity,memoryWatch:{short:()=>false},load:{take:()=>null,submitted:()=>undefined},
  setQuality:vi.fn(),onLevelChange:vi.fn(),onLevelNeeded:vi.fn(),drawFrame:vi.fn(),engine:{},frameQueue:null});
 made.setLevelWhileDriving=vi.fn(()=>{throw new Error('drawn');});
 return made;
};
it('never sets a whole level up while the car is moving',()=>{
 const drive=renderer(4,1);
 expect(()=>drive.render(16)).toThrow('drawn');
 expect(drive.setLevelWhileDriving).toHaveBeenCalledOnce();expect(drive.setQuality).not.toHaveBeenCalled();
});
it('asks for a short stop only when the drive is too slow to go on without the whole lighter level',()=>{
 const drive=renderer(4,1);(drive as unknown as {autoTier:number}).autoTier=4;
 drive.adaptive.needsWhole=()=>true;
 expect(drive.render(80)).toBe(false);expect(drive.onLevelNeeded).toHaveBeenCalledOnce();expect(drive.setQuality).not.toHaveBeenCalled();
});

it('counts a step as too slow only below its set-up, once it has settled, and by its typical frame',()=>{
 const q=new AdaptiveQuality();let now=100;q.tier=2;q.prepared=2;
 q.floor=1;
 // The lightest step at full resolution: Auto itself has nothing left to try.
 const asked=(ms:number,seconds=20)=>{let yes=0;for(let t=0;t<seconds*1000;t+=ms){now+=ms/1000;q.sample(ms,now,60);if(q.needsWhole(now))yes++;}return yes;};
 q.tier=6;expect(asked(TOO_SLOW_MS+15)).toBeGreaterThan(0);asked(TOO_SLOW_MS-15,5);expect(asked(TOO_SLOW_MS-15)).toBe(0);
 q.prepared=6;expect(asked(TOO_SLOW_MS+15)).toBe(0);q.prepared=null;expect(asked(TOO_SLOW_MS+15)).toBe(0);
});
it('climbs at most one step past what the scene is set up for, since the cost of more does not show yet',()=>{
 const climb=(prepared:number|null)=>{const q=new AdaptiveQuality();q.startAt({startTier:4,bestTier:0});q.prepared=prepared;for(let t=0;t<600;t+=1/60)q.sample(1000/60,100+t,60,1.2);return q.tier;};
 expect(climb(4)).toBe(3);expect(climb(null)).toBeLessThan(3);
});

it('stops the clock while a level is set up, and goes on afterwards',async()=>{
 let ready=()=>{};const clock={paused:false,pause:vi.fn(()=>{clock.paused=true;}),resume:vi.fn(()=>{clock.paused=false;})};
 const game=Object.create(TransCanadaGame.prototype) as {stopForLevel():Promise<void>;mode:string;lifecycle:number};
 Object.assign(game,{running:true,ready:true,mode:'driving',lifecycle:1,clock,campaign:{paused:false},profileBusy:false,settingLevel:false,stopLog:{note:vi.fn()},ui:{toast:vi.fn()},renderer:{warmup:()=>new Promise<void>(done=>{ready=done;})}});
 const first=game.stopForLevel();void game.stopForLevel();
 expect(clock.pause).toHaveBeenCalledOnce();expect(clock.paused).toBe(true);
 ready();await first;expect(clock.resume).toHaveBeenCalledOnce();
 // Paused by the player meanwhile: the clock is theirs.
 const second=game.stopForLevel();game.lifecycle++;game.mode='paused';ready();await second;expect(clock.resume).toHaveBeenCalledOnce();
});

/** Babylon's own rule for sending a recording again (webgpuEngine, _draw), around its real draw context. */
function recorder(){
 const lists=new Map<string,object[]>(),material={updateId:0,isDirty:true,textureState:0,forceBindGroupCreation:false,texture:''};let recorded=0;
 const engine={_currentMaterialContext:material,_currentDrawContext:null as unknown as Context,_currentEffect:{_pipelineContext:{}},_getTextureState:()=>7,
  _cacheBindGroups:{getBindGroups(_:unknown,draw:Context,m:typeof material){
   if(!draw.isDirty(m.updateId)&&!m.isDirty)return draw.bindGroups;
   let list=lists.get(m.texture+draw.id);if(!list)lists.set(m.texture+draw.id,list=[{}]);
   draw.resetIsDirty(m.updateId);m.isDirty=false;draw.bindGroups=list;return list;}},
  _draw(){const draw=engine._currentDrawContext;
   if(draw.isDirty(material.updateId)||material.isDirty)draw._invalidateFastBundles();
   if(draw.fastBundle)return;
   engine._cacheBindGroups.getBindGroups({},draw,material);recorded++;draw.fastBundle={};}};
 interface Context {id:string;bindGroups?:object[];fastBundle?:object;isDirty(id:number):boolean;resetIsDirty(id:number):void;_invalidateFastBundles():void}
 const context=(id:string)=>Object.assign(Object.create(WebGPUDrawContext.prototype) as Context,{id,_isDirty:true,_materialContextUpdateId:0});
 const bind=(texture:string)=>{if(material.texture!==texture){material.texture=texture;material.updateId++;material.isDirty=true;}};
 return {engine,context,draw(what:Context,texture:string){bind(texture);engine._currentDrawContext=what;engine._draw();},get recorded(){return recorded;}};
}
it('records meshes that share a material but not a texture once, not in every picture',()=>{
 const r=recorder();keepBundles(r.engine);const a=r.context('a'),b=r.context('b');
 for(let picture=0;picture<50;picture++){r.draw(a,'stone');r.draw(b,'grass');}
 expect(r.recorded).toBe(2);
 // Another texture on one of them is another recording, and so is going back.
 r.draw(a,'snow');expect(r.recorded).toBe(3);r.draw(b,'grass');expect(r.recorded).toBe(3);r.draw(a,'stone');expect(r.recorded).toBe(4);
 // Its bindings are worked out for the textures it has now.
 expect(r.engine._currentMaterialContext.textureState).toBe(7);
});
it('is still asked by the engine whether a draw changed before anything else about it',()=>{
 const source=(WebGPUEngine.prototype as unknown as {_draw:object})._draw.toString(),ask=source.indexOf('_currentDrawContext.isDirty(');
 expect(ask).toBeGreaterThan(0);expect(source.indexOf('_invalidateFastBundles()')).toBeGreaterThan(ask);
 expect(source.indexOf('.getBindGroups(')).toBeGreaterThan(ask);expect(source.indexOf('.isDirty(',ask+30)).toBe(-1);
});

it('has everything that a first crash shows drawn before the drive',()=>{
 const engine=new NullEngine(),scene=new Scene(engine);new FreeCamera('eye',Vector3.Zero(),scene);
 try{
  const def=getVehicleDefinition('atlas-v16'),zones=damageZones(crashed(def).damage);expect(looseBumper(zones.front)).toBeGreaterThan(0);
  const effects=new CrashEffects(scene);rubbleLayer(scene);rubbleLayer(scene,true);const before=scene.meshes.length,release=wreckSamples(scene,def,3);
  const seen=new Set<string>();drawLoadedMaterials(scene.meshes,()=>{for(const mesh of scene.meshes)if(mesh.isEnabled()&&mesh.alwaysSelectAsActiveMesh)seen.add(mesh.name);});
  for(const name of ['driver-cushion','cracked-front-screen','cracked-left-paint','torn-front-bumper','coolant-patch','masonry','settling dust'])expect(seen,name).toContain(name);
  expect(scene.meshes.filter(mesh=>/coolant|masonry|settling/.test(mesh.name)&&mesh.isEnabled())).toEqual([]);
  release();expect(scene.meshes.length).toBe(before);effects.dispose();
 }finally{scene.dispose();engine.dispose();}
},60_000);

it('draws rain and snow once before the start, whatever the weather is there',()=>{
 const engine=new NullEngine(),scene=new Scene(engine);
 try{
  const weather=new WeatherVisual(scene),mesh=scene.getMeshByName('local-weather')!;expect(mesh.isEnabled()).toBe(false);
  const release=weather.rehearse();expect(mesh.isEnabled()).toBe(true);expect(mesh.getTotalIndices()).toBeGreaterThan(0);release();expect(mesh.isEnabled()).toBe(false);
  expect(GameRenderer.prototype.warmup.toString()).toMatch(/weather\?\.rehearse/);weather.dispose();
 }finally{scene.dispose();engine.dispose();}
});

it('keeps the smoothing of the far view when its size changes: without it the picture needs other pipelines',()=>{
 // Babylon makes the new picture with one sample.
 const target={samples:4,resize(){this.samples=1;}},screen='1280x720',engine={getRenderWidth:()=>1280,getRenderHeight:()=>720,getCaps:()=>({maxMSAASamples:4})};
 const air=Object.assign(Object.create(Atmosphere.prototype) as object,{target,profile:{farView:.5},scale:1,sizedFor:'2560x1440',screen:()=>screen,farRevision:1,farTerrain:{revision:1},dome:{},scene:{activeCamera:null,getEngine:()=>engine}});
 (Reflect.get(Atmosphere.prototype,'syncFarCamera') as ()=>void).call(air);
 expect(target.samples).toBe(4);expect(Reflect.get(air,'sizedFor')).toBe(screen);
});

it('gives a tile that was prepared early out once, and lets go of the ones nobody came for',async()=>{
 const release=vi.fn(),asked:string[]=[],signals:AbortSignal[]=[];
 const early=new Foreseen((tile,signal)=>{asked.push(tile.id);signals.push(signal);return tile.id==='broken'?Promise.reject(new Error('gone')):Promise.resolve({surfaces:[],trunks:[],release});});
 const tile=(id:string)=>({id,startChainage:0,endChainage:1});
 early.keep([tile('a'),tile('b'),tile('broken')]);early.keep([tile('a'),tile('b'),tile('broken')]);expect(asked).toEqual(['a','b','broken']);
 expect(await early.take('a')).toMatchObject({release});expect(early.take('a')).toBeUndefined();expect(await early.take('broken')).toBeNull();
 early.keep([]);await Promise.resolve();await Promise.resolve();expect(release).toHaveBeenCalledOnce();expect(signals[1]!.aborted).toBe(true);expect(signals[0]!.aborted).toBe(false);
});

it('cuts one wall of a large town without going over the rest of it face by face',()=>{
 // 120,000 walls of which the blow touches one. Counted, not timed: the count is the same on every machine, where a
 // ratio of the two timings read 2.5 on a quiet two-core box and 8.4 on the CI runner for this very code, so the
 // timing could not tell a slow machine from a cut that walked the whole town.
 const n=120_000,points=new Float32Array(n*12),faces=new Uint32Array(n*6);
 for(let i=0;i<n;i++){points.set([i*7+50,0,40,i*7+54,0,40,i*7+54,3,40,i*7+50,3,40],i*12);faces.set([0,1,2,0,2,3].map(v=>v+i*4),i*6);}
 points.set([-3,-1,0,3,-1,0,3,3,0,-3,3,0]);
 const hole={x:0,y:1,z:0,nx:0,nz:1,width:1,height:1,depth:.5};
 const cut=cutWall(points,faces,{x:0,y:0,z:0},hole)!;
 expect(cut.faces.slice(-6)).toEqual(faces.slice(-6));expect(cut.faces.length).toBeGreaterThan(faces.length);
 // keep is asked once per corner of every face that gets past the cheap plane test, so its calls say exactly how many
 // faces the cut went over: 2 of the 240,000 here, which is 6 calls. Face by face it is 720,000 calls, measured by
 // taking the early-out away. 30 leaves room for a couple more faces at the seam and still fails a cut that walks.
 let examined=0;cutWall(points,faces,{x:0,y:0,z:0},hole,[],()=>{examined++;return false;});
 expect(examined).toBeLessThanOrEqual(30);
});
