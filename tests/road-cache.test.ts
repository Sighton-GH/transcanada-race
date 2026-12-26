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
