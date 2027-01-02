import { gzipSync } from 'node:zlib';
import { expect,it,vi } from 'vitest';
import { MOUNTAIN_SAMPLES,MountainTiles,type MountainTileInfo } from '../src/world/mountain-tiles';
import { sha256 } from '../src/world/route';
const n=MOUNTAIN_SAMPLES*MOUNTAIN_SAMPLES;
function pack(cover:number,extra=0){const raw=new Uint8Array(n*3+extra);raw.fill(cover,n*2);return Uint8Array.from(gzipSync(raw));}
async function infoFor(bytes:Uint8Array<ArrayBuffer>):Promise<MountainTileInfo>{return [1,2,(await sha256(bytes.buffer)).slice(0,12),bytes.length,0];}

it('rejects a valid but wrong same-size mountain tile and retries the correct hash',async()=>{
  const correct=pack(0),wrong=pack(1),info=await infoFor(correct);
  expect(wrong.length).toBe(correct.length);
  const fetcher=vi.fn(async()=>new Response(correct));fetcher.mockResolvedValueOnce(new Response(wrong));
  const tiles=new MountainTiles(fetcher);
  expect(await tiles.load(info)).toBeNull();
  expect((await tiles.load(info))?.cover[0]).toBe(0);expect(fetcher).toHaveBeenCalledTimes(2);
});
it('cancels an oversized packed response before buffering all chunks',async()=>{
  const info=await infoFor(pack(0));let pulled=0,cancelled=false;
  const response=new Response(new ReadableStream<Uint8Array>({pull(c){pulled++;c.enqueue(new Uint8Array(info[3]+1));if(pulled===10)c.close();},cancel(){cancelled=true;}}));
  expect(await new MountainTiles(async()=>response).load(info)).toBeNull();expect(cancelled).toBe(true);expect(pulled).toBeLessThan(10);
});
it('rejects a correctly named gzip tile whose decoded size is not exact',async()=>{
  const bytes=pack(0,1),info=await infoFor(bytes);expect(await new MountainTiles(async()=>new Response(bytes)).load(info)).toBeNull();
});
it('releases a silent mountain request so a later demand can retry',async()=>{
  const bytes=pack(0),info=await infoFor(bytes),fetcher=vi.fn(async()=>new Response(bytes));fetcher.mockImplementationOnce(()=>new Promise<Response>(()=>undefined));
  const tiles=new MountainTiles(fetcher);
  vi.useFakeTimers();
  try{const missing=tiles.load(info);await vi.advanceTimersByTimeAsync(20_100);expect(await Promise.race([missing,Promise.resolve('still waiting')])).toBeNull();}
  finally{vi.useRealTimers();}
  expect((await tiles.load(info))?.cover[0]).toBe(0);expect(fetcher).toHaveBeenCalledTimes(2);
});
it('does not fetch unusable gzip mountain packages on browsers without decompression support',async()=>{
 const bytes=pack(0),info=await infoFor(bytes),fetcher=vi.fn(async()=>new Response(bytes)),tiles=new MountainTiles(fetcher);
 vi.stubGlobal('DecompressionStream',undefined);
 try{expect(await tiles.load(info)).toBeNull();expect(await tiles.load(info)).toBeNull();expect(fetcher).not.toHaveBeenCalled();}
 finally{vi.unstubAllGlobals();}
 expect((await tiles.load(info))?.cover[0]).toBe(0);expect(fetcher).toHaveBeenCalledOnce();
});
it('cancels an unavailable mountain response without waiting on its error body before retrying the indexed source',async()=>{
 const bytes=pack(0),info=await infoFor(bytes),cancel=vi.fn(()=>new Promise<void>(()=>undefined)),response=new Response(new ReadableStream({cancel}),{status:503}),fetcher=vi.fn(async()=>new Response(bytes));fetcher.mockResolvedValueOnce(response);const tiles=new MountainTiles(fetcher);
 expect(await tiles.load(info)).toBeNull();expect(cancel).toHaveBeenCalledOnce();expect((await tiles.load(info))?.cover[0]).toBe(0);expect(fetcher).toHaveBeenCalledTimes(2);
});
