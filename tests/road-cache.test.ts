import {it,expect,vi,afterEach} from 'vitest';
import {pruneRoads,roadBytes} from '../src/world/road-cache';
import {sha256} from '../src/world/route';
import {roadChoices} from '../src/ui/road-download';
import type {NationalTileDescriptor} from '../src/world/national-data';

afterEach(()=>vi.unstubAllGlobals());
it('reuses verified bytes offline and repairs a damaged cache from the network',async()=>{
  const data=new Uint8Array([4,2,7]),tile={id:'west',bytes:3,sha256:await sha256(data.buffer)};
  const saved=new Map<string,Response>();
  const cache={match:(k:string)=>saved.get(k)?.clone(),put:(k:string,r:Response)=>saved.set(k,r),delete:(k:string)=>saved.delete(k)};
  vi.stubGlobal('caches',{open:async()=>cache});
  const load=vi.fn(async()=>new Response(data));
  await roadBytes(tile,load,undefined,'download');
  expect(await roadBytes(tile,load,undefined,'drive')).toEqual(data);
  expect(load).toHaveBeenCalledTimes(1);
  saved.set([...saved.keys()][0]!,new Response(new Uint8Array([0,0,0])));
  await roadBytes(tile,load,undefined,'download');
  expect(load).toHaveBeenCalledTimes(2);
  await expect(roadBytes({...tile,sha256:'0'.repeat(64)},load,undefined,'drive')).rejects.toThrow('checksum');
  expect(saved.size).toBe(1);
  vi.stubGlobal('caches',{open:async()=>{throw Error('quota');}});
  expect(await roadBytes(tile,load,undefined,'drive')).toEqual(data);
  await expect(roadBytes(tile,load,undefined,'download')).rejects.toThrow('Storage');
});
it('includes straddling packages on either side of the chosen section',()=>{
  const tiles=[{startChainage:0,endChainage:51000},{startChainage:51000,endChainage:55000}] as NationalTileDescriptor[];
  expect([...roadChoices(tiles).values()]).toEqual([tiles,[tiles[0]],tiles]);
});
it('takes the road from the network when storage never answers, is full or refuses, and never keeps a wrong file',async()=>{
  const data=new Uint8Array([9,1]),tile={id:'slow',bytes:2,sha256:await sha256(data.buffer)},load=vi.fn(async()=>new Response(data));
  vi.useFakeTimers();
  try{
    vi.stubGlobal('caches',{open:()=>new Promise(()=>undefined)});
    const waiting=roadBytes(tile,load,undefined,'drive');await vi.advanceTimersByTimeAsync(1600);expect(await waiting).toEqual(data);
  }finally{vi.useRealTimers();}
  const put=vi.fn(async()=>{throw new DOMException('full','QuotaExceededError');});
  vi.stubGlobal('caches',{open:async()=>({match:async()=>undefined,put,delete:async()=>true})});
  expect(await roadBytes(tile,load,undefined,'drive')).toEqual(data);expect(put).toHaveBeenCalledTimes(1);
  await expect(roadBytes(tile,async()=>new Response(new Uint8Array([9,2])),undefined,'drive')).rejects.toThrow('checksum');expect(put).toHaveBeenCalledTimes(1);
});
it('drops the files of an older release and keeps those of this one',async()=>{
  const stored=new Set(['/__road/old','/__road/new']);
  vi.stubGlobal('caches',{open:async()=>({keys:async()=>[...stored].map(path=>({url:'https://game.test'+path})),delete:async(key:{url:string})=>stored.delete(new URL(key.url).pathname)})});
  await pruneRoads([{id:'n',bytes:1,sha256:'new'}]);expect([...stored]).toEqual(['/__road/new']);
});
it.each(['cancel','deadline'] as const)('an explicit download has a bounded wait for a storage write: %s',async failure=>{
  const data=new Uint8Array([4,2,7]),tile={id:'hung-write',bytes:3,sha256:await sha256(data.buffer)};
  const controller=new AbortController();let started!:()=>void;
  const writing=new Promise<void>(resolve=>{started=resolve;});
  const put=vi.fn(()=>{started();return new Promise<void>(()=>undefined);});
  vi.stubGlobal('caches',{open:async()=>({match:async()=>undefined,put,delete:async()=>true})});
  vi.useFakeTimers();
  try{
    const outcome=roadBytes(tile,async()=>new Response(data),controller.signal,'download').then(()=> 'succeeded',error=>error instanceof Error?error.message:String(error));
    await writing;
    if(failure==='cancel')controller.abort(new Error('Cancelled by driver'));
    else await vi.advanceTimersByTimeAsync(20_100);
    // Do not hang the regression itself if the storage operation never returns.
    const observed=await Promise.race([outcome,Promise.resolve('still waiting')]);
    // Allow promise cleanup and catch/finally propagation before checking the bounded result.
    if(observed==='still waiting')await vi.advanceTimersByTimeAsync(1);
    expect(await Promise.race([outcome,Promise.resolve('still waiting')])).toMatch(failure==='cancel'?/Cancelled by driver/:/Storage did not answer/);
    expect(put).toHaveBeenCalledTimes(1);
  }finally{vi.useRealTimers();}
});
it('limits pending best-effort drive cache writes instead of retaining each road response forever',async()=>{
  const pending:(()=>void)[]=[];
  const put=vi.fn(()=>new Promise<void>(resolve=>pending.push(resolve)));
  const cache={match:async()=>undefined,put,delete:async()=>true};
  vi.stubGlobal('caches',{open:async()=>cache});
  try{
    const groups=await Promise.all([1,2,3,4,5].map(async n=>{const data=new Uint8Array([n]);return {data,tile:{id:'road'+n,bytes:1,sha256:await sha256(data.buffer)}};}));
    for(const group of groups)expect(await roadBytes(group.tile,async()=>new Response(group.data),undefined,'drive')).toEqual(group.data);
    // The network is still usable, even if storage never answers.
    expect(put).toHaveBeenCalledTimes(2);
    pending.splice(0).forEach(resolve=>resolve());await new Promise(resolve=>setTimeout(resolve,0));
    expect(await roadBytes(groups[4]!.tile,async()=>new Response(groups[4]!.data),undefined,'drive')).toEqual(groups[4]!.data);
    expect(put).toHaveBeenCalledTimes(3);
    // Another demand for the same hash while its write is pending must not allocate another response.
    await roadBytes(groups[4]!.tile,async()=>new Response(groups[4]!.data),undefined,'drive');expect(put).toHaveBeenCalledTimes(3);
  }finally{pending.splice(0).forEach(resolve=>resolve());await new Promise(resolve=>setTimeout(resolve,0));}
});

