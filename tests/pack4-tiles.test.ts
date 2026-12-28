import {it,expect} from 'vitest';
import {cacheKey} from '../src/app/tile-workshop-cache';
import {TileTimer} from '../src/app/tile-workshop-timing';
import {owner} from '../src/app/tile-workshop-pool';
it('accumulates repeated phases',()=>{
 let t=0;const timer=new TileTimer(()=>t++);
 timer.mark('read');timer.mark('read');expect(timer.times.read).toBe(2);
});
it('separates route revisions',()=>expect(cacheKey('1',20)).not.toBe(cacheKey('1',30)));
it('distributes neighbouring tiles',()=>expect(owner('t1')).not.toBe(owner('t2')));
import {slices,attach} from '../src/app/tile-workshop-pieces';
import type {WorkshopSurface} from '../src/app/tile-workshop';
it('preserves material partition order on reassembly',()=>{
 const surface:WorkshopSurface={kind:'terrain',anchor:{x:0,y:0,z:0},solid:true,uvs:[],
 mesh:{positions:new Float32Array(),indices:new Uint32Array(),prepared:{cover:{rock:['a','b'].map(key=>({key,positions:[],normals:[],indices:[],colors:[],uvs:[]}))}}}};
 const parts=Array.from(slices(surface.mesh));
 expect(surface.mesh.prepared?.cover?.rock).toHaveLength(0);
 for(const part of parts)attach(surface,part);
 expect(surface.mesh.prepared?.cover?.rock.map(p=>p.key)).toEqual(['a','b']);
});
import {Receiver,BLOCK_BYTES,encodePacket} from '../src/app/tile-workshop-stream';
import {inPass} from '../src/world/land-scatter';
it('reassembles a large mesh with aliased subviews',()=>{
 const base=new Float32Array(BLOCK_BYTES+5),tail=base.subarray(-2);
 tail[0]=7;
 const sender=encodePacket({base,tail}),receiver=new Receiver();
 for(const block of sender.blocks()){
   expect(block.bytes.length).toBeLessThanOrEqual(BLOCK_BYTES);
   receiver.append(block);
 }
 const copy=receiver.finish<{base:Float32Array;tail:Float32Array}>(sender.header);
 expect(copy.tail.buffer).toBe(copy.base.buffer);
 expect(copy.tail[0]).toBe(7);
});
it(' assigns a boundary sample to exactly one pass',()=>{
 for(const d of [0,119.9,120,120.1,800])expect(inPass('near',d)).not.toBe(inPass('far',d));
});
it('invalidates a same-length return tile when the terrain changes',()=>{
 expect(cacheKey('a',10000,undefined,'route/first')).not.toBe(cacheKey('a',10000,undefined,'route/second'));
});
import {LateCards} from '../src/app/tile-workshop-late';
it('replays early far batches and stops delivery when a tile is released',()=>{
 const stream=new LateCards(),keys:string[]=[];
 const part={key:'a/far',positions:new Float32Array(),indices:new Uint16Array(),shape:new Float32Array(),kind:new Uint8Array()};
 stream.push(part);
 const unsubscribe=stream.listen(p=>keys.push(p.key));
 stream.push({...part,key:'b/far'});unsubscribe();stream.push(part);
 expect(keys).toEqual(['a/far','b/far']);
});
import {DistantPass,uploads} from '../src/app/tile-workshop-distance';
it('defers scattering, preserves transform order and rebases the upload tail',()=>{
 let calls=0;
 const work=new DistantPass(()=>{calls++;return [{key:'a',positions:new Float32Array(24),kind:new Uint8Array(32),shape:new Float32Array(32),indices:Uint16Array.of(0,1,2,0,2,3,4,5,6,4,6,7)}];});
 work.transform(p=>p[0]+=2);work.transform(p=>p[0]*=3);
 expect(calls).toBe(0);
 const [part]=work.parts(new AbortController().signal);
 expect(part.positions[0]).toBe(6);
 expect([...uploads(part,1)][1].indices).toEqual(Uint16Array.of(0,1,2,0,2,3));
 const controller=new AbortController();controller.abort();
 expect(()=>[...work.parts(controller.signal)]).toThrow();
 expect(calls).toBe(1);
});
import {forestBands} from '../src/world/land-scatter';
it('visits every far column once across section zero',()=>{
 const columns:number[]=[];
 for(const [lo,hi] of forestBands(-145,288))for(let i=Math.floor(lo/24);i<=hi/24;i++)columns.push(i);
 expect(columns).toEqual(Array.from({length:20},(_,i)=>i-7));
});
