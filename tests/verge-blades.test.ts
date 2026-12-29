import {afterEach,describe,expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {BLADE_LEVELS,bladeColour,clumpShape,Verge} from '../src/render/look/verge';
import {bladesAt,FOREST_UNIFORMS,type ForestState} from '../src/render/look/forest-shaders';
import {drawingMirror} from '../src/render/look/mirror-grass';
import {VERGE_COLUMNS,VERGE_OFFSETS_M,VERGE_ROW_M,VERGE_STRIPS,vergeStrips} from '../src/render/look/verge-strips';
import {bareGround} from '../src/app/tile-land';
import {LAND} from '../src/world/land-classes';
import {SurfaceSampler} from '../src/world/surface-sampler';

let engine:NullEngine|null=null,scene:Scene|null=null;
afterEach(()=>{scene?.dispose();engine?.dispose();scene=engine=null;});
const matrices=(mesh:Mesh)=>(mesh as unknown as {_thinInstanceDataStorage:{matrixData:Float32Array}})._thinInstanceDataStorage.matrixData;
const ROWS=35;
/** A straight road along z with flat ground beside it; `gone` says which points are no place for grass. */
const points=(gone:(strip:number,row:number,column:number)=>boolean=()=>false)=>{
 const p=new Float32Array(VERGE_STRIPS*ROWS*VERGE_COLUMNS*3).fill(NaN);
 for(const strip of [0,1])for(let r=0;r<ROWS;r++)VERGE_OFFSETS_M.forEach((d,c)=>{if(!gone(strip,r,c))p.set([(strip?1:-1)*(8+d),0,r*VERGE_ROW_M],((strip*ROWS+r)*VERGE_COLUMNS+c)*3);});
 return p;
};
const field=(detail:number,p=points())=>{
 engine=new NullEngine();scene=new Scene(engine);const state=Object.fromEntries(FOREST_UNIFORMS.map(u=>[u,0])) as unknown as ForestState,verge=new Verge(scene,new TransformNode('root',scene),state);
 verge.setDetail(detail);verge.addTile('a',p,{lon:-123,lat:49.3,seaOffsetM:0} as never,30);for(let i=0;i<80;i++)verge.update(0,60+i*.001);
 return {verge,state,stands:()=>scene!.meshes.filter(m=>m.name==='verge-blades') as Mesh[]};
};

describe('blades of grass by the road',()=>{
 it('stand near the car from Medium up, more of them at every level, and cost Minimum and Low nothing',()=>{
  const drawn=BLADE_LEVELS.map((_,detail)=>{const {verge}=field(detail),n=verge.bladeTriangles;scene!.dispose();engine!.dispose();return n;});
  expect(drawn.slice(0,2)).toEqual([0,0]);for(let i=2;i<drawn.length;i++)expect(drawn[i]!).toBeGreaterThan(drawn[i-1]!);
  // With grass on both sides and all round, of which a picture shows less than half.
  expect(drawn[2]!).toBeLessThan(250_000);expect(drawn[4]!).toBeLessThan(700_000);
 });
 it('have height and stand in the ground, each in its own direction',()=>{
  const {position,blade,indices}=clumpShape();let top=0;for(let i=1;i<position.length;i+=3){expect(position[i]!).toBeGreaterThanOrEqual(0);top=Math.max(top,position[i]!);}
  expect(top).toBeGreaterThan(.9);expect(Math.max(...indices)).toBe(position.length/3-1);
  expect(new Set(Array.from({length:blade.length/20},(_,i)=>blade[i*20+3]!.toFixed(2))).size).toBeGreaterThan(8);
 });
 it('are left to the picture ahead: in a mirror the cards stand up to the road in their place',()=>{
  const {verge,state,stands}=field(5);Object.assign(state,{lean:{x:0,z:0},car:{x:0,y:0,z:0}});expect(stands().every(m=>(m.metadata as {notInMirrors?:boolean}).notInMirrors===true)).toBe(true);
  const cards=scene!.meshes.filter(m=>m.name==='verge-grass');expect(cards.length).toBeGreaterThan(0);expect(cards.some(m=>(m.metadata as {notInMirrors?:boolean}|null)?.notInMirrors)).toBe(false);
  const plugin=(verge.material.pluginManager as unknown as {_plugins:{bindForSubMesh(u:unknown):void;name:string}[]})._plugins.find(p=>'form' in p)!;
  const reach=()=>{let to=-1;plugin.bindForSubMesh({updateFloat4:(name:string,_smooth:number,blades:number)=>{if(name==='treeEdge')to=blades;},setTexture:()=>{}});return to;};
  expect(reach()).toBe(state.bladeReachM);drawingMirror(scene!,true);expect(reach()).toBe(0);drawingMirror(scene!,false);expect(reach()).toBe(BLADE_LEVELS[5]!.reachM);
 });
 it('grow nowhere that a point is missing',()=>{
  // No grass from row 8 to 14 on the right: a driveway there.
  const {stands}=field(4,points((s,r)=>s===1&&r>=8&&r<=14));let right=0;
  for(const mesh of stands()){const m=matrices(mesh);for(let i=0;i<m.length;i+=16){const x=m[i+12]!+mesh.position.x,z=m[i+14]!+mesh.position.z;expect(Number.isFinite(x+z)).toBe(true);if(x>0){right++;expect(z<=7*VERGE_ROW_M+.01||z>=15*VERGE_ROW_M-.01).toBe(true);}}}
  expect(right).toBeGreaterThan(100);
 });
 it('go in the order of the list with distance, so that cutting it short takes none that is seen',()=>{
  expect(bladesAt(0)).toBe(1);expect(bladesAt(.6)).toBeLessThan(.75);expect(bladesAt(1)).toBe(0);
  const {verge,stands}=field(4);for(const mesh of stands()){const own=mesh.getVertexBuffer('treeSpot')!.getData() as Float32Array;for(let i=4;i<own.length;i+=4)expect(own[i]!).toBeGreaterThanOrEqual(own[i-4]!);}
  expect(verge.bladeTriangles).toBeLessThan(verge.clumps*45*.6);
  verge.update(0,900);expect(stands()).toHaveLength(0);expect(verge.clumps).toBe(0);
 });
 it('go when the level goes down and when the tile goes, and turn with the season',()=>{
  const {verge,state,stands}=field(5);expect(state.bladeReachM).toBe(BLADE_LEVELS[5]!.reachM);expect(stands().length).toBeGreaterThan(4);
  verge.setDetail(1);verge.update(0,60);expect(state.bladeReachM).toBe(0);expect(stands()).toHaveLength(0);
  verge.setDetail(3);verge.update(0,60);expect(stands().length).toBeGreaterThan(0);verge.removeTile('a');expect(stands()).toHaveLength(0);
  expect(bladeColour(0,'spring')[1]).toBeGreaterThan(bladeColour(0,'winter')[1]);expect(bladeColour(0,'winter')[3]).toBeGreaterThan(bladeColour(0,'summer')[3]);
 });
 it('grow on no mapped pavement, rail or water',()=>{
  // A flat square of ground with a straight highway up the middle; everything past z = 100 on the right is a parking lot.
  const mesh={positions:new Float32Array([-80,0,0,80,0,0,-80,0,200,80,0,200]),indices:new Uint32Array([0,2,1,1,2,3]),uvs:[]};
  const route={id:'fixture',length:200,undivided:false,sample:(c:number)=>({x:0,y:0,z:c,heading:0,width:7.4,structure:null}),project:(x:number,z:number)=>({distance:Math.abs(x),chainage:z}),hasOppositeCarriageway:()=>false} as never;
  const use={at:(x:number,z:number)=>x>0&&z>100?LAND.parking:LAND.none} as never,options={route,sampler:new SurfaceSampler([mesh] as never,48),anchor:{x:0,y:0,z:0},interval:[0,200]} as never;
  const count=(p:Float32Array,lot:boolean)=>{let n=0;for(let i=0;i<p.length;i+=3)if(!Number.isNaN(p[i]!)&&(p[i]!>0&&p[i+2]!>100)===lot)n++;return n;};
  const free=vergeStrips(options),kept=vergeStrips(options,bareGround(use));
  // A street along the highway: the grass goes up to its edge, not only to the last row before it.
  const edge=(p:Float32Array)=>{let far=0;for(let i=0;i<p.length;i+=3)if(p[i]!>far)far=p[i]!;return far;},own=edge(vergeStrips(options)),street=own-9;
  const beside=edge(vergeStrips(options,x=>x>street));expect(beside).toBeLessThanOrEqual(street);expect(beside).toBeGreaterThan(street-1.4);
  expect(count(free,true)).toBeGreaterThan(50);expect(count(kept,true)).toBe(0);expect(count(kept,false)).toBe(count(free,false));
 });
});

it('keeps grass ahead at 122 m/s even at ten frames per second, within four new stretches a frame',()=>{
 const {verge,stands}=field(5);
 for(let frame=1;frame<=7;frame++){
  const before=new Set(stands()),z=60+frame*12.2;
  verge.update(0,z);
  expect(stands().filter(m=>!before.has(m)).length).toBeLessThanOrEqual(4);
  for(const side of [-1,1]){
   const ahead=stands().filter(m=>m.position.x*side>0).map(m=>m.getBoundingInfo().boundingBox.maximumWorld.z-z);
   expect(Math.max(...ahead)).toBeGreaterThan(40);
  }
 }
});
it('rebases the full blade envelope without recomputing per-instance bounds',()=>{
 const mesh=field(5).stands()[0]!,box=mesh.getBoundingInfo().boundingBox,x=box.minimumWorld.x;
 expect(mesh.doNotSyncBoundingInfo).toBe(true);
 const parent=mesh.parent as TransformNode;
 parent.position.x-=2048;parent.computeWorldMatrix(true);mesh.computeWorldMatrix(true);
 expect(box.minimumWorld.x).toBeCloseTo(x-2048,2);
});

it('keeps live clumps 20 m ahead on both shoulders and the median at 400 km/h and 10 Hz (G16)',()=>{
 const p=points();
 for(let r=0;r<ROWS;r++)for(let c=0;c<VERGE_COLUMNS;c++){
  p[(r*VERGE_COLUMNS+c)*3]-=12;
  p.set([-5-c*.5,0,r*VERGE_ROW_M],((2*ROWS+r)*VERGE_COLUMNS+c)*3);
 }
 const {verge,stands}=field(5,p);
 const coverage=(z:number)=>{
  const count={left:0,right:0,median:0};
  for(const mesh of stands()){
   if(!mesh.isVisible)continue;
   const m=matrices(mesh);
   for(let i=0;i<mesh.thinInstanceCount*16;i+=16){
    if(Math.abs(mesh.position.z+m[i+14]!-z-20)>1)continue;
    const x=mesh.position.x+m[i+12]!;
    count[x>0?'right':x<-15?'left':'median']++;
   }
  }
  return count;
 };
 // Natural bare patches are possible. Compare to the same ground after
 // letting it settle at each stop, including the active thin-instance limit.
 const positions=Array.from({length:10},(_,i)=>60+(i+1)*400/3.6/10);
 const driving=positions.map(z=>{
  const before=new Set(stands());
  verge.update(0,z);
  expect(stands().filter(mesh=>!before.has(mesh)).length).toBeLessThanOrEqual(4);
  return coverage(z);
 });
 for(const side of ['left','right','median'] as const)expect(driving.some(n=>n[side]>0)).toBe(true);
 verge.update(0,900);
 const parked=positions.map(z=>{
  for(let i=0;i<80;i++)verge.update(0,z);
  return coverage(z);
 });
 expect(driving).toEqual(parked);
});
