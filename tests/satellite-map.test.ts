// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { check, fileFetch, sectionOrigins } from '../scripts/satellite-map.mjs';
import { legWorldFetch, RACE_LEGS, RACE_SECTIONS } from '../src/race/legs';
import { HIGHWAY_1_MAP } from '../src/ui/generated/highway-1-map';
import { LEVEL_0_PICTURES, OVERVIEW_PICTURE, SECTION_ORIGINS } from '../src/ui/generated/satellite-map';
import { sliderStepKm } from '../src/ui/highway-map';
import { loadMinimapData, MapPlane, ROAD_CLASSES, type MinimapData, type MapArea, type Box } from '../src/ui/minimap-data';
import { CLOSEST_LEVEL, GRID, LEVEL_0_M, OVERVIEW, levelFor, tileBox, tileKey, tilesIn, type SatelliteTile } from '../src/ui/satellite-grid';
import { Minimap } from '../src/ui/minimap';
import { SatelliteMap, type SatelliteAnswer, type SatelliteRequest, type SatelliteWorker } from '../src/ui/satellite-map';
import { known, SatellitePainter } from '../src/ui/satellite-paint';
import { LocalFrame } from '../src/world/geodesy';
import { LandCells } from '../src/world/land-cells';
import { LAND_CELLS } from '../src/world/generated/land-cells';
import { FAR_TERRAIN_TILES } from '../src/render/generated/far-terrain';
import { mountainColumn,mountainLon,mountainRow,mountainTileAt,mountainTileUrl } from '../src/world/mountain-tiles';

const tileAt = (lon: number, lat: number, level: number): SatelliteTile => ({ level, column: Math.floor((lon - GRID.west) / GRID.lon * 2 ** level), row: Math.floor((GRID.north - lat) / GRID.lat * 2 ** level) });

describe('the land from above', () => {
  it('has its pictures, painted from the tiles the game ships, and reaches past both ends of the road', () => {
    expect(check()).toEqual([]); expect(Object.keys(LEVEL_0_PICTURES)).toHaveLength(GRID.columns * GRID.rows); expect(OVERVIEW_PICTURE.bytes).toBeLessThan(300 * 1024);
    expect(SECTION_ORIGINS).toEqual(sectionOrigins()); expect(Object.keys(SECTION_ORIGINS).sort()).toEqual(RACE_LEGS.map(leg => leg.routeId).sort());
    expect(known(-123.27, 49.37)).toBe(1); expect(known(-115.57, 51.18)).toBe(1); expect(known(-116, 48)).toBe(0);
  });
  it('divides into squares half the size at each level, the nearest to the middle first', () => {
    const box = tileBox({ level: 2, column: 5, row: 3 }); expect(tileAt((box.west + box.east) / 2, (box.north + box.south) / 2, 2)).toEqual({ level: 2, column: 5, row: 3 });
    expect(tilesIn(box, 3).map(tileKey)).toEqual(expect.arrayContaining(['3/10/6', '3/11/6', '3/10/7', '3/11/7']));
    const wide = tilesIn({ west: -122, east: -119.8, south: 49.3, north: 50.9 }, 1); expect(wide[0]).toEqual(tileAt(-120.9, 50.1, 1)); expect(wide.length).toBeGreaterThan(10);
    expect(tilesIn({ west: -140, east: -130, south: 49, north: 50 }, 3)).toEqual([]);
    expect(levelFor(LEVEL_0_M)).toBe(0); expect(levelFor(LEVEL_0_M / 8)).toBe(3); expect(levelFor(.1)).toBe(CLOSEST_LEVEL); expect(levelFor(5000)).toBe(0);
  });
  it('shows water blue, dry hills like straw, woods green and snow white, where they are', async () => {
    const painter = new SatellitePainter(fileFetch as typeof fetch);
    const middle = async (lon: number, lat: number, level: number) => { const d = .0006, px = await painter.paintBox({ west: lon - d, east: lon + d, south: lat - d, north: lat + d }, 8, 8, level), mean = [0, 0, 0]; for (let k = 0; k < 64; k++) for (let c = 0; c < 3; c++) mean[c]! += px[k * 4 + c]! / 64; return mean as [number, number, number]; };
    const sea = await middle(-123.35, 49.28, 2), lake = await middle(-120.65, 50.74, 2), dry = await middle(-121.3, 50.72, 2), wood = await middle(-122.5, 49.4, 2);
    expect(sea[2]).toBeGreaterThan(sea[0] + 15); expect(lake[2]).toBeGreaterThan(lake[0] + 15); expect(dry[0]).toBeGreaterThan(dry[2] + 20); expect(wood[1]).toBeGreaterThan(wood[2]); expect(wood[1]).toBeGreaterThan(wood[0]);
  });
  it('lays the land cells where the road is: the Fraser under Port Mann is water close up as well', async () => {
    const painter = new SatellitePainter(fileFetch as typeof fetch), px = await painter.paintBox({ west: -122.816, east: -122.81, south: 49.2205, north: 49.2235 }, 16, 16, 5); let blue = 0;
    for (let k = 0; k < 256; k++) if (px[k * 4 + 2]! > px[k * 4]! + 15) blue++; expect(blue).toBeGreaterThan(128);
    // The plan of a section and the grid agree: its own origin comes out at nought.
    for (const section of RACE_SECTIONS) { const origin = SECTION_ORIGINS[section.leg.routeId]!, p = new LocalFrame(origin).toLocal(origin); expect(Math.hypot(p.x, p.z)).toBeLessThan(1e-6); }
  });
});

