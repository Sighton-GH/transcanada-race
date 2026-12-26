import {readBoundedBytes} from './bounded-bytes';
import {sha256} from './route';
import type {NationalTileDescriptor} from './national-data';

type Road=Readonly<Pick<NationalTileDescriptor,'sha256'|'bytes'|'id'>>;
const name='tcr-checked-road-v1';
const url=(road:Road)=>'/__road/'+road.sha256;
async function checked(response:Response,road:Road,signal?:AbortSignal){
  if(!response.ok||!response.body)throw new Error(`National package unavailable (${response.status}): ${road.id}`);
  const data=await readBoundedBytes(response.body,road.bytes,signal);
  if(await sha256(data.buffer)!==road.sha256)throw new Error(`National compressed checksum mismatch: ${road.id}`);
  return data;
}
/** A damaged cache entry must never poison retries. Normal package validation
 * still checks the uncompressed digest and schema on every read. */
export async function roadBytes(road:Road,load:()=>Promise<Response>,signal?:AbortSignal,policy:'none'|'drive'|'download'='none'){
  let cache:Cache|undefined;
  if(policy!=='none'){
    try{
      cache=await caches.open(name);
      const hit=await cache.match(url(road));
      if(hit){
        try{return await checked(hit,road,signal);}
        catch{signal?.throwIfAborted();await cache.delete(url(road));}
      }
    }catch{
      signal?.throwIfAborted();
      if(policy==='download')throw Error('Storage unavailable');
    }
  }
  signal?.throwIfAborted();
  const data=await checked(await load(),road,signal);
  signal?.throwIfAborted();
  if(cache){
    const write=cache.put(url(road),new Response(data));
    if(policy==='download')await write;
    else void write.catch(()=>undefined);
  }
  return data;
}
/** Drop obsolete hashes only. An older open tab may fetch its own bytes again. */
export async function pruneRoads(roads:readonly Road[]){
  const keep=new Set(roads.map(url)),cache=await caches.open(name);
  for(const key of await cache.keys())if(!keep.has(new URL(key.url).pathname))await cache.delete(key);
}