it.each(['open','match','delete'] as const)('cancel releases a stuck storage %s without waiting for its lookup deadline',async where=>{
  const data=new Uint8Array([7]),tile={id:'cancel-lookup',bytes:1,sha256:await sha256(data.buffer)},load=vi.fn(async()=>new Response(data));
  const reached=vi.fn(),hang=()=>{reached();return new Promise<never>(()=>undefined);};
  const cache={match:()=>where==='match'?hang():Promise.resolve(where==='delete'?new Response(null,{status:404}):undefined),delete:()=>where==='delete'?hang():Promise.resolve(true)};
  vi.stubGlobal('caches',{open:()=>where==='open'?hang():Promise.resolve(cache)});
  const controller=new AbortController();vi.useFakeTimers();
  const result=roadBytes(tile,load,controller.signal,'download').then(()=> 'resolved',error=>(error as Error).message);
  try{
    await vi.waitFor(()=>expect(reached).toHaveBeenCalledOnce());
    controller.abort(new Error('Cancelled by driver'));
    await vi.advanceTimersByTimeAsync(0);
    expect(await Promise.race([result,Promise.resolve('still waiting')])).toBe('Cancelled by driver');
    expect(load).not.toHaveBeenCalled();
  }finally{controller.abort();await vi.advanceTimersByTimeAsync(1600);await result;vi.useRealTimers();}
});