describe('published land source retry in satellite painting',()=>{
  type PaintedPiece={colour:Uint8Array;wet:Uint8Array;px:number};
  const leg=RACE_LEGS[0]!,source='cell-0_0-'+LAND_CELLS[leg.routeId]!['0,0']![0].slice(0,12)+'.json';
  const read=(painter:SatellitePainter,cells:LandCells)=> (Reflect.get(painter,'piece') as (cells:LandCells,section:number,size:number,i:number,j:number,level:number)=>Promise<PaintedPiece|null>).call(painter,cells,0,1,0,0,6);
  function sourceFixture(){
    let attempts=0;const fetcher=vi.fn(async(input:RequestInfo|URL)=>{const url=typeof input==='string'?input:input instanceof URL?input.pathname:input.url;
      if(url.endsWith(source)&&++attempts===1)return new Response(null,{status:503});return fileFetch(url);
    });
    const healthy=legWorldFetch(leg,fileFetch as typeof fetch),cells=new LandCells(leg.routeId,legWorldFetch(leg,fetcher as typeof fetch)),painter=new SatellitePainter();
    return {painter,cells,healthy,attempts:()=>attempts,fetcher};
  }
  it('drains other sections already reading and stops starting land pieces after the first section fails',async()=>{
    const painter=new SatellitePainter(),frame=new LocalFrame(SECTION_ORIGINS[leg.routeId]!),cells={has:()=>true} as unknown as LandCells;
    Reflect.set(painter,'sections',[{leg,frame,cells},{leg,frame,cells}]);let release:()=>void=()=>undefined;const gate=new Promise<void>(resolve=>{release=resolve;});
    const paint=vi.fn(async(_cells:LandCells,n:number)=>{if(n===0)throw new Error('Land source incomplete');await gate;return null;});Reflect.set(painter,'piece',paint);
    const {lon,lat}=frame.origin,box={west:lon-.025,east:lon+.025,south:lat-.025,north:lat+.025},beside=Reflect.get(painter,'beside') as (area:typeof box,level:number)=>Promise<unknown>;
    const done=vi.fn(),painting=beside.call(painter,box,6);void painting.then(done,done);
    try{await new Promise(resolve=>setTimeout(resolve,0));expect(paint).toHaveBeenCalledTimes(2);expect(done).not.toHaveBeenCalled();}
    finally{release();await expect(painting).rejects.toThrow('Land source incomplete');}
    expect(paint).toHaveBeenCalledTimes(2);expect(done).toHaveBeenCalledOnce();
  });
  it('does not cache a partly read published land piece, retries just the failed source, and matches a clean complete paint',async()=>{
    const {painter,cells,healthy,attempts,fetcher}=sourceFixture();
    await expect(read(painter,cells)).rejects.toThrow(/land.*incomplete/i);expect(attempts()).toBe(1);
    const initiallyAsked=fetcher.mock.calls.length,complete=await read(painter,cells),clean=await read(new SatellitePainter(),new LandCells(leg.routeId,healthy));
    expect(complete).not.toBeNull();expect(clean).not.toBeNull();expect(attempts()).toBe(2);expect(fetcher.mock.calls.length).toBe(initiallyAsked+1);
    expect(complete!.colour).toEqual(clean!.colour);expect(complete!.wet).toEqual(clean!.wet);expect(complete!.colour.some((value,index)=>index%4===3&&value>0)).toBe(true);
    expect(await read(painter,cells)).toBe(complete);expect(attempts()).toBe(2);
  });
  it('does not let an old failed piece remove a replacement for its key after cache eviction',async()=>{
    const painter=new SatellitePainter();type Result=Awaited<ReturnType<LandCells['aroundWithStatus']>>;
    let first:(result:Result)=>void=()=>undefined,second:(result:Result)=>void=()=>undefined,asked=0;
    const old=new Promise<Result>(resolve=>{first=resolve;}),replacement=new Promise<Result>(resolve=>{second=resolve;});
    const cells={routeId:'fixture',aroundWithStatus:async(x0:number)=>x0===-32?(++asked===1?old:replacement):{cells:[],complete:true},has:()=>false} as unknown as LandCells;
    const request=(i:number)=>(Reflect.get(painter,'piece') as (cells:LandCells,section:number,size:number,i:number,j:number,level:number)=>Promise<PaintedPiece|null>).call(painter,cells,0,1,i,0,6);
    const initial=request(0),others=Array.from({length:49},(_,index)=>request(index+1)),newer=request(0),cache=Reflect.get(painter,'pieces') as Map<string,Promise<PaintedPiece|null>>;
    try{ first({cells:[],complete:false});await expect(initial).rejects.toThrow(/incomplete/i);
      expect(cache.get('0:1:0,0')).toBe(newer);expect(request(0)).toBe(newer);
      second({cells:[],complete:true});expect(await newer).toBeNull();await Promise.all(others);expect(cache.has('0:1:0,0')).toBe(false);
    }finally{first({cells:[],complete:false});second({cells:[],complete:true});}
  });
  it('sends a null worker picture for a failed published source and transfers a real complete picture on retry',async()=>{
    const {painter,cells,attempts}=sourceFixture(),scope={onmessage:null as ((event:MessageEvent<SatelliteRequest>)=>void)|null,postMessage:vi.fn()};
    const bitmap={close:vi.fn()} as unknown as ImageBitmap,makeBitmap=vi.fn(async()=>bitmap);
    const paint=vi.spyOn(SatellitePainter.prototype,'paint').mockImplementation(async()=>{const piece=await read(painter,cells);return new Uint8ClampedArray(piece!.colour);});
    vi.stubGlobal('self',scope);vi.stubGlobal('createImageBitmap',makeBitmap);
    try{
      await import('../src/app/satellite.worker');
      const tile={level:6,column:1,row:1};scope.onmessage!({data:{id:1,tile,width:640}} as MessageEvent<SatelliteRequest>);
      await vi.waitFor(()=>expect(scope.postMessage).toHaveBeenCalledWith({id:1,picture:null},[]));expect(makeBitmap).not.toHaveBeenCalled();expect(attempts()).toBe(1);
      scope.onmessage!({data:{id:2,tile,width:640}} as MessageEvent<SatelliteRequest>);
      await vi.waitFor(()=>expect(scope.postMessage).toHaveBeenCalledWith({id:2,picture:bitmap},[bitmap]));expect(makeBitmap).toHaveBeenCalledOnce();expect(attempts()).toBe(2);
    }finally{paint.mockRestore();vi.unstubAllGlobals();}
  });
});

