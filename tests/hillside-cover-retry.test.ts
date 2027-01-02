import {expect,it,vi} from 'vitest';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {HillsideLand} from '../src/render/hillside';
import {LAND_COVER} from '../src/render/land-shader';
import {LocalFrame} from '../src/world/geodesy';
import {mountainColumn,mountainRow,mountainTileAt} from '../src/world/mountain-tiles';

/** Actual hillside descriptor/forest handoff with a one-vertex mesh; no GPU or native terrain. */
function fixture(pending=false){
 const origin={lat:49.4,lon:-122.5,height:100};expect(mountainTileAt(Math.floor(mountainColumn(origin.lon))>>8,Math.floor(mountainRow(origin.lat))>>8)).toBeDefined();
 const frame=new LocalFrame(origin),route={frame,length:100,sample:()=>({x:0,z:0,width:8})},buffers=new Map<string,Float32Array>(),mesh={position:{x:0,y:0,z:0},getVerticesData:()=>new Float32Array([0,0,0]),setVerticesData:(key:string,values:Float32Array)=>buffers.set(key,values.slice()),updateVerticesData:vi.fn((key:string,values:Float32Array)=>buffers.set(key,values.slice())),isDisposed:()=>false} as unknown as Mesh;
 let known=false,finish:()=>void=()=>undefined;const gate=new Promise<void>(resolve=>{finish=resolve;});
 const tiles={get:()=>undefined,load:vi.fn(async()=>{if(tiles.load.mock.calls.length===1)return null;if(pending)await gate;known=true;return {}; }),coverAt:()=>known?[0,1,1]:null};
 const cleared=vi.fn(),planted:number[][]=[],forest={add:vi.fn(()=>{planted.push(Array.from(buffers.get(LAND_COVER)!));return cleared;}),dispose:vi.fn()},land=Object.assign(Object.create(HillsideLand.prototype) as object,{route,tiles,forest,retries:new Set(),material:{dispose:vi.fn()},noise:{dispose:vi.fn()}}) as unknown as HillsideLand;
 const started=land.add([mesh],[0,10],'fixture').next();expect(started.done).toBe(true);return {land,tiles,planted,cleared,mesh,finish,release:started.value as ()=>void};
}
it('revisits missing source cover on a retained hillside and replants using the actual recovered woods',async()=>{
 vi.useFakeTimers();const f=fixture();try{await vi.advanceTimersByTimeAsync(0);expect(f.planted).toHaveLength(1);expect(f.planted[0]!.slice(0,3)).toEqual([0,0,0]);
  await vi.advanceTimersByTimeAsync(1500);expect(f.tiles.load).toHaveBeenCalledTimes(2);expect(f.planted).toHaveLength(2);expect(f.planted[1]!.slice(0,3)).toEqual([0,1,1]);expect(f.cleared).toHaveBeenCalledOnce();}
 finally{f.release();vi.useRealTimers();}
});
it('does not start another mountain read after the hillside tile is released',async()=>{
 vi.useFakeTimers();const f=fixture();try{await vi.advanceTimersByTimeAsync(0);f.release();await vi.advanceTimersByTimeAsync(1500);expect(f.tiles.load).toHaveBeenCalledOnce();expect(f.planted).toHaveLength(1);}
 finally{vi.useRealTimers();}
});

it('does not upload or replant when a delayed retry settles after the hillside is disposed',async()=>{
 vi.useFakeTimers();const f=fixture(true);try{await vi.advanceTimersByTimeAsync(1001);expect(f.tiles.load).toHaveBeenCalledTimes(2);expect(f.planted).toHaveLength(1);f.land.dispose();f.finish();await vi.advanceTimersByTimeAsync(0);expect(f.planted).toHaveLength(1);expect(f.mesh.updateVerticesData).toHaveBeenCalledOnce();}
 finally{f.release();f.finish();vi.useRealTimers();}
});
