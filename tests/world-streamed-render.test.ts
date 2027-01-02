import {afterEach,describe,expect,it,vi} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {Mesh as MeshClass} from '@babylonjs/core/Meshes/mesh';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {buildWorld} from '../src/render/world';
import type {SurfaceMesh,WorldVisual} from '../src/render/world';
import {partitionStreamedSurface} from '../src/render/mesh-geometry';
import {GameRenderer} from '../src/render/renderer';
import {QUALITY} from '../src/render/quality';
import {PLANTED_RESERVE_M} from '../src/render/vegetation-selection';
import {LocalFrame,geodesicDistance} from '../src/world/geodesy';
import {assertJoinedStripWinding,buildRoadGeometry,buildRoadStrip} from '../src/world/road-surface';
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
function syntheticRoute(vertices:readonly (readonly [number,number])[]=[[0,0],[50,0],[100,0],[150,0],[200,0]],meshVertexJoinsFromM?:number):WorldRoute{
 const origin={lat:49.373323,lon:-123.2720333,height:20},frame=new LocalFrame(origin);
 const coordinates=vertices.map(([x,z])=>frame.toGlobal({x,y:0,z}));let chainage=0;
 const points:RouteCoordinate[]=coordinates.map((point,index)=>{
  if(index>0)chainage+=geodesicDistance(coordinates[index-1]!,point);
  return {...point,chainage,width:8,sourceId:'streamed-render-test-fixture'};
 });
 return new WorldRoute({schemaVersion:1,id:'streamed-render-test-route',title:'Synthetic streamed render fixture',fullRouteComplete:false,elevationStatus:'synthetic',sourceIds:['streamed-render-test-fixture'],origin,points,meshVertexJoinsFromM});
}
function syntheticTerrain():TerrainGrid{
 const positions:number[]=[],columns=21,rows=61;
 for(let row=0;row<rows;row++)for(let column=0;column<columns;column++)positions.push(-100+column*20,0,-600+row*20);
 return new TerrainGrid({schemaVersion:1,id:'streamed-render-test-terrain',sourceId:'streamed-render-test-fixture',origin:{lat:49.373323,lon:-123.2720333,height:20},columns,rows,positions,waterLevelLocal:-4,heightDatum:'synthetic',nativeResolutionMetres:20,renderGridSpacingMetres:[20,20]});
}
function worldFixture(profile=QUALITY.High,surfaceMode:'legacy'|'streamed'='legacy',route=syntheticRoute(),terrain=syntheticTerrain()):{scene:Scene;world:WorldVisual}{
 const engine=new NullEngine();engines.push(engine);const scene=new Scene(engine),restoreDocument=installCanvasStubs(engine);
 let world!:WorldVisual;
 try{world=buildWorld(scene,route,terrain,profile,surfaceMode);}finally{restoreDocument();}
 return {scene,world};
}
function tileSurface(offsetX:number):{surface:SurfaceMesh;uvs:number[]}{
 const positions=new Float32Array([offsetX,.25,0,offsetX+12.5,.25,0,offsetX,1.5,14,offsetX+12.5,2.5,14]);
 const indices=new Uint32Array([0,1,2,1,3,2]);
 return {surface:{positions,indices},uvs:[offsetX,0,offsetX+12.5,0,offsetX,14,offsetX+12.5,14]};
}
/** A tile big enough in triangles for the parts on both sides of a 600 m cell line to stay apart. */
function denseTileSurface(offsetX:number):{surface:SurfaceMesh;uvs:number[]}{
 const n=48,positions:number[]=[],indices:number[]=[],uvs:number[]=[];
 for(let r=0;r<=n;r++)for(let c=0;c<=n;c++){const x=offsetX+c*.25,z=r*.25;positions.push(x,.25+.1*r+.02*c,z);uvs.push(x,z);}
 for(let r=0;r<n;r++)for(let c=0;c<n;c++){const a=r*(n+1)+c,b=a+n+1;indices.push(a,a+1,b,a+1,b+1,b);}
 return {surface:{positions:new Float32Array(positions),indices:new Uint32Array(indices)},uvs};
}
function pointKey(positions:ArrayLike<number>,vertex:number):string{
 return `${positions[vertex*3]},${positions[vertex*3+1]},${positions[vertex*3+2]}`;
}
function triangleKeys(positions:ArrayLike<number>,indices:ArrayLike<number>):string[]{
 const keys:string[]=[];
 for(let i=0;i<indices.length;i+=3)keys.push([indices[i]!,indices[i+1]!,indices[i+2]!].map(vertex=>pointKey(positions,vertex)).sort().join('|'));
 return keys.sort();
}
function meshTriangleKeys(meshes:Mesh[]):string[]{
 const keys:string[]=[];
 for(const mesh of meshes){
  const positions=mesh.getVerticesData(VertexBuffer.PositionKind)!,indices=mesh.getIndices()!;
  keys.push(...triangleKeys(positions,indices));
 }
 return keys.sort();
}
function expectTileUvs(meshes:Mesh[],surface:SurfaceMesh,uvs:readonly number[]){
 const expected=new Map<string,string>();
 for(let vertex=0;vertex<surface.positions.length/3;vertex++)expected.set(pointKey(surface.positions,vertex),`${uvs[vertex*2]},${uvs[vertex*2+1]}`);
 for(const mesh of meshes){
  const positions=mesh.getVerticesData(VertexBuffer.PositionKind)!,actualUvs=mesh.getVerticesData(VertexBuffer.UVKind)!;
  for(let vertex=0;vertex<positions.length/3;vertex++)expect(`${actualUvs[vertex*2]},${actualUvs[vertex*2+1]}`).toBe(expected.get(pointKey(positions,vertex)));
 }
}
function installed(scene:Scene,id:string,kind:'road'|'terrain'|'shoulder'|'rail'):Mesh[]{
 return scene.meshes.filter(mesh=>mesh.name.startsWith(`streamed-${kind}-${id}-`)) as Mesh[];
}