it('does not open storage for a road request that was cancelled before it began',async()=>{
  const data=new Uint8Array([7]),tile={id:'cancel-before-open',bytes:1,sha256:await sha256(data.buffer)};
  const open=vi.fn(async()=>({match:async()=>undefined,put:async()=>undefined}));vi.stubGlobal('caches',{open});
  const controller=new AbortController();controller.abort(new Error('Cancelled by driver'));
  await expect(roadBytes(tile,async()=>new Response(data),controller.signal,'download')).rejects.toThrow('Cancelled by driver');
  expect(open).not.toHaveBeenCalled();
});
it('cancels a stalled verified cache body before using the healthy network fallback',async()=>{
 const data=new Uint8Array([7,2]),tile={id:'stalled-cache-body',bytes:2,sha256:await sha256(data.buffer)},cancel=vi.fn(),cached=new Response(new ReadableStream({pull:()=>new Promise(()=>undefined),cancel})),remove=vi.fn(async()=>true),load=vi.fn(async()=>new Response(data));
 vi.stubGlobal('caches',{open:async()=>({match:async()=>cached,delete:remove,put:vi.fn()})});vi.useFakeTimers();
 try{const read=roadBytes(tile,load,undefined,'drive');await vi.advanceTimersByTimeAsync(1600);expect(await read).toEqual(data);expect(cancel).toHaveBeenCalledOnce();expect(remove).toHaveBeenCalledOnce();expect(load).toHaveBeenCalledOnce();}
 finally{vi.useRealTimers();}
});
it('releases a cache response that arrives after a stale lookup has already fallen back to the network',async()=>{
 const data=new Uint8Array([2,7]),tile={id:'late-cache-body',bytes:2,sha256:await sha256(data.buffer)},cancel=vi.fn(),cached=new Response(new ReadableStream({cancel}));let arrive:(response:Response)=>void=()=>undefined;
 const hit=new Promise<Response>(resolve=>{arrive=resolve;});vi.stubGlobal('caches',{open:async()=>({match:()=>hit,put:vi.fn()})});vi.useFakeTimers();
 try{const read=roadBytes(tile,async()=>new Response(data),undefined,'drive');await vi.advanceTimersByTimeAsync(1600);expect(await read).toEqual(data);arrive(cached);await Promise.resolve();await Promise.resolve();expect(cancel).toHaveBeenCalledOnce();}
 finally{arrive(cached);vi.useRealTimers();}
});
it('releases unavailable road response bodies without waiting for the body cancellation to finish',async()=>{
 const tile={id:'unavailable',bytes:1,sha256:'0'.repeat(64)},cancel=vi.fn(()=>new Promise<void>(()=>undefined)),response=new Response(new ReadableStream({cancel}),{status:503});
 await expect(roadBytes(tile,async()=>response)).rejects.toThrow('National package unavailable (503)');expect(cancel).toHaveBeenCalledOnce();
});
it('does not retain a response body that arrives after its road load was cancelled',async()=>{
 const tile={id:'cancelled-body',bytes:1,sha256:'0'.repeat(64)},cancel=vi.fn(),response=new Response(new ReadableStream({cancel})),controller=new AbortController();let arrive:(response:Response)=>void=()=>undefined;
 const read=roadBytes(tile,()=>new Promise(resolve=>{arrive=resolve;}),controller.signal);controller.abort();arrive(response);await expect(read).rejects.toMatchObject({name:'AbortError'});expect(cancel).toHaveBeenCalledOnce();
});
it('cancels an active cache body with its driver and does not start a replacement network load',async()=>{
 const controller=new AbortController(),tile={id:'stop-cache-read',bytes:1,sha256:'0'.repeat(64)},cancel=vi.fn(),hit=new Response(new ReadableStream({pull:()=>new Promise(()=>undefined),cancel})),load=vi.fn();
 vi.stubGlobal('caches',{open:async()=>({match:async()=>hit})});const read=roadBytes(tile,load,controller.signal,'download');void read.catch(()=>undefined);
 await vi.waitFor(()=>expect(hit.body!.locked).toBe(true));controller.abort(new Error('Driver cancelled'));await expect(read).rejects.toThrow('Driver cancelled');expect(cancel).toHaveBeenCalledOnce();expect(load).not.toHaveBeenCalled();
});
