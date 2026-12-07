import {describe,it,expect} from 'vitest';
import {RouteTileManager,validateTileManifest} from '../src/world/tiles';
import type {RouteTileManifest} from '../src/world/tiles';
import {sha256} from '../src/world/route';
import {geodesicDistance} from '../src/world/geodesy';
async function setup(brokenSeam=false){
 const origin={lat:49,lon:-123,height:100};
 const points=Array.from({length:31},(_,i)=>({...origin,lon:origin.lon+i*.0001,chainage:0,width:8,sourceId:'synthetic-test-only'}));
 for(let i=1;i<points.length;i++)points[i]!.chainage=points[i-1]!.chainage+geodesicDistance(points[i-1]!,points[i]!);
 const data=new Map<string,ArrayBuffer>();const tiles=[];
 for(let t=0;t<3;t++){
  const subset=structuredClone(points.slice(t*10,t*10+11));
  if(brokenSeam&&t===1)for(const p of subset)p.height+=10;
  const bytes=new TextEncoder().encode(JSON.stringify({schemaVersion:1,id:`tile-${t}`,title:'Synthetic streaming fixture',fullRouteComplete:false,elevationStatus:'synthetic',sourceIds:['synthetic'],origin,points:subset})).buffer;
  const url=`/world/tile-${t}.json`;data.set(url,bytes);tiles.push({id:`tile-${t}`,url,sha256:await sha256(bytes),bytes:bytes.byteLength,start:points[t*10]!.chainage,end:points[t*10+10]!.chainage});
 }
 const manifest:RouteTileManifest={schemaVersion:1,id:'synthetic',fullRouteComplete:false,totalLength:points[30]!.chainage,origin,tiles};
 const fetcher=(async(url:RequestInfo|URL)=>new Response(data.get(String(url)))) as typeof fetch;
 return {manifest,fetcher};
}
describe('G03/G22 bounded source tile streaming',()=>{
 it('separates decoded route from installed collision readiness',async()=>{
  const {manifest,fetcher}=await setup();const manager=new RouteTileManager(manifest,fetcher);
  expect(manager.canAdvance(0,0)).toBe(false);
  const added=await manager.prepare(0,0);expect(added.length).toBeGreaterThan(1);
  expect(manager.canAdvance(0,0)).toBe(false);
  for(const id of added)manager.markCollisionReady(id);
  expect(manager.canAdvance(0,0)).toBe(true);
  expect(manager.sample(50).chainage).toBe(50);
  expect(manager.canAdvance(manifest.totalLength+1,10)).toBe(false);
  expect(()=>manager.sample(manifest.totalLength+1)).toThrow(/Outside/);
  manager.clear();expect(manager.loadedTileCount).toBe(0);expect(manager.canAdvance(0,0)).toBe(false);
 });
 it('rejects a missing canonical segment before loading',async()=>{
  const {manifest}=await setup();manifest.tiles.splice(1,1);expect(()=>validateTileManifest(manifest)).toThrow(/Gap/);
 });
 it('rejects a vertical seam even when both tile checksums are individually correct',async()=>{
  const {manifest,fetcher}=await setup(true);const manager=new RouteTileManager(manifest,fetcher);
  await expect(manager.prepare(0,0)).rejects.toThrow(/seam/);expect(manager.canAdvance(0,0)).toBe(false);
 });
 it('never marks absent physics as ready',async()=>{
  const {manifest,fetcher}=await setup();const manager=new RouteTileManager(manifest,fetcher);
  expect(()=>manager.markCollisionReady('tile-0')).toThrow(/unloaded/);
 });
});