describe('G03/G15/G22 streamed surface render installer',()=>{
 it('installs and reclaims precomputed rail partitions with the same geometry as direct install',()=>{
  const {scene,world}=worldFixture(QUALITY.High,'streamed'),{surface,uvs}=denseTileSurface(594);
  const parts=partitionStreamedSurface('rail',surface.positions,surface.indices,uvs);
  const disposeStaged=world.installStreamedSurface('staged-rail','rail',surface,uvs,undefined,parts);
  const disposeDirect=world.installStreamedSurface('direct-rail','rail',surface,uvs);
  const staged=installed(scene,'staged-rail','rail'),direct=installed(scene,'direct-rail','rail');
  expect(staged).toHaveLength(2);
  expect(meshTriangleKeys(staged)).toEqual(meshTriangleKeys(direct));
  for(const [index,mesh] of staged.entries()){
   expect(mesh.getVerticesData(VertexBuffer.NormalKind)).toEqual(direct[index]!.getVerticesData(VertexBuffer.NormalKind));
   expect(mesh.material).toBe(direct[index]!.material);
  }
  expectTileUvs(staged,surface,uvs);
  disposeStaged();
  disposeDirect();
  expect(installed(scene,'staged-rail','rail')).toHaveLength(0);
  expect(installed(scene,'direct-rail','rail')).toHaveLength(0);
 });

 it('G12 draws small neighbouring parts together, and keeps every triangle and big parts apart',()=>{
  // Ground cover in scraps: one small quad in each of 16 cells, 600 m apart.
  const positions:number[]=[],indices:number[]=[],uvs:number[]=[];
  for(let r=0;r<4;r++)for(let c=0;c<4;c++){const n=positions.length/3,x=c*600+50,z=r*600+50;positions.push(x,0,z,x+9,0,z,x,1,z+9,x+9,1,z+9);uvs.push(x,z,x+9,z,x,z+9,x+9,z+9);indices.push(n,n+1,n+2,n+1,n+3,n+2);}
  const scraps=partitionStreamedSurface('terrain',positions,indices,uvs);
  expect(scraps).toHaveLength(1);expect(scraps.flatMap(part=>triangleKeys(part.positions,part.indices)).sort()).toEqual(triangleKeys(positions,indices));
  expect(scraps[0]!.normals).toHaveLength(scraps[0]!.positions.length);for(let v=0;v*3<scraps[0]!.positions.length;v++)expect([scraps[0]!.uvs[v*2],scraps[0]!.uvs[v*2+1]]).toEqual([scraps[0]!.positions[v*3],scraps[0]!.positions[v*3+2]]);
  const dense=denseTileSurface(594);expect(partitionStreamedSurface('terrain',dense.surface.positions,dense.surface.indices,dense.uvs)).toHaveLength(2);
 });

 it('G03/G06 draws bridge concrete with its authored faces: a deck underside faces down, a fascia faces out',()=>{
  const {scene,world}=worldFixture(QUALITY.High,'streamed');
  // As corridor grading builds structure: each quad twice, one winding each, on its own vertices.
  const positions:number[]=[],indices:number[]=[],uvs:number[]=[];
  const quad=(...corners:number[][])=>{for(const winding of [0,1]){const n=positions.length/3;for(const c of corners){positions.push(...c);uvs.push(c[0]!,c[2]!);}
   indices.push(...(winding?[n,n+3,n+1,n+1,n+3,n+2]:[n,n+1,n+3,n+1,n+2,n+3]));}};
  quad([0,-1.8,0],[10,-1.8,0],[10,-1.8,12],[0,-1.8,12]);
  quad([10,-.3,0],[10,-.3,12],[10,-1.8,12],[10,-1.8,0]);
  const surface={positions:Float32Array.from(positions),indices:Uint32Array.from(indices)};
  const dispose=world.installStreamedSurface('deck','structure',surface,uvs),disposeGround=world.installStreamedSurface('deck','shoulder',surface,uvs);
  const faces=(kind:string)=>scene.meshes.filter(mesh=>mesh.name.startsWith(`streamed-${kind}-deck-`)).flatMap(mesh=>{
   const p=mesh.getVerticesData(VertexBuffer.PositionKind)!,n=mesh.getVerticesData(VertexBuffer.NormalKind)!,i=mesh.getIndices()!;
   expect(mesh.material?.backFaceCulling,`${mesh.name} culls back faces`).toBe(true);expect(mesh.material?.sideOrientation??0).toBe(0);
   const out:Array<{front:Vector3;shaded:Vector3}>=[];
   for(let t=0;t<i.length;t+=3){const [a,b,c]=[i[t]!,i[t+1]!,i[t+2]!].map(v=>Vector3.FromArray(p,v*3));
    out.push({front:Vector3.Cross(c!.subtract(a!),b!.subtract(a!)).normalize(),shaded:[i[t]!,i[t+1]!,i[t+2]!].map(v=>Vector3.FromArray(n,v*3)).reduce((s,v)=>s.add(v)).normalize()});}
   return out;
  });
  const solid=faces('structure');
  expect(solid).toHaveLength(8);
  for(const [direction,count] of [[new Vector3(0,-1,0),2],[new Vector3(0,1,0),2],[new Vector3(1,0,0),2],[new Vector3(-1,0,0),2]] as const){
   expect(solid.filter(f=>Vector3.Dot(f.front,direction)>.99&&Vector3.Dot(f.shaded,direction)>.99),`faces toward ${direction.toString()}`).toHaveLength(count);
  }
  // Ground kinds still face the sky, whatever their source winding.
  expect(faces('shoulder').every(f=>f.front.y>-1e-6)).toBe(true);
  dispose();disposeGround();
  expect(scene.meshes.filter(mesh=>mesh.name.includes('-deck-'))).toHaveLength(0);
 });

 it('G06 lists the road sign posts, energy pedestal and bollards as solids where they are drawn',()=>{
  const {scene,world}=worldFixture(QUALITY.High,'streamed');
  const drawn=scene.meshes.filter(mesh=>['sign-post','energy-pedestal','pedestal-rounded-cap','energy-bollard'].includes(mesh.name));
  expect(drawn.map(mesh=>mesh.name).sort()).toEqual(['energy-bollard','energy-bollard','energy-pedestal','pedestal-rounded-cap','sign-post','sign-post']);
  expect(world.solids.map(solid=>solid.name).sort()).toEqual(['energy-bollard','energy-bollard','energy-pedestal','sign-post','sign-post']);
  for(const mesh of drawn){
   mesh.computeWorldMatrix(true);const box=mesh.getBoundingInfo().boundingBox,c=box.centerWorld;
   const solid=world.solids.find(s=>(s.name===mesh.name||mesh.name==='pedestal-rounded-cap'&&s.name==='energy-pedestal')&&Math.hypot(s.center.x-c.x,s.center.z-c.z)<1e-3);
   expect(solid,mesh.name).toBeDefined();
   // The solid spans the drawn part from its foot to its top.
   expect(solid!.center.y-solid!.halfExtents.y).toBeLessThanOrEqual(box.minimumWorld.y+1e-3);
   expect(solid!.center.y+solid!.halfExtents.y).toBeGreaterThanOrEqual(box.maximumWorld.y-1e-3);
   expect(solid!.center.y+solid!.halfExtents.y).toBeLessThan(box.maximumWorld.y+.05+(mesh.name==='energy-pedestal'?.4:0));
  }
 });

 it('draws road sign faces from shared atlas slots and frees them with their tile',()=>{
  const {scene,world}=worldFixture(QUALITY.High,'streamed');
  const art={kind:'speed',kmh:100} as const,key=JSON.stringify(art);
  const face=(x:number):SurfaceMesh=>({positions:new Float32Array([x,2,0,x+.9,2,0,x+.9,3.2,0,x,3.2,0]),indices:new Uint32Array([0,2,1,0,3,2]),
   signPanels:[{id:`speed-${x}`,art,key,firstVertex:0,vertexCount:4,widthM:.9,heightM:1.2}]});
  const uvs=[0,0,1,0,1,1,0,1],anchor={x:0,y:0,z:0};
  const a=world.installStreamedSurface('tile-a','sign',face(0),uvs,anchor),b=world.installStreamedSurface('tile-b','sign',face(5),uvs,anchor);
  const meshes=scene.meshes.filter(mesh=>mesh.name.startsWith('streamed-sign-'));
  expect(meshes).toHaveLength(2);
  // The same face shares one slot (one page, one material), cut out and culled from behind.
  expect(new Set(meshes.map(mesh=>mesh.material))).toHaveProperty('size',1);
  const material=meshes[0]!.material as StandardMaterial;
  const upload=vi.spyOn(material.diffuseTexture as import('@babylonjs/core/Materials/Textures/dynamicTexture').DynamicTexture,'update');
  world.update(0,0,'summer');world.update(1,0,'summer');expect(upload).toHaveBeenCalledOnce();upload.mockRestore();
  expect(material.name).toBe('road-sign-faces-0');expect(material.backFaceCulling).toBe(true);expect(material.needAlphaTesting()).toBe(true);
  const mapped=meshes[0]!.getVerticesData(VertexBuffer.UVKind)!;
  for(const value of mapped){expect(value).toBeGreaterThan(0);expect(value).toBeLessThan(1);}
  // Both faces read the same slot.
  expect(Array.from(meshes[1]!.getVerticesData(VertexBuffer.UVKind)!).sort()).toEqual(Array.from(mapped).sort());
  a();b();
  expect(scene.meshes.filter(mesh=>mesh.name.startsWith('streamed-sign-'))).toHaveLength(0);
  // A back plate is culled from the front, so it can never show through the lettering 3 cm before it.
  const removeMetal=world.installStreamedSurface('tile-a','sign-metal',face(0),uvs,anchor);
  const metal=scene.meshes.filter(mesh=>mesh.name.startsWith('streamed-sign-metal-'));
  expect(metal.length).toBeGreaterThan(0);expect(metal[0]!.material?.backFaceCulling).toBe(true);
  removeMetal();
 });

 it('prepares tile pavement markings before publishing an identical anchored mesh',()=>{
  const source=syntheticRoute([[0,0],[0,10],[0,20],[0,30]],0);
  const route=new WorldRoute({...source.data,meshStationSpacingM:12});
  const {scene,world}=worldFixture(QUALITY.Minimum,'streamed',route),road=buildRoadGeometry(route);
  const anchor={x:128,y:2,z:-256},offset=[anchor.x,anchor.y,anchor.z];
  const surface:SurfaceMesh={positions:Float32Array.from(road.positions,(value,i)=>value-offset[i%3]!),
   indices:Uint32Array.from(road.indices),interval:[0,route.length]};
  const markingMeshes=()=>scene.meshes.filter(mesh=>mesh.name.startsWith('road-marking-'));
  const buffers=()=>markingMeshes().map(mesh=>({name:mesh.name,position:mesh.position.asArray(),material:mesh.material,
   indices:mesh.getIndices(),vertices:mesh.getVerticesData(VertexBuffer.PositionKind),
   normals:mesh.getVerticesData(VertexBuffer.NormalKind),uvs:mesh.getVerticesData(VertexBuffer.UVKind)}));
  const prepared=world.prepareStreamedRoadMarkings(surface,anchor);
  expect(prepared?.center.length).toBeGreaterThan(0);
  expect(prepared?.edges.length).toBeGreaterThan(0);
  expect(markingMeshes()).toHaveLength(0);
  const remove=world.installStreamedSurface('prepared','road',surface,road.uvs,anchor,undefined,prepared);
  const preparedBuffers=buffers();
  expect(preparedBuffers.every(mesh=>mesh.position.join(',')==='128,2,-256')).toBe(true);
  remove();
  expect(markingMeshes()).toHaveLength(0);
  const removeDirect=world.installStreamedSurface('direct','road',surface,road.uvs,anchor);
  expect(buffers()).toEqual(preparedBuffers);
  removeDirect();
  expect(markingMeshes()).toHaveLength(0);
 });
 it('disables only the captured legacy road, shoulder and terrain arrays without touching collision data',()=>{
  const {scene,world}=worldFixture();
  const legacyRoad=scene.meshes.filter(mesh=>mesh.name.startsWith('source-backed-road-')),legacyShoulders=scene.meshes.filter(mesh=>mesh.name.startsWith('road-shoulders-')),legacyTerrain=scene.meshes.filter(mesh=>mesh.name.startsWith('source-terrain-'));
  expect(legacyRoad.length).toBeGreaterThan(0);expect(legacyShoulders.length).toBeGreaterThan(0);expect(legacyTerrain.length).toBeGreaterThan(0);
  const retained=scene.meshes.filter(mesh=>![...legacyRoad,...legacyShoulders,...legacyTerrain].includes(mesh)),retainedEnabled=retained.map(mesh=>mesh.isEnabled());
  const roadPositions=Array.from(world.road.positions),roadIndices=Array.from(world.road.indices),terrainPositions=Array.from(world.terrain.positions),terrainIndices=Array.from(world.terrain.indices);
  const tile=tileSurface(300);
  expect(()=>world.installStreamedSurface('gated','road',tile.surface,tile.uvs)).toThrow(/not enabled/);
  world.useStreamedSurfaces();
  for(const mesh of [...legacyRoad,...legacyShoulders,...legacyTerrain])expect(mesh.isEnabled()).toBe(false);
  expect(retained.map(mesh=>mesh.isEnabled())).toEqual(retainedEnabled);
  expect(world.roadMeshes).toHaveLength(0);
  world.useStreamedSurfaces();
  expect(retained.map(mesh=>mesh.isEnabled())).toEqual(retainedEnabled);
  expect(Array.from(world.road.positions)).toEqual(roadPositions);expect(Array.from(world.road.indices)).toEqual(roadIndices);
  expect(Array.from(world.terrain.positions)).toEqual(terrainPositions);expect(Array.from(world.terrain.indices)).toEqual(terrainIndices);
  world.dispose();
 });

 it('keeps sub-centimetre vertex offsets through a far tile anchor and a root rebase',()=>{
  const {scene,world}=worldFixture(QUALITY.Minimum,'streamed');
  world.useStreamedSurfaces();
  const anchor={x:133200,y:-600,z:4800},tile=tileSurface(.00390625);
  const dispose=world.installStreamedSurface('far-tile','road',tile.surface,tile.uvs,anchor);
  const meshes=installed(scene,'far-tile','road'),mesh=meshes[0]!;
  expect(meshTriangleKeys(meshes)).toEqual(triangleKeys(tile.surface.positions,tile.surface.indices));
  for(const origin of [new Vector3(133120,0,4864),new Vector3(133152,0,4848)]){
   world.root.position.copyFrom(origin.negate());world.originMoved();
   const vertices=mesh.getVerticesData(VertexBuffer.PositionKind)!;
   const local=new Vector3(vertices[0]!,vertices[1]!,vertices[2]!);
   const point=Vector3.TransformCoordinates(local,mesh.computeWorldMatrix(true));
   expect(point.x).toBe(local.x+anchor.x-origin.x);
   expect(point.y).toBe(local.y+anchor.y-origin.y);
   expect(point.z).toBe(local.z+anchor.z-origin.z);
  }
  dispose();
  world.dispose();
 });

 it('starts pilot streaming without constructing legacy surface meshes',()=>{
  const {scene,world}=worldFixture(QUALITY.Minimum,'streamed');
  expect(scene.meshes.some(mesh=>/^(source-backed-road|road-shoulders|source-terrain)-/.test(mesh.name))).toBe(false);
  expect(scene.meshes.some(mesh=>mesh.name.startsWith('road-marking-median-line-'))).toBe(true);
  expect(scene.meshes.some(mesh=>mesh.name.startsWith('road-marking-white-lines-'))).toBe(true);
  expect(world.road.positions.length).toBeGreaterThan(0);expect(world.terrain.positions.length).toBeGreaterThan(0);
  expect(world.roadMeshes).toHaveLength(0);
  const tile=tileSurface(300),dispose=world.installStreamedSurface('pilot-tile','road',tile.surface,tile.uvs),meshes=installed(scene,'pilot-tile','road');
  expect(meshes.length).toBeGreaterThan(0);
  const material=meshes[0]!.material;
  expect(material).toBeInstanceOf(StandardMaterial);
  for(const mesh of meshes)expect(mesh.material).toBe(material);
  expect(meshTriangleKeys(meshes)).toEqual(triangleKeys(tile.surface.positions,tile.surface.indices));
  world.useStreamedSurfaces();
  for(const mesh of meshes)expect(mesh.isEnabled()).toBe(true);
  dispose();
  for(const mesh of meshes)expect(scene.meshes).not.toContain(mesh);
  world.dispose();
 });

 it('lays a tile in steps, hidden until it is shown, with the same triangles as in one go, and takes all of it back when it is broken off',async()=>{
  const {scene,world}=worldFixture(QUALITY.Minimum,'streamed'),before=scene.meshes.length;
  for(const kind of ['road','terrain'] as const){
   const {surface,uvs}=denseTileSurface(594);
   let turns=0;
   // Something else makes a mesh of its own between two steps: it is not the tile's.
   const others:Mesh[]=[];
   const staged=await world.stageParts(async()=>{if(++turns===1)others.push(new MeshClass('other',scene));},'steps',kind,surface,uvs);
   expect(turns).toBeGreaterThan(1);
   const meshes=installed(scene,'steps',kind);
   expect(meshes.length).toBeGreaterThan(1);
   for(const mesh of meshes)expect(mesh.isEnabled(false)).toBe(false);
   expect(others[0]!.isEnabled(false)).toBe(true);
   expect(meshTriangleKeys(meshes)).toEqual(triangleKeys(surface.positions,surface.indices));
   staged.show();
   for(const mesh of meshes)expect(mesh.isEnabled(false)).toBe(true);
   staged.dispose();
   expect(others[0]!.isDisposed()).toBe(false);others[0]!.dispose();
   expect(scene.meshes).toHaveLength(before);
   for(let at=1;at<=turns;at++){
    let n=0;
    await expect(world.stageParts(async()=>{if(++n===at)throw new Error('left the drive');},'steps',kind,surface,uvs)).rejects.toThrow('left the drive');
    expect(scene.meshes).toHaveLength(before);
   }
  }
  world.dispose();
 });

 it('installs a checked tile at a source-aligned turn where the legacy shoulder folds',()=>{
  const route=syntheticRoute([[0,0],[0,11.25],[16,11.25]],0);
  const road=buildRoadGeometry(route);
  const shoulder=buildRoadStrip(road.samples.map(sample=>({...sample,width:sample.width+2})),-.12);
  assertJoinedStripWinding(shoulder,road.samples,'shoulder');
  expect(()=>worldFixture(QUALITY.Minimum,'legacy',route)).toThrow(/Folded shoulder strip.*streamed-render-test-fixture/);

  const {scene,world}=worldFixture(QUALITY.Minimum,'streamed',route);
  const disposers=([['road',road],['shoulder',shoulder]] as const).map(([kind,strip])=>{
   const surface={positions:new Float32Array(strip.positions),indices:new Uint32Array(strip.indices)};
   const dispose=world.installStreamedSurface('source-turn',kind,surface,strip.uvs);
   const meshes=installed(scene,'source-turn',kind);
   expect(meshes.length).toBeGreaterThan(0);
   expect(meshTriangleKeys(meshes)).toEqual(triangleKeys(surface.positions,surface.indices));
   return dispose;
  });
  expect(scene.meshes.some(mesh=>mesh.name.startsWith('road-shoulders-'))).toBe(false);
  for(const dispose of disposers)dispose();
  world.dispose();
 });

 it('installs exact typed triangles and UVs under a nonzero root, then removes only the owning tile',()=>{
  const {scene,world}=worldFixture();
  world.useStreamedSurfaces();world.root.position.set(120,15,-30);
  const first=denseTileSurface(595),second=tileSurface(500);
  const firstPositions=Array.from(first.surface.positions),firstIndices=Array.from(first.surface.indices),firstUvs=Array.from(first.uvs);
  const disposeFirst=world.installStreamedSurface('tile-a','road',first.surface,first.uvs);
  world.installStreamedSurface('tile-b','road',second.surface,second.uvs);
  const firstMeshes=installed(scene,'tile-a','road'),secondMeshes=installed(scene,'tile-b','road');
  expect(firstMeshes.length).toBeGreaterThan(1);expect(secondMeshes.length).toBeGreaterThan(0);
  expect(meshTriangleKeys(firstMeshes)).toEqual(triangleKeys(first.surface.positions,first.surface.indices));
  expect(meshTriangleKeys(secondMeshes)).toEqual(triangleKeys(second.surface.positions,second.surface.indices));
  expect(Array.from(first.surface.positions)).toEqual(firstPositions);expect(Array.from(first.surface.indices)).toEqual(firstIndices);expect(Array.from(first.uvs)).toEqual(firstUvs);
  expectTileUvs(firstMeshes,first.surface,first.uvs);expectTileUvs(secondMeshes,second.surface,second.uvs);
  for(const mesh of [...firstMeshes,...secondMeshes]){expect(mesh.parent).toBe(world.root);expect(mesh.useVertexColors).toBe(false);expect(mesh.receiveShadows).toBe(true);}
  const positions=firstMeshes[0]!.getVerticesData(VertexBuffer.PositionKind)!;firstMeshes[0]!.computeWorldMatrix(true);
  const transformed=Vector3.TransformCoordinates(new Vector3(positions[0]!,positions[1]!,positions[2]!),firstMeshes[0]!.getWorldMatrix());
  expect(transformed.x).toBeCloseTo(positions[0]!+120);expect(transformed.y).toBeCloseTo(positions[1]!+15);expect(transformed.z).toBeCloseTo(positions[2]!-30);
  expect(world.roadMeshes).toHaveLength(firstMeshes.length+secondMeshes.length);
  expect(()=>world.installStreamedSurface('tile-a','road',first.surface,first.uvs)).toThrow(/already installed/);
  const sharedMaterial=firstMeshes[0]!.material;
  expect(sharedMaterial).toBe(secondMeshes[0]!.material);
  disposeFirst();
  for(const mesh of firstMeshes)expect(scene.meshes).not.toContain(mesh);
  for(const mesh of secondMeshes){expect(scene.meshes).toContain(mesh);expect(mesh.isEnabled()).toBe(true);}
  expect(scene.materials).toContain(sharedMaterial);
  expect(new Set(world.roadMeshes)).toEqual(new Set(secondMeshes));
  disposeFirst();
  expect(new Set(world.roadMeshes)).toEqual(new Set(secondMeshes));
  const reinstall=world.installStreamedSurface('tile-a','road',first.surface,first.uvs);
  expect(installed(scene,'tile-a','road').length).toBeGreaterThan(0);
  reinstall();
  world.dispose();
  expect(world.roadMeshes).toHaveLength(0);
 });

 it('retries a failed streamed renderer release without leaking or double-retiring the other meshes',()=>{
  const {scene,world}=worldFixture(QUALITY.Minimum,'streamed');world.useStreamedSurfaces();
  const {surface,uvs}=denseTileSurface(595),release=world.installStreamedSurface('retry-retirement','road',surface,uvs);
  const meshes=installed(scene,'retry-retirement','road');expect(meshes.length).toBeGreaterThan(1);
  const first=meshes[0]!,second=meshes[1]!,fail=vi.spyOn(first,'dispose').mockImplementationOnce(()=>{throw new Error('injected renderer disposal failure');}),retire=vi.spyOn(second,'dispose');
  try{
   expect(release).toThrow(/disposal failure/);
   expect(first.isDisposed()).toBe(false);
   expect(meshes.slice(1).every(mesh=>mesh.isDisposed())).toBe(true);
   expect(retire).toHaveBeenCalledOnce();
   // Do not admit another instance with the same key while a failed release remains outstanding.
   expect(()=>world.installStreamedSurface('retry-retirement','road',surface,uvs)).toThrow(/already installed/);
   expect(release).not.toThrow();
   expect(first.isDisposed()).toBe(true);expect(fail).toHaveBeenCalledTimes(2);
   expect(retire).toHaveBeenCalledOnce();
   release();expect(fail).toHaveBeenCalledTimes(2);expect(retire).toHaveBeenCalledOnce();
   const replacement=world.installStreamedSurface('retry-retirement','road',surface,uvs);replacement();
  }finally{fail.mockRestore();retire.mockRestore();world.dispose();}
 });

 it('does not admit a second renderer stage with the same tile key while the first is yielding',async()=>{
  const {scene,world}=worldFixture(QUALITY.Minimum,'streamed');world.useStreamedSurfaces();
  const {surface,uvs}=denseTileSurface(595);let enter:()=>void=()=>undefined,resume:()=>void=()=>undefined,firstTurn=true;
  const entered=new Promise<void>(resolve=>{enter=resolve;}),held=new Promise<void>(resolve=>{resume=resolve;});
  const first=world.stageParts(async()=>{if(firstTurn){firstTurn=false;enter();await held;}},'overlap-stage','road',surface,uvs);
  await entered;
  const second=await world.stageParts(async()=>{},'overlap-stage','road',surface,uvs).then(stage=>({stage,error:null}),error=>({stage:null,error:error as Error}));
  resume();const staged=await first;
  try{
   expect(second.error?.message).toMatch(/already installed|already being installed/);
   expect(second.stage).toBeNull();expect(installed(scene,'overlap-stage','road').length).toBeGreaterThan(1);
   staged.dispose();
   await expect(world.stageParts(async()=>{throw new Error('cancel stage');},'overlap-stage','road',surface,uvs)).rejects.toThrow('cancel stage');
   const retry=world.installStreamedSurface('overlap-stage','road',surface,uvs);retry();
  }finally{second.stage?.dispose();staged.dispose();world.dispose();}
 });

 it('retains a failed staged renderer rollback until a same-key retry can finish cleanup',async()=>{
  const {scene,world}=worldFixture(QUALITY.Minimum,'streamed');world.useStreamedSurfaces();
  const {surface,uvs}=denseTileSurface(595);let turns=0,first:Mesh|undefined,second:Mesh|undefined;
  try{
   const failure=await world.stageParts(async()=>{if(++turns===2){
    const meshes=installed(scene,'failed-stage','road');first=meshes[0]!;second=meshes[1]!;
    vi.spyOn(first,'dispose').mockImplementationOnce(()=>{throw new Error('injected rollback disposal failure');});vi.spyOn(second,'dispose');
    throw new Error('injected stage cancellation');
   }},'failed-stage','road',surface,uvs).then(()=>null,error=>error as Error);
   expect(failure).toBeInstanceOf(Error);expect(first).toBeDefined();expect(second).toBeDefined();
   expect(first!.isDisposed()).toBe(false);expect(second!.isDisposed()).toBe(true);
   expect(String(failure)).toContain('stage cancellation');
   const release=world.installStreamedSurface('failed-stage','road',surface,uvs);
   expect(first!.isDisposed()).toBe(true);expect(vi.mocked(first!.dispose)).toHaveBeenCalledTimes(2);
   expect(vi.mocked(second!.dispose)).toHaveBeenCalledOnce();
   expect(installed(scene,'failed-stage','road')).not.toContain(first);
   release();
  }finally{if(first)vi.mocked(first.dispose).mockRestore();if(second)vi.mocked(second.dispose).mockRestore();world.dispose();}
 });

 it('reclaims an abandoned staged rollback when the world closes without revisiting its tile',async()=>{
  const {scene,world}=worldFixture(QUALITY.Minimum,'streamed');world.useStreamedSurfaces();
  const {surface,uvs}=denseTileSurface(595);let stranded:Mesh|undefined;
  try{
   await expect(world.stageParts(async()=>{
    stranded=installed(scene,'abandoned-stage','road')[0]!;
    vi.spyOn(stranded,'dispose').mockImplementationOnce(()=>{throw new Error('injected retirement failure');});
    throw new Error('abandoned stage');
   },'abandoned-stage','road',surface,uvs)).rejects.toThrow(/abandoned stage/);
   expect(stranded!.isDisposed()).toBe(false);
   world.dispose();expect(stranded!.isDisposed()).toBe(true);expect(vi.mocked(stranded!.dispose)).toHaveBeenCalledTimes(2);
  }finally{if(stranded)vi.mocked(stranded.dispose).mockRestore();}
 });

 it('follows the shared scanned PBR and Minimum materials without owning them',()=>{
  const {scene,world}=worldFixture(QUALITY.Minimum);
  world.useStreamedSurfaces();
  const tile=tileSurface(700),dispose=world.installStreamedSurface('material-tile','terrain',tile.surface,tile.uvs),meshes=installed(scene,'material-tile','terrain');
  expect(meshes.length).toBeGreaterThan(0);
  const minimum=meshes[0]!.material as StandardMaterial;
  expect(minimum).toBeInstanceOf(StandardMaterial);expect(minimum).not.toBeInstanceOf(PBRMaterial);
  for(const mesh of meshes)expect(mesh.material).toBe(minimum);
  world.setQuality(QUALITY.High);
  const pbr=meshes[0]!.material as PBRMaterial;
  expect(pbr).toBeInstanceOf(PBRMaterial);
  for(const mesh of meshes)expect(mesh.material).toBe(pbr);
  dispose();dispose();
  expect(scene.materials).toContain(pbr);expect(scene.materials).toContain(minimum);
  world.setQuality(QUALITY.Minimum);
  expect(scene.materials).toContain(pbr);expect(scene.materials).toContain(minimum);
  world.dispose();
 });

 it('retries a failed road shadow removal without skipping other casters or world retirement',()=>{
  const renderer=Object.create(GameRenderer.prototype) as GameRenderer,tile=tileSurface(900),disposeWorld=vi.fn();
  const first={name:'first'} as Mesh,second={name:'second'} as Mesh,renderList=[first,second];
  let failFirst=true;const remove=vi.fn((mesh:Mesh)=>{if(mesh===first&&failFirst){failFirst=false;throw new Error('injected shadow removal failure');}const at=renderList.indexOf(mesh);if(at>=0)renderList.splice(at,1);});
  const world={roadMeshes:[] as Mesh[],installStreamedSurface:vi.fn(()=>{world.roadMeshes.push(first,second);return disposeWorld;})};
  Reflect.set(renderer,'world',world);Reflect.set(renderer,'shadow',{getShadowMap:()=>({renderList}),removeShadowCaster:remove});
  const release=renderer.installStreamedSurface('shadow-retirement','road',tile.surface,tile.uvs);
  expect(release).toThrow(/shadow removal failure/);
  expect(renderList).toEqual([first]);expect(disposeWorld).toHaveBeenCalledOnce();
  expect(()=>release()).not.toThrow();expect(renderList).toEqual([]);
  expect(remove.mock.calls.map(([mesh])=>mesh)).toEqual([first,second,first]);
  expect(disposeWorld).toHaveBeenCalledOnce();release();expect(disposeWorld).toHaveBeenCalledOnce();
 });

 it('retries only the failed world release after successfully retiring road shadows',()=>{
  const renderer=Object.create(GameRenderer.prototype) as GameRenderer,tile=tileSurface(900),disposeWorld=vi.fn().mockImplementationOnce(()=>{throw new Error('injected world retirement failure');});
  const mesh={name:'road'} as Mesh,renderList=[mesh],remove=vi.fn(()=>{renderList.length=0;});
  const world={roadMeshes:[] as Mesh[],installStreamedSurface:vi.fn(()=>{world.roadMeshes.push(mesh);return disposeWorld;})};
  Reflect.set(renderer,'world',world);Reflect.set(renderer,'shadow',{getShadowMap:()=>({renderList}),removeShadowCaster:remove});
  const release=renderer.installStreamedSurface('world-retirement','road',tile.surface,tile.uvs);
  expect(release).toThrow(/world retirement failure/);expect(remove).toHaveBeenCalledOnce();
  expect(release).not.toThrow();expect(disposeWorld).toHaveBeenCalledTimes(2);expect(remove).toHaveBeenCalledOnce();
  release();expect(disposeWorld).toHaveBeenCalledTimes(2);
 });

 it('attempts every renderer teardown once even when independent resources throw',()=>{
  const renderer=Object.create(GameRenderer.prototype) as GameRenderer,early=new Error('injected effects cleanup'),late=new Error('injected world cleanup');
  const crash=vi.fn(()=>{throw early;}),world=vi.fn(()=>{throw late;}),scene=vi.fn(),engine=vi.fn(),player=vi.fn(),npc=vi.fn(),aircraft=vi.fn(),stop=vi.fn(),observer=vi.fn(),input=vi.fn();
  const preparationAbort=new AbortController();
  Object.assign(renderer,{canvas:{removeEventListener:input},stopLook:stop,crashEffects:{dispose:crash},preparationAbort,observer:{disconnect:observer},player:{dispose:player},npc:new Map([['car',{dispose:npc}]]),aircraft:new Map([['heli',{dispose:aircraft}]]),visualStates:new Map(),roadScenes:{dispose:vi.fn()},weather:{dispose:vi.fn()},post:{dispose:vi.fn()},atmosphere:{dispose:vi.fn()},world:{dispose:world},scene:{dispose:scene},engine:{dispose:engine}});
  let failure:unknown;try{renderer.dispose();}catch(error){failure=error;}
  expect(failure).toBeInstanceOf(AggregateError);expect((failure as AggregateError).errors).toEqual([early,late]);
  expect(preparationAbort.signal.aborted).toBe(true);
  for(const call of [crash,world,scene,engine,player,npc,aircraft,stop,observer,input])expect(call).toHaveBeenCalledOnce();
  // A closed graphics device cannot be safely disposed again. Retain its original failure.
  let repeated:unknown;try{renderer.dispose();}catch(error){repeated=error;}expect(repeated).toBe(failure);
  for(const call of [crash,world,scene,engine,player,npc,aircraft,stop,observer,input])expect(call).toHaveBeenCalledOnce();
 });

 it('delegates renderer streaming calls without constructing a browser renderer',()=>{
  const renderer=Object.create(GameRenderer.prototype) as GameRenderer,tile=tileSurface(900),disposeWorld=vi.fn();
  const world={
   roadMeshes:[] as Mesh[],
   useStreamedSurfaces:vi.fn(),
   installStreamedSurface:vi.fn((_id:string,kind:'road'|'terrain'|'shoulder')=>{
    if(kind==='road')world.roadMeshes.push({} as Mesh,{} as Mesh);
    return disposeWorld;
   }),
  } as unknown as WorldVisual;
  Reflect.set(renderer,'world',world);
  renderer.useStreamedSurfaces();
  expect(world.useStreamedSurfaces).toHaveBeenCalledOnce();
  const anchor={x:133200,y:0,z:0};
  const dispose=renderer.installStreamedSurface('renderer-tile','road',tile.surface,tile.uvs,anchor);
  expect(world.installStreamedSurface).toHaveBeenCalledWith('renderer-tile','road',tile.surface,tile.uvs,anchor,undefined,undefined);
  dispose();
  expect(disposeWorld).toHaveBeenCalledOnce();
 });
});