describe('published height source retry in satellite painting',()=>{
  const around=(lon:number,lat:number)=>({west:lon-.0005,east:lon+.0005,south:lat-.0005,north:lat+.0005});
  const urlOf=(input:RequestInfo|URL)=>typeof input==='string'?input:input instanceof URL?input.pathname:input.url;
  it('keeps a failed mountain paint in its worker slot until an already-started sibling source settles',async()=>{
    const row=Math.floor(mountainRow(49.4))>>8,edge=(Math.floor(mountainColumn(-122.5))>>8)+1,lon=mountainLon(edge*256),left=mountainTileAt(edge-1,row)!,right=mountainTileAt(edge,row)!;
    expect(left).toBeDefined();expect(right).toBeDefined();let completeRight:()=>void=()=>undefined;
    const gate=new Promise<void>(resolve=>{completeRight=resolve;}),rightStarted=vi.fn(),leftFailed=vi.fn();
    const fetcher=vi.fn(async(input:RequestInfo|URL)=>{const url=urlOf(input);if(url===mountainTileUrl(left)){leftFailed();return new Response(null,{status:503});}if(url===mountainTileUrl(right)){rightStarted();await gate;}return fileFetch(url);});
    const painter=new SatellitePainter(fetcher as typeof fetch),painting=painter.paintBox(around(lon,49.4),8,8,2),done=vi.fn(),asked=Reflect.get(Reflect.get(painter,'mountains'),'asked') as Map<string,unknown>;void painting.then(done,done);
    try{await vi.waitFor(()=>{expect(leftFailed).toHaveBeenCalled();expect(rightStarted).toHaveBeenCalled();expect(asked.has(`${edge-1}/${row}`)).toBe(false);});await new Promise(resolve=>setTimeout(resolve,0));expect(done).not.toHaveBeenCalled();}
    finally{completeRight();await expect(painting).rejects.toThrow(/mountain.*incomplete/i);}
    expect(done).toHaveBeenCalledOnce();
  });
  it('does not publish permanently coarsened land when an indexed mountain file briefly fails',async()=>{
    const lon=-122.5,lat=49.4,info=mountainTileAt(Math.floor(mountainColumn(lon))>>8,Math.floor(mountainRow(lat))>>8)!;expect(info).toBeDefined();
    let attempts=0;const fetcher=vi.fn(async(input:RequestInfo|URL)=>{const url=urlOf(input);if(url===mountainTileUrl(info)&&++attempts===1)return new Response(null,{status:503});return fileFetch(url);});
    const painter=new SatellitePainter(fetcher as typeof fetch),box=around(lon,lat);
    await expect(painter.paintBox(box,8,8,2)).rejects.toThrow(/mountain.*incomplete/i);expect(attempts).toBe(1);
    const retried=await painter.paintBox(box,8,8,2),clean=await new SatellitePainter(fileFetch as typeof fetch).paintBox(box,8,8,2);
    expect(attempts).toBe(2);expect(retried).toEqual(clean);
  });
  it('rejects unavailable and same-sized corrupt published far height files, then paints exact complete data',async()=>{
    const info=FAR_TERRAIN_TILES.tiles[0]!,lon=info.west+.375,lat=info.south+.25;expect(mountainTileAt(Math.floor(mountainColumn(lon))>>8,Math.floor(mountainRow(lat))>>8)).toBeUndefined();
    let attempts=0;const fetcher=vi.fn(async(input:RequestInfo|URL)=>{const url=urlOf(input);if(url===info.url){
      attempts++;if(attempts===1)return new Response(null,{status:503});
      if(attempts===2){const bytes=await (await fileFetch(url)).arrayBuffer(),corrupt=new Uint8Array(bytes);corrupt[0]=corrupt[0]!^255;expect(bytes.byteLength).toBe(info.bytes);return new Response(bytes);}
    }return fileFetch(url);});
    const painter=new SatellitePainter(fetcher as typeof fetch),box=around(lon,lat);
    await expect(painter.paintBox(box,8,8,2)).rejects.toThrow(/far.*incomplete/i);
    await expect(painter.paintBox(box,8,8,2)).rejects.toThrow(/far.*incomplete/i);
    const retried=await painter.paintBox(box,8,8,2),clean=await new SatellitePainter(fileFetch as typeof fetch).paintBox(box,8,8,2);
    expect(attempts).toBe(3);expect(retried).toEqual(clean);
  });
  it('never caches a same-size far grid whose published checksum differs',async()=>{
    const info=FAR_TERRAIN_TILES.tiles[0]!,fetcher=vi.fn(async()=>{const bytes=await (await fileFetch(info.url)).arrayBuffer(),corrupt=new Uint8Array(bytes);corrupt[0]=corrupt[0]!^255;return new Response(bytes);});
    const painter=new SatellitePainter(fetcher as typeof fetch),read=Reflect.get(painter,'farGrid') as (descriptor:(typeof FAR_TERRAIN_TILES.tiles)[number])=>Promise<unknown>;
    expect((await read.call(painter,info))===null).toBe(true);
  });
  it('still draws the supported coarse fallback on a browser without gzip decompression',async()=>{
    const fetcher=vi.fn(async(input:RequestInfo|URL)=>fileFetch(urlOf(input)));vi.stubGlobal('DecompressionStream',undefined);
    try{const image=await new SatellitePainter(fetcher as typeof fetch).paintBox(around(-122.5,49.4),8,8,2);
      expect(image).toHaveLength(8*8*4);expect(image.every((value,index)=>index%4!==3||value===255)).toBe(true);expect(fetcher.mock.calls.some(([url])=>urlOf(url).includes('/art/mountain-tiles/'))).toBe(false);
    }finally{vi.unstubAllGlobals();}
  });
});

