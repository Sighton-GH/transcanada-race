import {afterEach,describe,expect,it,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {MATERIAL_ASSETS} from '../src/render/material-assets';
import {groundUvMetres,scannedSurface} from '../src/render/surface-materials';
import {buildWorld} from '../src/render/world';
import {QUALITY} from '../src/render/quality';
import {LocalFrame,geodesicDistance} from '../src/world/geodesy';
import {WorldRoute} from '../src/world/route';
import type {RouteCoordinate} from '../src/world/route';
import {TerrainGrid} from '../src/world/terrain';

const engines:NullEngine[]=[];
afterEach(()=>{for(const engine of engines.splice(0))engine.dispose();});

function context2dStub():CanvasRenderingContext2D{
 const target:object={
  createImageData:(width:number,height:number)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
  getImageData:(_x:number,_y:number,width:number,height:number)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
  measureText:()=>({width:0}),
 };
 return new Proxy(target,{
  get:(object,property)=>{
   if(Reflect.has(object,property))return Reflect.get(object,property);
   if(property===Symbol.toPrimitive)return undefined;
   const noop=()=>undefined;Reflect.set(object,property,noop);return noop;
  },
  set:(object,property,value)=>{Reflect.set(object,property,value);return true;},
 }) as unknown as CanvasRenderingContext2D;
}
function canvasStub(width=300,height=150):HTMLCanvasElement{
 const context=context2dStub(),target:object={width,height,style:{},getContext:(type:string)=>type==='2d'?context:null,toDataURL:()=>'',remove:()=>undefined};
 const canvas=new Proxy(target,{
  get:(object,property)=>{
   if(Reflect.has(object,property))return Reflect.get(object,property);
   if(property===Symbol.toPrimitive)return undefined;
   const noop=()=>undefined;Reflect.set(object,property,noop);return noop;
  },
  set:(object,property,value)=>{Reflect.set(object,property,value);return true;},
 }) as unknown as HTMLCanvasElement;
 Reflect.set(context,'canvas',canvas);return canvas;
}
function elementStub(tag:string):HTMLElement{
 const target:object={tagName:tag.toUpperCase(),style:{},width:1,height:1,naturalWidth:1,naturalHeight:1,complete:true,remove:()=>undefined,setAttribute:()=>undefined,appendChild:()=>undefined};
 return new Proxy(target,{
  get:(object,property)=>{
   if(Reflect.has(object,property))return Reflect.get(object,property);
   if(property===Symbol.toPrimitive)return undefined;
   const noop=()=>undefined;Reflect.set(object,property,noop);return noop;
  },
  set:(object,property,value)=>{Reflect.set(object,property,value);return true;},
 }) as unknown as HTMLElement;
}
function installCanvasStubs(engine:NullEngine):()=>void{
 engine.createCanvas=(width,height)=>canvasStub(width,height) as unknown as ReturnType<NullEngine['createCanvas']>;
 const globalScope=globalThis as unknown as {document?:Document},original=globalScope.document;
 globalScope.document={createElement:(tag:string)=>tag.toLowerCase()==='canvas'?canvasStub():elementStub(tag),createElementNS:(_namespace:string,tag:string)=>tag.toLowerCase()==='canvas'?canvasStub():elementStub(tag)} as unknown as Document;
 return()=>{if(original===undefined)delete globalScope.document;else globalScope.document=original;};
}
function syntheticRoute():WorldRoute{
 const origin={lat:49.373323,lon:-123.2720333,height:20},frame=new LocalFrame(origin);
 const coordinates=[0,50,100,150,200].map(x=>frame.toGlobal({x,y:0,z:0}));let chainage=0;
 const points:RouteCoordinate[]=coordinates.map((point,index)=>{
  if(index>0)chainage+=geodesicDistance(coordinates[index-1]!,point);
  return {...point,chainage,width:8,sourceId:'surface-material-test-fixture'};
 });
 return new WorldRoute({schemaVersion:1,id:'surface-material-test-route',title:'Synthetic material fixture',fullRouteComplete:false,elevationStatus:'synthetic',sourceIds:['surface-material-test-fixture'],origin,points});
}
function syntheticTerrain():TerrainGrid{
 const positions:number[]=[],columns=21,rows=61;
 for(let row=0;row<rows;row++)for(let column=0;column<columns;column++)positions.push(-100+column*20,0,-600+row*20);
 return new TerrainGrid({schemaVersion:1,id:'surface-material-test-terrain',sourceId:'surface-material-test-fixture',origin:{lat:49.373323,lon:-123.2720333,height:20},columns,rows,positions,waterLevelLocal:-4,heightDatum:'synthetic',nativeResolutionMetres:20,renderGridSpacingMetres:[20,20]});
}
function typedHash(data:Float32Array|Uint32Array):string{
 return createHash('sha256').update(new Uint8Array(data.buffer,data.byteOffset,data.byteLength)).digest('hex');
}

describe('source-preserving surface materials',()=>{
 it('distributes exactly the registered bytes under immutable local paths',()=>{
  const register=JSON.parse(readFileSync('assets/art-source/material-register.json','utf8'));
  expect(register.license).toBe('CC0-1.0');expect(register.runtimeExternalRequests).toBe(false);
  expect(register.assets).toHaveLength(3);let maps=0;
  for(const asset of register.assets){
   const runtime=MATERIAL_ASSETS[asset.id as keyof typeof MATERIAL_ASSETS];expect(runtime.widthMetres).toBe(asset.widthMetres);
   for(const kind of ['diffuse','normal','arm'] as const){
    const source=asset.maps[kind],body=readFileSync('public'+runtime[kind]);
    expect(body.length).toBe(source.bytes);expect(createHash('sha256').update(body).digest('hex')).toBe(source.sha256);
    // A map shipped as downloaded is the CC0 bytes exactly. A re-encoded one is this game's own picture: the source
    // it came from is still recorded, was checked against the API's md5 at acquisition, and is never smaller than
    // what ships - nothing is allowed to grow on the way here.
    const unchanged=source.transformation.startsWith('None');
    if(unchanged)expect(createHash('md5').update(body).digest('hex')).toBe(source.sourceMd5);
    else expect(body.length).toBeLessThan(source.sourceBytes);
    expect(source.sourceMd5).toMatch(/^[0-9a-f]{32}$/);expect(source.sourceSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(runtime[kind]).toMatch(new RegExp(`^/art/materials/${asset.id}-${kind}-${source.sha256.slice(0,16)}\\.${unchanged?'jpg':'webp'}$`));maps++;
   }
  }
  expect(maps).toBe(9);
  // 7.2 MB of source JPEG, shipped as 3.25 MB: a change that quietly puts the weight back must fail here.
  const shipped=register.assets.reduce((total:number,asset:{maps:Record<string,{bytes:number}>})=>total+Object.values(asset.maps).reduce((sum,map)=>sum+map.bytes,0),0);
  expect(shipped).toBeLessThan(3_300_000);
 });
 it('keeps physical texture width and data-map colour spaces through quality changes',()=>{
  const engine=new NullEngine(),scene=new Scene(engine);engines.push(engine);
  const surface=scannedSurface(scene,'road-material-fixture','clean_asphalt',3),[diffuse,normal,arm]=surface.textures;
  expect(surface.textures).toHaveLength(3);expect(diffuse!.gammaSpace).toBe(true);expect(normal!.gammaSpace).toBe(false);expect(arm!.gammaSpace).toBe(false);
  for(const texture of surface.textures){expect(texture.uScale).toBeCloseTo(3/2.1);expect(texture.vScale).toBe(texture.uScale);expect(texture.wrapU).toBe(Texture.WRAP_ADDRESSMODE);}
  expect(surface.material.useRoughnessFromMetallicTextureAlpha).toBe(false);expect(surface.material.useRoughnessFromMetallicTextureGreen).toBe(true);expect(surface.material.useAmbientOcclusionFromMetallicTextureRed).toBe(true);
  expect(surface.minimumMaterial).toBeInstanceOf(StandardMaterial);expect(surface.minimumMaterial.diffuseTexture).toBe(diffuse);expect(surface.minimumMaterial.diffuseColor).toBe(surface.material.albedoColor);
  expect(surface.minimumMaterial.disableLighting).toBe(false);expect(surface.minimumMaterial.specularColor.r).toBe(0);expect(surface.minimumMaterial.specularPower).toBe(48);
  surface.setDetail(false,2);expect(surface.material.bumpTexture).toBeNull();expect(diffuse!.anisotropicFilteringLevel).toBe(2);
  surface.setDetail(true,8);expect(surface.material.bumpTexture).toBe(normal);expect(diffuse!.uScale).toBeCloseTo(3/2.1);
  surface.dispose();for(const texture of surface.textures)expect(scene.textures).not.toContain(texture);expect(scene.materials).not.toContain(surface.material);expect(scene.materials).not.toContain(surface.minimumMaterial);
  // Babylon's scene-owned shared BRDF lookup remains valid for other PBR surfaces.
  scene.dispose();
 });
 it('projects variable-width shoulder UVs without changing geometry or physical scale',()=>{
  const points=[-6,3,10,6,4,10,-9,8,18,9,9,18],before=[...points];
  expect(groundUvMetres(points)).toEqual([-6,10,6,10,-9,18,9,18]);expect(points).toEqual(before);
 });
 it('binds lit minimum surface materials on real tiles through transitions, weather and disposal',async()=>{
  const engine=new NullEngine();engines.push(engine);const scene=new Scene(engine),restoreDocument=installCanvasStubs(engine);
  let world!:ReturnType<typeof buildWorld>;
  try{world=buildWorld(scene,syntheticRoute(),syntheticTerrain(),QUALITY.Minimum);}finally{restoreDocument();}
  const named=(prefix:string)=>scene.meshes.filter(mesh=>mesh.name.startsWith(prefix));
  const road=world.roadMeshes,shoulder=named('road-shoulders-'),terrain=named('source-terrain-'),station=named('station-base');
  for(const [label,meshes] of [['road',road],['shoulder',shoulder],['terrain',terrain],['station',station]] as const)expect(meshes.length,label).toBeGreaterThan(0);
  const asphaltMinimum=road[0]!.material as StandardMaterial,terrainMinimum=terrain[0]!.material as StandardMaterial,shoulderMinimum=shoulder[0]!.material as StandardMaterial;
  for(const mesh of road)expect(mesh.material).toBe(asphaltMinimum);
  for(const mesh of terrain)expect(mesh.material).toBe(terrainMinimum);
  for(const mesh of shoulder)expect(mesh.material).toBe(shoulderMinimum);
  for(const mesh of station)expect(mesh.material).toBe(shoulderMinimum);
  for(const material of [asphaltMinimum,terrainMinimum,shoulderMinimum]){
   expect(material).toBeInstanceOf(StandardMaterial);expect(material.disableLighting).toBe(false);expect(material.diffuseTexture).toBeInstanceOf(Texture);
   expect((material.diffuseTexture as Texture).gammaSpace).toBe(true);expect((material.diffuseTexture as Texture).uScale).toBe((material.diffuseTexture as Texture).vScale);
  }
  expect(asphaltMinimum).not.toBe(terrainMinimum);expect(asphaltMinimum).not.toBe(shoulderMinimum);expect(terrainMinimum).not.toBe(shoulderMinimum);
  world.update(0,0,'summer');
  for(const material of [asphaltMinimum,terrainMinimum,shoulderMinimum])expect([material.specularColor.r,material.specularColor.g,material.specularColor.b]).toEqual([0,0,0]);
  world.update(.05,.8,'winter');
  expect(asphaltMinimum.specularColor.r).toBeCloseTo(.096);expect(asphaltMinimum.specularColor.g).toBeCloseTo(.096);expect(asphaltMinimum.specularPower).toBe(48);
  expect(terrainMinimum.specularColor.r).toBe(0);expect(shoulderMinimum.specularColor.r).toBe(0);
  // Darker when wet, and the season's colour: both are worked out on the surface itself (src/render/look/surface-look.ts).
  for(const material of [asphaltMinimum,terrainMinimum,shoulderMinimum])expect(material.pluginManager?.getPlugin(material===asphaltMinimum?'Surface-road':'Surface-land')??material.pluginManager?.getPlugin('Surface-stone')).toBeTruthy();
  const asphaltColor=asphaltMinimum.diffuseColor,terrainColor=terrainMinimum.diffuseColor;
  world.update(.1,0,'autumn');
  expect(asphaltMinimum.specularColor.r).toBe(0);expect(asphaltMinimum.diffuseColor).toBe(asphaltColor);expect(terrainMinimum.diffuseColor).toBe(terrainColor);
  const meshOrder=[...scene.meshes],metrics={
   roadPositions:world.road.positions.length,roadIndices:world.road.indices.length,terrainPositions:world.terrain.positions.length,terrainIndices:world.terrain.indices.length,
   roadHash:typedHash(world.road.positions),terrainHash:typedHash(world.terrain.positions),roadIndexHash:typedHash(world.road.indices),terrainIndexHash:typedHash(world.terrain.indices),
  };
  world.setQuality(QUALITY.High);
  expect(scene.meshes).toHaveLength(meshOrder.length);meshOrder.forEach((mesh,index)=>expect(scene.meshes[index]).toBe(mesh));
  const asphaltPbr=road[0]!.material as PBRMaterial,terrainPbr=terrain[0]!.material as PBRMaterial,shoulderPbr=shoulder[0]!.material as PBRMaterial;
  // Minimum never fetched the relief and gloss: they are laid on as they come.
  await vi.waitFor(()=>{for(const pbr of [asphaltPbr,terrainPbr,shoulderPbr]){expect(pbr.bumpTexture).not.toBeNull();expect(pbr.metallicTexture).not.toBeNull();}});
  for(const [pbr,meshes] of [[asphaltPbr,road],[terrainPbr,terrain],[shoulderPbr,shoulder]] as const){
   expect(pbr).toBeInstanceOf(PBRMaterial);for(const mesh of meshes)expect(mesh.material).toBe(pbr);
   expect(pbr.bumpTexture).toBeInstanceOf(Texture);expect(pbr.metallicTexture).toBeInstanceOf(Texture);
   expect(pbr.bumpTexture!.name).toContain('normal');expect(pbr.metallicTexture!.name).toContain('arm');
  }
  for(const mesh of station)expect(mesh.material).toBe(shoulderPbr);
  for(const [minimum,pbr] of [[asphaltMinimum,asphaltPbr],[terrainMinimum,terrainPbr],[shoulderMinimum,shoulderPbr]] as const){
   expect(minimum.diffuseTexture).toBe(pbr.albedoTexture);expect(minimum.diffuseColor).toBe(pbr.albedoColor);
  }
  expect(asphaltPbr.albedoColor).toBe(asphaltColor);expect(terrainPbr.albedoColor).toBe(terrainColor);
  expect((asphaltMinimum.diffuseTexture as Texture).gammaSpace).toBe(true);expect((asphaltPbr.bumpTexture as Texture).gammaSpace).toBe(false);expect((asphaltPbr.metallicTexture as Texture).gammaSpace).toBe(false);
  const restoredSurfaces=[
   {pbr:asphaltPbr,minimum:asphaltMinimum,diffuse:asphaltPbr.albedoTexture,normal:asphaltPbr.bumpTexture,arm:asphaltPbr.metallicTexture},
   {pbr:terrainPbr,minimum:terrainMinimum,diffuse:terrainPbr.albedoTexture,normal:terrainPbr.bumpTexture,arm:terrainPbr.metallicTexture},
   {pbr:shoulderPbr,minimum:shoulderMinimum,diffuse:shoulderPbr.albedoTexture,normal:shoulderPbr.bumpTexture,arm:shoulderPbr.metallicTexture},
  ];
  world.setQuality(QUALITY.Minimum);
  expect(scene.meshes).toHaveLength(meshOrder.length);meshOrder.forEach((mesh,index)=>expect(scene.meshes[index]).toBe(mesh));
  for(const mesh of road)expect(mesh.material).toBe(asphaltMinimum);
  for(const mesh of terrain)expect(mesh.material).toBe(terrainMinimum);
  for(const mesh of shoulder)expect(mesh.material).toBe(shoulderMinimum);
  for(const mesh of station)expect(mesh.material).toBe(shoulderMinimum);
  expect({roadPositions:world.road.positions.length,roadIndices:world.road.indices.length,terrainPositions:world.terrain.positions.length,terrainIndices:world.terrain.indices.length,roadHash:typedHash(world.road.positions),terrainHash:typedHash(world.terrain.positions),roadIndexHash:typedHash(world.road.indices),terrainIndexHash:typedHash(world.terrain.indices)}).toEqual(metrics);
  const disposables:{dispose:()=>void}[]=[],addDisposable=(value:{dispose:()=>void}|null|undefined)=>{if(value&&!disposables.includes(value))disposables.push(value);};
  for(const {pbr,minimum,diffuse,normal,arm} of restoredSurfaces){
   for(const value of [pbr,minimum,diffuse,normal,arm])addDisposable(value);
  }
  const disposeCounts=new Map<{dispose:()=>void},number>();
  for(const target of disposables){
   const original=target.dispose.bind(target);disposeCounts.set(target,0);
   target.dispose=()=>{disposeCounts.set(target,(disposeCounts.get(target)??0)+1);original();};
  }
  world.dispose();
  for(const count of disposeCounts.values())expect(count).toBe(1);
  expect(disposeCounts.size).toBe(15);
 });
});