it('G29 anchors Hope trees to resident terrain and retires them with their tile',()=>{
 const route=Object.assign(syntheticRoute(),{id:'nrn-bc-hope-offline-v1',endsAtHope:true});
 const {world}=worldFixture(QUALITY.Minimum,'streamed',route);
 const install=(from:number,to:number,y:number)=>{
  const positions=new Float32Array([0,3,-150,to-from,3,-150,0,3,150,to-from,3,150]);
  return world.installStreamedSurface('test-'+from,'terrain',{positions,indices:new Uint32Array([0,2,1,1,2,3]),interval:[from,to]},[0,0,1,0,0,1,1,1],{x:from,y,z:0});
 };
 const roots=()=>world.forest.standing.map(({x,y,z})=>({x,y,z}));
 expect(roots()).toEqual([]);
 const releaseWest=install(0,100,20),west=roots();
 expect(west.length).toBeGreaterThan(20);
 expect(world.treeCount).toBe(west.length);
 expect(west.every(p=>p.x>=0&&p.x<100&&Math.abs(p.z)>14&&Math.abs(p.y-23)<.001)).toBe(true);
 const releaseEast=install(100,200,45);
 expect(roots().length).toBeGreaterThan(west.length);
 releaseWest();
 const east=roots();
 expect(east.length).toBeGreaterThan(20);
 expect(east.every(p=>p.x>=100&&Math.abs(p.y-48)<.001)).toBe(true);
 releaseEast();
 expect(world.treeCount).toBe(0);
 expect(roots()).toEqual([]);
 const release=install(0,100,20);
 expect(roots()).toEqual(west);
 release();world.dispose();
});

