import { expect,it,vi } from 'vitest';
import { loadFarTile, type FarTileInfo } from '../src/render/far-terrain';
import { sha256 } from '../src/world/route';

it('rejects a same-size corrupt elevation tile and retries the valid source',async()=>{
  const bytes=new Uint8Array(new Int16Array([10,20,30,40]).buffer),bad=bytes.slice();bad[0]^=1;
  const info:FarTileInfo={west:0,south:0,columns:2,rows:2,url:'/test-far-corrupt.bin',sha256:await sha256(bytes.buffer),bytes:bytes.length,maxHeightM:40};
  const fetcher=vi.fn(async()=>new Response(bytes));fetcher.mockResolvedValueOnce(new Response(bad));
  expect(await loadFarTile(info,fetcher)).toBeNull();
  expect(Array.from((await loadFarTile(info,fetcher))!.heights)).toEqual([10,20,30,40]);expect(fetcher).toHaveBeenCalledTimes(2);
});
it('rejects an oversized response at the stream boundary rather than buffering the whole file',async()=>{
  const bytes=new Uint8Array(new Int16Array([10,20,30,40]).buffer);
  const info:FarTileInfo={west:0,south:0,columns:2,rows:2,url:'/test-far-overflow.bin',sha256:await sha256(bytes.buffer),bytes:bytes.length,maxHeightM:40};
  let pulled=0,cancelled=false;
  const response=new Response(new ReadableStream<Uint8Array>({pull(controller){pulled++;controller.enqueue(new Uint8Array(64));if(pulled===10)controller.close();},cancel(){cancelled=true;}}));
  expect(await loadFarTile(info,async()=>response)).toBeNull();expect(cancelled).toBe(true);expect(pulled).toBeLessThan(10);
});
it('gives up a silent distant terrain request and retries instead of caching a promise forever',async()=>{
  const bytes=new Uint8Array(new Int16Array([10,20,30,40]).buffer);
  const info:FarTileInfo={west:0,south:0,columns:2,rows:2,url:'/test-far-silent.bin',sha256:await sha256(bytes.buffer),bytes:bytes.length,maxHeightM:40};
  const fetcher=vi.fn(async()=>new Response(bytes));fetcher.mockImplementationOnce(()=>new Promise<Response>(()=>undefined));
  vi.useFakeTimers();
  try{
    const missing=loadFarTile(info,fetcher);await vi.advanceTimersByTimeAsync(20_100);
    expect(await Promise.race([missing,Promise.resolve('still waiting')])).toBeNull();
  }finally{vi.useRealTimers();}
  expect(Array.from((await loadFarTile(info,fetcher))!.heights)).toEqual([10,20,30,40]);expect(fetcher).toHaveBeenCalledTimes(2);
});
