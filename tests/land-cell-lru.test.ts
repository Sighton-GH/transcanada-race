import { expect, it, vi } from 'vitest';
import { LandCells } from '../src/world/land-cells';
import { OpenCell } from '../src/world/land-map';

it('does not evict a newer read when an older evicted read eventually fails', async () => {
  const opened = new OpenCell({ schema: 'tcr-land-cell/1', i: 0, j: 0, region: 'north-shore', land: [], streets: [], rails: [], rivers: [], power: [], buildings: [], things: [] });
  const cells = new LandCells('fixture', vi.fn());
  const internal = cells as unknown as { cell(key:string):Promise<OpenCell|null>; read(key:string):Promise<OpenCell> };
  let failOld!: (reason:Error)=>void, finishNew!: (value:OpenCell)=>void, reads = 0;
  internal.read = async key => {
    if (key !== 'old') return opened;
    reads++;
    if (reads === 1) return new Promise<OpenCell>((_,reject)=>{ failOld=reject; });
    if (reads === 2) return new Promise<OpenCell>(resolve=>{ finishNew=resolve; });
    return opened;
  };
  const warn = vi.spyOn(console,'warn').mockImplementation(()=>{});
  try {
    const old = internal.cell('old');
    for (let i=0;i<16;i++) await internal.cell('new-'+i);
    const replacement = internal.cell('old');
    failOld(new Error('transient read failure'));
    expect(await old).toBeNull();
    expect(internal.cell('old')).toBe(replacement);
    finishNew(opened);expect(await replacement).toBe(opened);
    expect(reads).toBe(2);
  } finally { warn.mockRestore(); }
});

import { SquarePainter } from '../src/world/land-painting';
import { LAND_CELLS } from '../src/world/generated/land-cells';
import { RACE_SECTIONS } from '../src/race/legs';
import { raceWorldFetch } from './support/race-world-fetch';

it('distinguishes an unavailable indexed ground cell from genuinely blank unmapped land',async()=>{
 const key=Object.keys(LAND_CELLS[RACE_SECTIONS[0]!.leg.routeId]!)[0]!;
 const [i,j]=key.split(',').map(Number);
 const fetcher=raceWorldFetch();let calls=0;
 const painter=new SquarePainter(async (input,init)=>++calls===1?new Response(null,{status:503}):fetcher(input,init));
 const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
 try{
  const request={id:1,section:1,size:1,i:i!*4+1,j:j!*4+1,px:'small',season:'summer'} as const;
  expect(await painter.paint(request)).toEqual({id:1,levels:null,retry:true});
  const recovered=await painter.paint({...request,id:2});expect(recovered.levels).not.toBeNull();
  expect(recovered).not.toHaveProperty('retry');
  expect(await painter.paint({...request,id:3,i:100000,j:100000})).toEqual({id:3,levels:null});
 }finally{warn.mockRestore();}
});

it('does not let a silent land-paint request occupy a worker slot forever',async()=>{
 const key=Object.keys(LAND_CELLS[RACE_SECTIONS[0]!.leg.routeId]!)[0]!;
 const [i,j]=key.split(',').map(Number);
 const fetcher=raceWorldFetch();let calls=0;
 const painter=new SquarePainter(async (input,init)=>++calls===1?new Promise<Response>(()=>undefined):fetcher(input,init));
 const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
 vi.useFakeTimers();
 try{
  const request={id:1,section:1,size:1,i:i!*4+1,j:j!*4+1,px:'small',season:'summer'} as const;
  const result=painter.paint(request);
  await vi.advanceTimersByTimeAsync(20_001);
  expect(await Promise.race([result,Promise.resolve('still stuck')])).toEqual({id:1,levels:null,retry:true});
  vi.useRealTimers();
  expect((await painter.paint({...request,id:2})).levels).not.toBeNull();
 }finally{vi.clearAllTimers();vi.useRealTimers();warn.mockRestore();}
});