it('G06/G15/G29 keeps dense solid roadside planting visible even on Minimum',()=>{
 const route=Object.assign(syntheticRoute(),{id:'nrn-bc-hope-offline-v1',endsAtHope:true});
 const {world}=worldFixture(QUALITY.Minimum,'streamed',route);
 const trees=Array.from({length:225},(_,i)=>({station:i%15*6,side:1 as const,offsetM:20,species:'douglas-fir' as const,speciesIndex:1,heightM:20,widthScale:1,yaw:0,x:i%15*6,y:3,z:20+Math.floor(i/15)*6}));
 const positions=new Float32Array([0,3,-150,200,3,-150,0,3,150,200,3,150]);
 const release=world.installStreamedSurface('dense-solid-trees','terrain',{positions,indices:new Uint32Array([0,2,1,1,2,3]),interval:[0,200],trees},[0,0,1,0,0,1,1,1],{x:0,y:0,z:0});
 try{
  for(const focus of [{x:0,z:0},{x:24,z:12},{x:75,z:60}]){
   world.update(0,0,'summer',focus);
   expect(world.forest.standing.map(t=>t.source)).toEqual(trees);
   expect(world.forest.state.plantedReachM).toBe(0);
  }
 }finally{release();world.dispose();}
});

// Render-only inspection. No GPU frame timing or collision claims here.
const hopeWorld=process.env.TCR_HOPE_TREE_CHECK;
it.skipIf(!hopeWorld)('G29 checks the visible trees on every Hope terrain tile',async()=>{
 const {readFileSync}=await import('node:fs'),{join}=await import('node:path');
 const {loadWorld}=await import('../src/world/load-world');
 const {WorldStreamingPilot}=await import('../src/app/world-streaming-pilot');
 const {SurfaceSampler}=await import('../src/world/surface-sampler');
 const fetcher:typeof fetch=async input=>{
  const path=String(input);
  if(!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path)||path.includes('..'))throw new Error('Unexpected Hope URL');
  return new Response(Uint8Array.from(readFileSync(join(hopeWorld!,path.slice(7)))));
 };
 const {manifest,route,terrain:bootstrap}=await loadWorld(fetcher,'hope-preview');
 const tiles=JSON.parse(readFileSync(join(hopeWorld!,'stream-pilot/manifest.json'),'utf8')).tiles;
 expect(tiles).toHaveLength(78);
 const {world}=worldFixture(QUALITY.Minimum,'streamed',route,bootstrap);
 const terrain=new Map<string,{sampler:InstanceType<typeof SurfaceSampler>;x:number;y:number;z:number;trees:NonNullable<SurfaceMesh['trees']>}>();
 const noCollision={addSurface:()=>({}),removeSurface:()=>{}} as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
 vi.stubGlobal('fetch',fetcher);
 let pilot:Awaited<ReturnType<typeof WorldStreamingPilot.install>>|undefined;
 let checked=0,worst=0;
 try{
  pilot=await WorldStreamingPilot.install(route,manifest.route.sha256,manifest.terrain!.sha256,noCollision,{
   useStreamedSurfaces:world.useStreamedSurfaces,
   installStreamedSurface(id,kind,mesh,uvs,anchor){
    const release=world.installStreamedSurface(id,kind,mesh,uvs,anchor);
    if(kind==='terrain')terrain.set(id,{sampler:new SurfaceSampler([mesh]),...anchor!,trees:mesh.trees??[]});
    return ()=>{release();if(kind==='terrain')terrain.delete(id);};
   },
  },new AbortController().signal,undefined,'handoff');
  for(const tile of tiles){
   const chainage=(tile.startChainage+tile.endChainage)/2;
   const ready=await pilot.prepareCoverage({chainage,velocityMps:0,latencySeconds:0,brakingDecelerationMps2:6});
   expect(ready.ready).toBe(true);
   expect(terrain.has(tile.id)).toBe(true);
   expect(terrain.size).toBeLessThanOrEqual(2);
   world.update(0,0,'summer',route.sample(chainage));
   const roots=world.forest.standing;
   expect(roots.length).toBe(world.treeCount);
   expect(roots.length).toBeGreaterThan(0);
   const focus=route.sample(chainage),population=[...terrain.values()].flatMap(t=>t.trees.filter(tree=>!tree.grown)),reserved=population.filter(t=>Math.hypot(t.x-focus.x,t.z-focus.z)<=PLANTED_RESERVE_M);
   const visible=new Set(roots.map(t=>t.source));
   // The 25 m refresh lag may carry older distant selections, but never omit a trunk in collision range.
   expect(population.filter(t=>Math.hypot(t.x-focus.x,t.z-focus.z)<=200).every(t=>visible.has(t))).toBe(true);
   expect(roots.length).toBeLessThanOrEqual(Math.max(QUALITY.Minimum.trees,reserved.length));
   for(const tree of roots){
    const height=tree.y;
    let error=Infinity;
    for(const t of terrain.values()){
     const ground=t.sampler.sampleHeight(tree.x-t.x,tree.z-t.z);
     if(ground!==undefined)error=Math.min(error,Math.abs(height-ground-t.y));
    }
    worst=Math.max(worst,error);checked++;
   }
  }
  console.log(JSON.stringify({checked,worst}));
  expect(worst).toBeLessThan(.03);
 }finally{pilot?.dispose();vi.unstubAllGlobals();world.dispose();}
},120000);

