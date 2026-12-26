import {it,expect,vi,afterEach} from 'vitest';
import {roadBytes} from '../src/world/road-cache';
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
  saved.set([...saved.keys()][0],new Response(new Uint8Array([0,0,0])));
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
