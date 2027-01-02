import {expect,it,vi} from 'vitest';
import {TileWorkshop,type WorkshopPort,type WorkshopReply,type WorkshopRequest} from '../src/app/tile-workshop';
import {TileWorkshopHost} from '../src/app/tile-workshop-host';

/** Real client/host protocol, no terrain, native physics or GPU. */
function fixture(cancelled=false,actualOpening=false){
 const read=vi.fn(async(descriptor:{id:string},signal:AbortSignal)=>{
  if(descriptor.id==='neighbor'){
   if(!cancelled)throw new Error('Neighbor terrain unavailable (503)');
   return new Promise<never>((_,reject)=>{signal.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError')),{once:true});});
  }
  return {id:descriptor.id};
 });
 const dispose=vi.fn(),prepare=vi.fn(async(tile:{id:string})=>({commit:()=>({tileId:tile.id,dispose}),discard:vi.fn()}));
 const parts={descriptors:new Map(['neighbor','next'].map(id=>[id,{id}])),readTile:read,installer:{prepare},frame:{}};
 const send=vi.fn((reply:WorkshopReply)=>port.onmessage?.({data:reply} as MessageEvent<WorkshopReply>)),host=new TileWorkshopHost(send),terminate=vi.fn();
 if(actualOpening)Reflect.set(host,'open',async()=>parts);
 const port:WorkshopPort={onmessage:null,onerror:null,terminate,postMessage(message:WorkshopRequest){if(message.type==='open'&&!actualOpening){Reflect.set(host,'opened',Promise.resolve(parts));queueMicrotask(()=>send({type:'ready'}));}else host.receive(message);}};
 const client=new TileWorkshop(port,1000);return {client,host,send,read,prepare,terminate,dispose};
}
it('retires the worker if a required standing neighbor cannot be prepared and keeps the next tile on the page',async()=>{
 const f=fixture(),signal=new AbortController();
 try{await vi.waitFor(()=>expect(f.client.ready).toBe(true));f.client.stand('neighbor');const next=f.client.prepare('next',signal.signal);
  await expect(next).resolves.toBeNull();expect(f.terminate).toHaveBeenCalledOnce();expect(f.client.ready).toBe(false);expect(f.send).toHaveBeenCalledWith(expect.objectContaining({type:'broken',message:expect.stringContaining('Neighbor terrain unavailable')}),[]);
  await (Reflect.get(f.host,'queue') as Promise<unknown>);expect(f.prepare).not.toHaveBeenCalled();}
 finally{signal.abort();f.client.dispose();}
});
it('does not disable the worker when the page deliberately leaves a standing tile before its load finishes',async()=>{
 const f=fixture(true),signal=new AbortController();
 try{await vi.waitFor(()=>expect(f.client.ready).toBe(true));f.client.stand('neighbor');await vi.waitFor(()=>expect(f.read).toHaveBeenCalledOnce());f.client.leave('neighbor');const next=await f.client.prepare('next',signal.signal);
  expect(next).not.toBeNull();expect(f.client.ready).toBe(true);expect(f.terminate).not.toHaveBeenCalled();expect(f.prepare).toHaveBeenCalledOnce();next?.release();expect(f.dispose).toHaveBeenCalledOnce();}
 finally{signal.abort();f.client.dispose();}
});

it('cannot announce opening readiness before its page-installed standing neighborhood is complete',async()=>{
 const f=fixture(false,true);
 try{f.client.stand('neighbor');await vi.waitFor(()=>expect(f.terminate).toHaveBeenCalledOnce());expect(f.client.ready).toBe(false);expect(f.send.mock.calls.some(([reply])=>reply.type==='ready')).toBe(false);expect(f.prepare).not.toHaveBeenCalled();}
 finally{f.client.dispose();}
});