it('limits forest fill to eight parts even when the timer does not advance',()=>{
 const {scene,world}=worldFixture(QUALITY.Extreme,'streamed'),forest=world.forest;
 forest.addTile('budget',new Float32Array(),{lon:-123,lat:49,seaOffsetM:0} as never);
 const clock=vi.spyOn(performance,'now').mockReturnValue(0);
 const step=()=>forest.update(Vector3.Zero(),Vector3.Zero(),Vector3.Zero(),false,0,0,Vector3.Up());
 const parts=()=>scene.meshes.filter(m=>m.name.startsWith('forest-tile-budget-')).length;
 try{step();expect(parts()).toBe(8);step();expect(parts()).toBe(10);}finally{clock.mockRestore();}
});

it('uploads at most two sign pages per live frame and never shows stale slots',()=>{
 const {scene,world}=worldFixture(QUALITY.High,'streamed');
 for(let i=0;i<17;i++){
  world.installStreamedSurface('guide-'+i,'sign',{
   positions:new Float32Array([0,2,0,4,2,0,4,4,0,0,4,0]),indices:new Uint32Array([0,2,1,0,3,2]),
   signPanels:[{id:String(i),key:String(i),art:{kind:'speed',kmh:60+i},firstVertex:0,vertexCount:4,widthM:4,heightM:2}],
  },[0,0,1,0,1,1,0,1],{x:0,y:0,z:0});
 }
 const visible=()=>scene.meshes.filter(m=>m.name.startsWith('streamed-sign-guide-')&&m.isVisible).length;
 expect(visible()).toBe(0);
 world.update(0,0,'summer');expect(visible()).toBe(16);
 world.update(1,0,'summer');expect(visible()).toBe(17);
});

it('preserves timber slat faces and switches their dedicated material with quality',()=>{
 const {scene,world}=worldFixture(QUALITY.Minimum,'streamed');
 const tile=tileSurface(100),dispose=world.installStreamedSurface('timber-test','shed-timber',tile.surface,tile.uvs);
 const meshes=scene.meshes.filter(m=>m.name.startsWith('streamed-shed-timber-timber-test-')) as Mesh[];
 expect(meshes.length).toBeGreaterThan(0);
 expect(meshes.every(m=>m.material instanceof StandardMaterial&&m.material.name.startsWith('shed-timber'))).toBe(true);
 expect(meshTriangleKeys(meshes)).toEqual(triangleKeys(tile.surface.positions,tile.surface.indices));
 world.setQuality(QUALITY.High);
 expect(meshes.every(m=>m.material instanceof PBRMaterial&&m.material.name==='shed-timber')).toBe(true);
 dispose();expect(meshes.every(m=>m.isDisposed())).toBe(true);world.dispose();
});
