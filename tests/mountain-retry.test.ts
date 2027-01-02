import {afterEach,expect,it,vi} from 'vitest';
import {Mountains} from '../src/render/mountains';
import {MOUNTAIN_TILES} from '../src/render/generated/mountain-tiles';
import {mountainLat,mountainLon,type MountainTile} from '../src/world/mountain-tiles';

const info=MOUNTAIN_TILES[0]!;
const focus={x:0,z:0},frame={toGlobal:()=>({lat:mountainLat(info[1]*256+128),lon:mountainLon(info[0]*256+128),height:0})};
const tile:MountainTile={x:info[0],y:info[1],heights:new Uint16Array(),cover:new Uint8Array()};
function fixture(load:()=>Promise<MountainTile|null>){
 const route={frame};
 let available=false;
 const tiles={get:()=>available?tile:undefined,load:vi.fn(async()=>{const result=await load();if(result)available=true;return result;})};
 const m=Object.assign(Object.create(Mountains.prototype) as object,{
  route,tiles,frame,built:new Map(),job:null,queue:[],shown:new Set(),pick:null,near:null,offsets:[],waiting:0,enabled:true,roots:[],wantedKeys:new Set(),crossings:new Map(),reachM:100,retryAt:Infinity,retryDelay:15000,
 }) as unknown as Mountains;
 return {m,tiles,tile,queue:()=> (m as unknown as {queue:unknown[]}).queue};
}
const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
afterEach(()=>vi.restoreAllMocks());
it('retries a missing mountain at a stationary viewpoint with bounded backoff',async()=>{
 let now=0;vi.spyOn(performance,'now').mockImplementation(()=>now);
 let attempt=0;const h=fixture(async()=>++attempt===3?tile:null);
 h.m.update(1,focus,0);await settle();expect(h.tiles.load).toHaveBeenCalledTimes(1);
 now=14999;h.m.update(1,focus,0);expect(h.tiles.load).toHaveBeenCalledTimes(1);
 now=15000;h.m.update(1,focus,0);await settle();expect(h.tiles.load).toHaveBeenCalledTimes(2);
 now=44999;h.m.update(1,focus,0);expect(h.tiles.load).toHaveBeenCalledTimes(2);
 now=45000;h.m.update(1,focus,0);await settle();expect(h.tiles.load).toHaveBeenCalledTimes(3);
 expect(h.queue().length).toBeGreaterThan(0);
 now=240000;h.m.update(1,focus,0);expect(h.tiles.load).toHaveBeenCalledTimes(3);
});
it('does not let a previous viewpoint completion clear the current pending mountain request',async()=>{
 let now=0;vi.spyOn(performance,'now').mockImplementation(()=>now);
 const resolves:Array<(t:MountainTile|null)=>void>=[];
 const h=fixture(()=>new Promise(resolve=>resolves.push(resolve)));
 h.m.update(1,focus,0);h.m.update(1,{x:400,z:0},0);expect(resolves).toHaveLength(2);
 resolves[1]!(null);await settle();expect(h.m.ready).toBe(true);
 now=15000;h.m.update(1,{x:400,z:0},0);expect(resolves).toHaveLength(3);
 resolves[0]!(null);await settle();expect(h.m.ready).toBe(false);
 resolves[2]!(h.tile);await settle();expect(h.queue().length).toBeGreaterThan(0);
});
