import {describe,expect,it} from 'vitest';
import {LocalFrame} from '../src/world/geodesy';
import {WorldRoute} from '../src/world/route';
import {OsmRoadside,type OsmRoadsideData} from '../src/world/osm-roadside';
import {adjacentBuildingMasks,nearBuilding,placeTileBuildings,type BuildingDrop,type TileBuildingOptions} from '../src/world/roadside-buildings';
import type {SurfaceSampler} from '../src/world/surface-sampler';
const origin={lat:49,lon:-123,height:0},frame=new LocalFrame(origin);
const route=new WorldRoute({schemaVersion:1,id:'building-seam-fixture',title:'Boundary fixture',fullRouteComplete:false,elevationStatus:'fixture',sourceIds:['fixture'],origin,points:Array.from({length:21},(_,i)=>({...frame.toGlobal({x:0,y:0,z:i*100}),chainage:i*100,width:8,sourceId:'fixture'}))});
const height=(x:number,z:number)=>3+.1*(z-1000)+.01*x;
const sample=(allow:(x:number,z:number)=>boolean)=>( {sample:(x:number,z:number)=>allow(x,z)?{height:height(x,z)}:undefined} as unknown as SurfaceSampler );
function run({at=998,low=995,high=1004,x=50,allow=(_x:number,z:number)=>z<=1000,seams=true}:{at?:number;low?:number;high?:number;x?:number;allow?:(x:number,z:number)=>boolean;seams?:boolean}={}){
 const ring=[[x-5,low],[x+5,low],[x+5,high],[x-5,high]].flatMap(([x,z])=>{const p=frame.toGlobal({x:x!,z:z!,y:0});return [p.lon,p.lat];});
 const data:OsmRoadsideData={schema:'tcr-osm-roadside/1',routeId:route.id,attribution:'fixture',licence:'fixture',sources:[],osmBase:null,water:{rowStepM:1,lateralStepM:1,rows:[]},buildings:[['seam-house',at,6,ring,'house/residential/']]};
 const drops:Partial<Record<BuildingDrop,number>>={},options:TileBuildingOptions={route,osm:new OsmRoadside(data),sampler:sample(allow),anchor:{x:0,y:0,z:0},interval:[0,1000],drops,...(seams?{seamGround:{boundaries:[1000]}}:{})};
 return {buildings:placeTileBuildings(options),drops};
}
describe('mapped buildings whose footprint crosses a terrain tile seam',()=>{
 it('keeps the full footprint, roof and floor with a conservatively deeper base',()=>{
  const reference=run({allow:()=>true}).buildings[0]!,edge=run().buildings[0]!;
  expect(edge).toBeDefined();expect(edge.ring).toEqual(reference.ring);expect(edge.shape).toEqual(reference.shape);
  expect(edge.topY).toBeCloseTo(reference.topY,2);expect(edge.floorY).toBeCloseTo(reference.floorY!,2);
  expect(edge.baseY).toBeLessThan(reference.baseY-.5);
  expect(run().buildings).toEqual([edge]); // no neighbouring tile cache or load-order dependence
 });
 it('does not invent ground where the whole footprint or an off-seam part is absent',()=>{
  expect(run({allow:()=>false}).drops['no-ground']).toBe(1);
  expect(run({at:500,low:495,high:504,allow:(_x,z)=>z<=500}).drops['no-ground']).toBe(1);
  expect(run({seams:false}).drops['no-ground']).toBe(1);
  expect(run({low:995,high:1025}).drops['no-ground']).toBe(1);
 });
 it('does not bypass real highway clearance when completing a footprint at the seam',()=>{
  const got=run({x:9});expect(got.buildings).toHaveLength(0);expect(got.drops.pavement).toBe(1);
 });
});


it('reserves an actual neighbouring footprint for trees and fallback geometry but emits nothing on the nonowner tile',()=>{
 const source=[[45,995],[55,995],[55,1004],[45,1004]].flatMap(([x,z])=>{const p=frame.toGlobal({x:x!,z:z!,y:0});return [p.lon,p.lat];});
 const osm=new OsmRoadside({schema:'tcr-osm-roadside/1',routeId:route.id,attribution:'fixture',licence:'fixture',sources:[],osmBase:null,water:{rowStepM:1,lateralStepM:1,rows:[]},buildings:[['neighbor',998,6,source,'house/residential/']]});
 const anchor={x:0,y:0,z:0},interval=[1000,2000] as const;
 const masks=adjacentBuildingMasks(route,osm,{sampleHeight:(x,z)=>z>=1000?height(x,z):undefined},anchor,interval,[1000]);
 expect(masks).toHaveLength(1);expect(masks[0]!.id).toBe('neighbor');
 expect(nearBuilding(masks,50,1002,0)).toBe(true);expect(nearBuilding(masks,70,1002,0)).toBe(false);
 expect(adjacentBuildingMasks(route,osm,{sampleHeight:()=>undefined},anchor,interval,[1000])).toEqual([]);
 expect(placeTileBuildings({route,osm,sampler:sample((_x,z)=>z>=1000),anchor,interval,seamGround:{boundaries:[1000]}})).toEqual([]);
});
