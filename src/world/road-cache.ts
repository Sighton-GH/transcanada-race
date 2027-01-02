import {readBoundedBytes} from './bounded-bytes';
import {sha256} from './route';
import type {NationalTileDescriptor} from './national-data';

type Road=Readonly<Pick<NationalTileDescriptor,'sha256'|'bytes'|'id'>>;
const name='tcr-checked-road-v1';
const url=(road:Road)=>'/__road/'+road.sha256;
/** Browser storage that does not answer must not hold up the road: the network is asked instead. */
const LOOKUP_MS=1500;
/** Larger cache writes on slower storage take longer than a lookup, but are still bounded. */
const WRITE_MS=20_000;
/** The drive never waits for these optional writes, so cap the retained response bodies. */
const DRIVE_WRITES=2,pendingDriveWrites=new Set<string>();
function soon<T>(work:Promise<T>,signal?:AbortSignal,timeout=LOOKUP_MS):Promise<T>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  let cancelled:(()=>void)|undefined;
  const stopped=new Promise<T>((_,reject)=>{
    cancelled=()=>reject(signal?.reason??new Error('Storage operation cancelled'));
    if(signal?.aborted){cancelled();return;}
    signal?.addEventListener('abort',cancelled,{once:true});
    timer=setTimeout(()=>reject(new Error('Storage did not answer')),timeout);
  });
  return Promise.race([work,stopped]).finally(()=>{clearTimeout(timer);if(cancelled)signal?.removeEventListener('abort',cancelled);});
}
function cancelBody(response?:Response):void{void response?.body?.cancel().catch(()=>undefined);}
/** Cache.match cannot be aborted. Dispose of its response if the caller has already left. */
async function cacheHit(cache:Cache,key:string,signal?:AbortSignal){
  let abandoned=false,received:Response|undefined;
  const work=Promise.resolve(cache.match(key)).then(hit=>{received=hit;if(abandoned)cancelBody(hit);return hit;});
  try{const hit=await soon(work,signal);signal?.throwIfAborted();return hit;}
  catch(error){abandoned=true;cancelBody(received);throw error;}
}
/** Bound the actual cache stream as well as the caller's wait. */
async function checkedHit(response:Response,road:Road,signal?:AbortSignal){
  const controller=new AbortController(),cancel=()=>controller.abort(signal?.reason);
  signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
  try{return await soon(checked(response,road,controller.signal),signal);}
  catch(error){controller.abort(error);throw error;}
  finally{signal?.removeEventListener('abort',cancel);}
}
async function checked(response:Response,road:Road,signal?:AbortSignal){
  if(signal?.aborted){cancelBody(response);signal.throwIfAborted();}
  if(!response.ok||!response.body){cancelBody(response);throw new Error(`National package unavailable (${response.status}): ${road.id}`);}
  const data=await readBoundedBytes(response.body,road.bytes,signal);
  if(await sha256(data.buffer)!==road.sha256)throw new Error(`National compressed checksum mismatch: ${road.id}`);
  return data;
}
/** A damaged cache entry must never poison retries. Normal package validation
 * still checks the uncompressed digest and schema on every read. */
export async function roadBytes(road:Road,load:()=>Promise<Response>,signal?:AbortSignal,policy:'none'|'drive'|'download'='none'){
  signal?.throwIfAborted();
  let cache:Cache|undefined;
  if(policy!=='none'){
    try{
      cache=await soon(caches.open(name),signal);
      signal?.throwIfAborted();
      const hit=await cacheHit(cache,url(road),signal);
      if(hit){
        try{return await checkedHit(hit,road,signal);}
        catch{signal?.throwIfAborted();await soon(Promise.resolve(cache.delete(url(road))),signal);}
      }
    }catch{
      signal?.throwIfAborted();
      // One failure is enough: nothing is written to a store that does not answer.
      cache=undefined;
      if(policy==='download')throw Error('Storage unavailable');
    }
  }
  signal?.throwIfAborted();
  const data=await checked(await load(),road,signal);
  signal?.throwIfAborted();
  if(cache){
    const key=url(road);
    // Cache.put itself cannot be aborted; stop waiting and do not count an unconfirmed write.
    if(policy==='download')await soon(cache.put(key,new Response(data)),signal,WRITE_MS);
    else if(pendingDriveWrites.size<DRIVE_WRITES&&!pendingDriveWrites.has(key)){
      pendingDriveWrites.add(key);
      // A stuck store must not accumulate one retained Response per driven tile. Leave these
      // slots occupied until the browser actually settles the writes; road reads still work.
      try{void Promise.resolve(cache.put(key,new Response(data))).catch(()=>undefined).finally(()=>pendingDriveWrites.delete(key));}
      catch{pendingDriveWrites.delete(key);}
    }
  }
  return data;
}
/** Drop obsolete hashes only. An older open tab may fetch its own bytes again. */
export async function pruneRoads(roads:readonly Road[]){
  const keep=new Set(roads.map(url)),cache=await caches.open(name);
  for(const key of await cache.keys())if(!keep.has(new URL(key.url).pathname))await cache.delete(key);
}