describe('the picture under the maps', () => {
  const plane = new MapPlane(-118.7, 50.4), box = { west: -121.5, east: -121.3, south: 50.7, north: 50.8 };
  const pen = () => { const drawn: unknown[] = []; return { drawn, ctx: { save() {}, restore() {}, translate() {}, scale() {}, drawImage: (picture: unknown) => drawn.push(picture) } as unknown as CanvasRenderingContext2D }; };
  const make = (kept = 96) => {
    const sent: SatelliteRequest[] = [], worker: SatelliteWorker = { onmessage: null, onerror: null, postMessage: m => { sent.push(m); }, terminate: vi.fn() }; let now = 0;
    const closed = vi.fn(), map = new SatelliteMap(1920, kept, () => worker, () => now);
    const answer = (ok = true) => { const request = sent.shift()!, picture = ok ? { tile: request.tile, close: closed } : null; worker.onmessage!({ data: { id: request.id, picture } } as unknown as MessageEvent<SatelliteAnswer>); return request; };
    return { sent, worker, map, answer, closed, pass: (ms: number) => { now += ms; } };
  };
  it('starts with the whole road, asks for two squares at most at a time, and draws what it has', () => {
    const { sent, map, answer } = make(), changed = vi.fn(); map.changed = changed; const first = pen(); map.draw(first.ctx, plane, box, 20);
    expect(first.drawn).toHaveLength(0); expect(sent[0]!.tile).toBeNull(); expect(sent.length).toBe(2); expect(map.ready).toBe(false);
    answer(); expect(map.ready).toBe(true); expect(changed).toHaveBeenCalledOnce();
    for (let n = 0; n < 200 && sent.length; n++) { expect(sent.length).toBeLessThanOrEqual(2); map.draw(pen().ctx, plane, box, 20); if (sent.length) answer(); }
    const last = pen(); map.draw(last.ctx, plane, box, 20); expect(sent).toHaveLength(0); expect(last.drawn.length).toBe(1 + tilesIn(box, 4).length + tilesIn(box, 2).length);
  });
  it('asks for nothing more than the whole road while all of it shows', () => { const { sent, map } = make(); map.draw(pen().ctx, plane, { west: -124, east: -115, south: 48.9, north: 51.9 }, 700); expect(sent).toHaveLength(1); });
  it('leaves a square that failed alone for a while, and closes the pictures it drops', () => {
    const { sent, map, answer, pass, closed } = make(2), draw = () => map.draw(pen().ctx, plane, { west: -121.41, east: -121.4, south: 50.6, north: 50.605 }, 200);
    draw(); answer(); while (sent.length) answer(false); draw(); expect(sent).toHaveLength(0); pass(21_000); draw(); expect(sent).toHaveLength(1); answer(); expect(map.held).toBe(1);
    for (const west of [-120, -119, -118]) { map.draw(pen().ctx, plane, { west, east: west + .01, south: 50.6, north: 50.605 }, 200); answer(); } expect(map.held).toBe(2); expect(closed).toHaveBeenCalledTimes(2);
    map.dispose(); expect(closed).toHaveBeenCalledTimes(5); draw(); expect(sent).toHaveLength(0);
  });
  it('paints every square of a view once, also where the view takes more squares than are kept, and lets go of them afterwards', () => {
    const { sent, map, answer } = make(6), view = { west: -121.6, east: -121.2, south: 50.45, north: 50.7 }, draw = () => map.draw(pen().ctx, plane, view, 60), asked: string[] = [];
    for (let look = 0; look < 40; look++) { draw(); while (sent.length) { asked.push(JSON.stringify(sent[0]!.tile)); answer(); } }
    expect(asked.length).toBeGreaterThan(7); expect(new Set(asked).size).toBe(asked.length); expect(map.held).toBe(asked.length - 1);
    for (let look = 0; look < 3; look++) { map.draw(pen().ctx, plane, { west: -118.01, east: -118, south: 50.6, north: 50.605 }, 200); while (sent.length) answer(); } expect(map.held).toBe(6);
  });
  it('releases surplus view bitmaps immediately when zooming out to only the existing overview',()=>{
    const {sent,map,answer,closed}=make(6),view={west:-121.6,east:-121.2,south:50.45,north:50.7};
    try {
      for(let look=0;look<40;look++){map.draw(pen().ctx,plane,view,60);while(sent.length)answer();}
      const held=map.held,prior=closed.mock.calls.length;expect(held).toBeGreaterThan(6);
      map.draw(pen().ctx,plane,box,700);expect(sent).toHaveLength(0);expect(map.held).toBe(6);expect(closed.mock.calls.length-prior).toBe(held-6);
    }finally{map.dispose();}
  });
  it('retries the whole-road overview after a transient failure, even when no close-up squares are wanted', () => {
    const { sent, map, answer, pass } = make(), draw=()=>map.draw(pen().ctx,plane,box,700);
    try { draw();expect(answer(false).tile).toBeNull();draw();expect(sent).toHaveLength(0);pass(21_000);draw();expect(sent[0]?.tile).toBeNull();answer();expect(map.ready).toBe(true); }
    finally { map.dispose(); }
  });
  it('does not immediately retry a failed square left in a frequently redrawn wanted queue', () => {
    const { sent,map,answer,pass }=make(),draw=()=>map.draw(pen().ctx,plane,box,20);
    try { draw();answer();draw();const failed=answer(false).tile!;expect(sent.some(request=>request.tile&&tileKey(request.tile)===tileKey(failed))).toBe(false);
      while(sent.length)answer();draw();expect(sent.some(request=>request.tile&&tileKey(request.tile)===tileKey(failed))).toBe(false);pass(21_000);draw();expect(sent.some(request=>request.tile&&tileKey(request.tile)===tileKey(failed))).toBe(true);
    } finally { map.dispose(); }
  });
  it('bounds failed keys while panning across outages, keeping the current retry cooldown intact',()=>{
    const {sent,map,answer,pass}=make(6),cache=Reflect.get(map,'failed') as Map<string,number>,look=(column:number)=>{
      const west=-124.5+(column+.2)*.75/128;map.draw(pen().ctx,plane,{west,east:west+.0001,south:50.6001,north:50.6002},1.7);
    };
    try{
      look(0);answer();while(sent.length)answer(false);
      for(let column=1;column<=400;column++){look(column);while(sent.length)answer(false);}
      expect(cache.size).toBeLessThanOrEqual(9);look(400);expect(sent).toHaveLength(0);
      pass(20_001);look(400);expect(sent.length).toBeGreaterThan(0);expect(cache.size).toBe(0);
    }finally{map.dispose();}
  });
  const workerFactory=()=>{
    const workers:{worker:SatelliteWorker;sent:SatelliteRequest[];terminated:ReturnType<typeof vi.fn>}[]=[];
    const makeWorker=()=>{const sent:SatelliteRequest[]=[],terminated=vi.fn(),worker:SatelliteWorker={onmessage:null,onerror:null,postMessage:m=>sent.push(m),terminate:terminated};workers.push({worker,sent,terminated});return worker;};
    return {workers,makeWorker};
  };
  const bitmap=()=>({close:vi.fn()}) as unknown as ImageBitmap;
  const deliver=(worker:SatelliteWorker,id:number,picture:ImageBitmap|null)=>worker.onmessage?.({data:{id,picture}} as MessageEvent<SatelliteAnswer>);
  it('restarts a failed worker and retains the overview while discarding late pictures from the old worker', () => {
    const {workers,makeWorker}=workerFactory();let now=0;const map=new SatelliteMap(1920,96,makeWorker,()=>now),draw=()=>map.draw(pen().ctx,plane,box,20);
    try { draw();const first=workers[0]!,overview=bitmap();deliver(first.worker,first.sent[0]!.id,overview);expect(map.ready).toBe(true);const obsolete=first.sent[1]!.id;
      first.worker.onerror?.(new ErrorEvent('error'));expect(first.terminated).toHaveBeenCalledOnce();draw();expect(workers).toHaveLength(1);
      now+=21_000;draw();expect(workers).toHaveLength(2);expect(map.ready).toBe(true);expect(workers[1]!.sent.every(request=>request.tile!==null)).toBe(true);
      const late=bitmap();deliver(first.worker,obsolete,late);expect(late.close).toHaveBeenCalledOnce();expect(overview.close).not.toHaveBeenCalled();
    } finally { map.dispose(); }
  });
  it('times out a silent worker and requests a redraw for a stationary map when it can retry',async()=>{
    vi.useFakeTimers();const {workers,makeWorker}=workerFactory(),map=new SatelliteMap(1920,96,makeWorker,()=>Date.now()),changed=vi.fn();map.changed=changed;
    try { map.draw(pen().ctx,plane,box,20);const first=workers[0]!;
      await vi.advanceTimersByTimeAsync(31_000);expect(first.terminated).toHaveBeenCalledOnce();expect(workers).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(21_000);expect(changed).toHaveBeenCalled();map.draw(pen().ctx,plane,box,20);expect(workers).toHaveLength(2);
      expect(workers[1]!.sent[0]!.tile).toBeNull();
    } finally { map.dispose();vi.useRealTimers(); }
  });
  it('redraws a stationary overview after a failed read and cancels future retries on disposal',async()=>{
    vi.useFakeTimers();const {workers,makeWorker}=workerFactory(),map=new SatelliteMap(1920,96,makeWorker,()=>Date.now()),changed=vi.fn();map.changed=changed;
    try { map.draw(pen().ctx,plane,box,700);const first=workers[0]!;deliver(first.worker,first.sent[0]!.id,null);expect(changed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(20_001);expect(changed).toHaveBeenCalledOnce();map.draw(pen().ctx,plane,box,700);expect(first.sent[1]!.tile).toBeNull();
      map.dispose();const late=bitmap();deliver(first.worker,first.sent[1]!.id,late);expect(late.close).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(60_000);expect(changed).toHaveBeenCalledOnce();expect(first.terminated).toHaveBeenCalledOnce();
    } finally { map.dispose();vi.useRealTimers(); }
  });
  it('still retries a worker after an earlier overview retry redraw occurred during its cooldown',async()=>{
    vi.useFakeTimers();const {workers,makeWorker}=workerFactory(),map=new SatelliteMap(1920,96,makeWorker,()=>Date.now()),draw=()=>map.draw(pen().ctx,plane,box,700);map.changed=draw;
    try { draw();const first=workers[0]!;deliver(first.worker,first.sent[0]!.id,null);await vi.advanceTimersByTimeAsync(5_000);first.worker.onerror?.(new ErrorEvent('error'));
      await vi.advanceTimersByTimeAsync(15_000);expect(workers).toHaveLength(1);await vi.advanceTimersByTimeAsync(5_001);expect(workers).toHaveLength(2);expect(workers[1]!.sent[0]!.tile).toBeNull();
    } finally {map.dispose();vi.useRealTimers();}
  });
  it('recovers from a temporary worker constructor failure without breaking the map',()=>{
    const {workers,makeWorker}=workerFactory();let now=0,first=true;const map=new SatelliteMap(1920,96,()=>{if(first){first=false;throw new Error('Worker resource exhausted');}return makeWorker();},()=>now);
    try { expect(()=>map.draw(pen().ctx,plane,box,700)).not.toThrow();expect(workers).toHaveLength(0);now+=21_000;map.draw(pen().ctx,plane,box,700);expect(workers[0]!.sent[0]!.tile).toBeNull(); }
    finally {map.dispose();}
  });
  it('does not throw into map rendering when postMessage fails synchronously',()=>{
    const {workers,makeWorker}=workerFactory();const map=new SatelliteMap(1920,96,()=>{const worker=makeWorker();worker.postMessage=()=>{throw new Error('Worker stopped');};return worker;});
    try { expect(()=>map.draw(pen().ctx,plane,box,20)).not.toThrow();expect(workers[0]!.terminated).toHaveBeenCalledOnce(); }
    finally { map.dispose(); }
  });
  it('keeps a cached close-up visible during an overview and worker outage, not in an unrelated view',()=>{
    const {map,worker,answer}=make();try{
      map.draw(pen().ctx,plane,box,20);answer(false);answer();expect(map.ready).toBe(false);expect(map.held).toBe(1);
      worker.onerror?.(new ErrorEvent('error'));const current=pen();map.draw(current.ctx,plane,box,20);expect(current.drawn).toHaveLength(1);
      const elsewhere=pen();map.draw(elsewhere.ctx,plane,{west:-118.01,east:-118,south:50.6,north:50.605},20);expect(elsewhere.drawn).toHaveLength(0);
    }finally{map.dispose();}
  });
  function paintedLand(ground:SatelliteMap,view:typeof box,mpp:number){
    const events:{kind:string;style?:string;rect?:number[]}[]=[],pen={fillStyle:'',strokeStyle:'',setTransform(){},save(){},restore(){},translate(){},scale(){},setLineDash(){},beginPath(){events.push({kind:'begin'});},
      fillRect(){},fill(){events.push({kind:'fill',style:this.fillStyle});},stroke(){events.push({kind:'stroke',style:this.strokeStyle});},
      drawImage(){events.push({kind:'image'});},rect(...rect:number[]){events.push({kind:'rect',rect});},clip(){events.push({kind:'clip'});}};
    const map=new Minimap({width:100,height:100,getContext:()=>pen as unknown as CanvasRenderingContext2D},{path:()=>({moveTo(){},lineTo(){},closePath(){}}) as unknown as Path2D});
    map.setRoute([]);map.setGround(ground);
    const west=plane.x(view.west),east=plane.x(view.east),south=plane.y(view.south),north=plane.y(view.north),bounds:Box=[west,south,east,north],s=1/mpp;
    const area:MapArea={id:'fixture',name:'Town',kind:'City',official:'Town',rings:[new Float32Array([west,south,east,south,east,north,west,north,west,south])],box:bounds,label:[(west+east)/2,(south+north)/2],areaKm2:1},
      road={cls:0,xy:new Float32Array([west,(south+north)/2,east,(south+north)/2]),box:bounds};
    const byClass=ROAD_CLASSES.map((_,i)=>i===0?[road]:[]);map.setData({plane,areas:[area],places:[],cellsIn:()=>[{box:bounds,byClass}]} as unknown as MinimapData);
    const drawLand=Reflect.get(map,'drawLand') as (...args:unknown[])=>unknown;
    drawLand.call(map,pen,[s,0,0,-s,-west*s,north*s],(east-west)*s,(north-south)*s,1,s,'near',area);
    return events;
  }
  it('draws fallback municipality fills beneath available partial satellite imagery and clips overland roads to actual coverage',()=>{
    const {map,answer}=make();try{
      map.draw(pen().ctx,plane,box,20);answer(false);const tile=answer().tile!,b=tileBox(tile),events=paintedLand(map,box,20);
      const image=events.findIndex(e=>e.kind==='image'),fill=events.findIndex(e=>e.kind==='fill'&&e.style==='#29343a'),stroke=events.findIndex(e=>e.kind==='stroke'&&e.style==='#3a454a');
      expect(fill).toBeGreaterThanOrEqual(0);expect(fill).toBeLessThan(image);expect(stroke).toBeLessThan(image);
      const clip=events.findIndex(e=>e.kind==='clip'),overLand=events.findIndex(e=>e.kind==='stroke'&&e.style==='#e9e7dd40'),rects=events.filter(e=>e.kind==='rect');
      expect(clip).toBeGreaterThan(image);expect(overLand).toBeGreaterThan(clip);expect(rects).toHaveLength(1);
      const expected=[plane.x(b.west)-10,plane.y(b.south)-10,plane.x(b.east)-plane.x(b.west)+20,plane.y(b.north)-plane.y(b.south)+20];rects[0]!.rect!.forEach((value,index)=>expect(value).toBeCloseTo(expected[index]!,7));
    }finally{map.dispose();}
  });
  it('uses the one-pass overview fast path only when the entire view is inside the picture, not outside its edge',()=>{
    const {map,answer}=make();try{
      map.draw(pen().ctx,plane,box,700);answer();
      const inside=paintedLand(map,box,700);expect(inside.filter(e=>e.kind==='image')).toHaveLength(1);expect(inside.some(e=>e.kind==='fill'||e.kind==='clip'||e.style==='#3a454a')).toBe(false);
      expect(inside.some(e=>e.kind==='stroke'&&e.style==='#e9e7dd40')).toBe(true);
      const across={west:OVERVIEW.west-.1,east:OVERVIEW.west+.1,south:50.7,north:50.8},edge=paintedLand(map,across,700),image=edge.findIndex(e=>e.kind==='image');
      expect(edge.findIndex(e=>e.kind==='fill')).toBeLessThan(image);expect(edge.findIndex(e=>e.kind==='stroke'&&e.style==='#3a454a')).toBeLessThan(image);
      expect(edge.findIndex(e=>e.kind==='clip')).toBeGreaterThan(image);expect(edge.findIndex(e=>e.kind==='stroke'&&e.style==='#e9e7dd40')).toBeGreaterThan(image);
      const clip=edge.find(e=>e.kind==='rect')!.rect!,expected=[plane.x(OVERVIEW.west),plane.y(OVERVIEW.south),plane.x(OVERVIEW.east)-plane.x(OVERVIEW.west),plane.y(OVERVIEW.north)-plane.y(OVERVIEW.south)];
      clip.forEach((value,index)=>expect(value).toBeCloseTo(expected[index]!,7));
    }finally{map.dispose();}
  });
  it('stays out of the way where there is no worker', () => { const map = new SatelliteMap(640, 8, () => null), { ctx, drawn } = pen(); map.draw(ctx, plane, box, 20); map.draw(ctx, plane, box, 20); expect(drawn).toHaveLength(0); expect(map.ready).toBe(false); map.dispose(); });
});

it('G08 reads the map data from where it is published: towns, side roads and town signs', async () => {
  const data = await loadMinimapData(HIGHWAY_1_MAP, fileFetch as typeof fetch); expect(data.areas.length).toBe(HIGHWAY_1_MAP.counts.areas); expect(data.areaAt(data.plane.x(-122.97), data.plane.y(49.247))?.name).toBe('Burnaby');
  await expect(loadMinimapData({ ...HIGHWAY_1_MAP, sha256: '0'.repeat(64) }, fileFetch as typeof fetch)).rejects.toThrow('published sum');
  await expect(loadMinimapData({ ...HIGHWAY_1_MAP, url: 'https://example.com/map.json' }, fileFetch as typeof fetch)).rejects.toThrow('address');
});
it('steps the slider finer the closer the map is', () => { expect([300_000, 20_000, 900].map(sliderStepKm)).toEqual([1, .1, .02]); });
it('G16 paints the land under the corner map only now and then, not with every picture', () => {
  const pen = (drawn: string[]) => new Proxy({ measureText: () => ({ width: 10 }) } as Record<string, unknown>, { get: (own, key) => key in own ? own[key as string] : (...args: unknown[]) => { drawn.push(String(key)); void args; } }) as unknown as CanvasRenderingContext2D;
  const front: string[] = [], behind: string[] = [], layer = { width: 0, height: 0, getContext: () => pen(behind) }, painted = vi.fn(()=>[]); let now = 0;
  const map = new Minimap({ width: 220, height: 220, getContext: () => pen(front) }, { path: () => ({ moveTo() {}, lineTo() {}, closePath() {} }) as unknown as Path2D, layer: () => layer, now: () => now });
  const ground = { changed: null as (() => void) | null, ready: true, coversOverview:()=>true, draw: painted }; map.setGround(ground as unknown as SatelliteMap); map.setRoute([{ lon: -122.9, lat: 49.2, chainage: 0 }, { lon: -122.5, lat: 49.2, chainage: 30_000 }]);
  const drive = (km: number, heading = 1.5) => { now += 33; map.draw({ lon: -122.9 + km / 72.8, lat: 49.2, heading, speedMps: 28, progressM: 0, markers: [], zoom: 'near', dt: .033 }); };
  for (let n = 0; n < 300; n++) drive(n * .001, n / 50); expect(painted).toHaveBeenCalledOnce(); expect(layer.width).toBeGreaterThan(440); expect(front.filter(call => call === 'drawImage')).toHaveLength(300);
  for (let n = 0; n < 100; n++) drive(.3 + n * .05); const along = painted.mock.calls.length; expect(along).toBeGreaterThan(1); expect(along).toBeLessThan(12);
  for (let n = 0; n < 20; n++) { ground.changed!(); drive(5.3); } expect(painted.mock.calls.length - along).toBeLessThanOrEqual(2);
});
