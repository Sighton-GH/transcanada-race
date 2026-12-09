import { describe, it, expect } from 'vitest';
import { LocalFrame, geodesicDistance, geodeticToEcef, ecefToGeodetic } from '../src/world/geodesy';
import { WorldRoute, validateRoute, fetchVerifiedJson, sha256 } from '../src/world/route';
import type { RoutePackage } from '../src/world/route';
import { TerrainGrid } from '../src/world/terrain';
import { WorldPackageCache } from '../src/world/streaming';
import { readFileSync } from 'node:fs';
const source = { lat: 49.373323, lon: -123.2720333, height: 20 };
const near = { lat: source.lat, lon: source.lon + 0.001, height: 21 };
const fixture = (): RoutePackage => ({ schemaVersion: 1, id: 'synthetic-test-only', title: 'Synthetic coordinate test', fullRouteComplete: false, elevationStatus: 'synthetic', sourceIds: ['synthetic'], origin: source, points: [{ ...source, chainage: 0, width: 8, sourceId: 'a' }, { ...near, chainage: geodesicDistance(source, near), width: 8, sourceId: 'a' }] });
describe('G02/G03 geodesy and source route', () => {
  it('WGS84 equator axes and metre radius agree', () => {
    expect(geodeticToEcef({ lat: 0, lon: 0, height: 0 })).toEqual({ x: 6378137, y: 0, z: 0 });
    expect(geodesicDistance({lat: 0, lon: 0}, {lat: 0, lon: 1})).toBeCloseTo(111319.490793, 4);
  });
  it('round trips coast-to-coast geodetic values without float truncation', () => {
    for (const p of [source, {lat:46.2,lon:-63.2,height:15},{lat:51.4,lon:-116.2,height:1583},{lat:0,lon:0,height:0}]) {
      const q = ecefToGeodetic(geodeticToEcef(p));
      expect(q.lat).toBeCloseTo(p.lat, 9); expect(q.lon).toBeCloseTo(p.lon, 9); expect(q.height).toBeCloseTo(p.height, 5);
    }
  });
  it('uses east/up/north coordinates, not degrees as metres', () => {
    const f = new LocalFrame(source); const q = f.toLocal(near);
    expect(q.x).toBeGreaterThan(70); expect(q.x).toBeLessThan(75); expect(q.y).toBeCloseTo(1, 2);
    const r=f.toGlobal(q); expect(r.lat).toBeCloseTo(near.lat,9);expect(r.lon).toBeCloseTo(near.lon,9);
  });
  it('preserves global samples and chainage after repeated rebasing', () => {
    const route = new WorldRoute(fixture()); const before=route.sample(route.length/2);
    for(let i=0;i<100;i++) route.rebase(i%2?source:near);
    const after = route.sample(route.length/2);
    expect(after.chainage).toBe(before.chainage);expect(after.lat).toBe(before.lat);expect(after.lon).toBe(before.lon);
  });
  it('rejects compressed scale, nonmonotonic, nonfinite and missing provenance', () => {
    const a=fixture();a.points[1]!.chainage/=2;expect(()=>validateRoute(a)).toThrow(/scale/);
    const b=fixture();b.points[1]!.chainage=0;expect(()=>validateRoute(b)).toThrow(/monotonic/);
    const c=fixture();c.points[1]!.lat=NaN;expect(()=>validateRoute(c)).toThrow(/coordinate/);
    const d=fixture();d.points[1]!.sourceId='';expect(()=>validateRoute(d)).toThrow(/sample/);
  });
  it('accepts a national offset only on a locally zero-based development excerpt', () => {
    const data = { ...fixture(), nationalChainageOffsetMetres: 73076.92307692308 };
    const route = new WorldRoute(data);
    expect(route.sample(0).chainage).toBe(0);
    expect(route.length).toBe(data.points[1]!.chainage);
    expect(() => new WorldRoute({ ...data, fullRouteComplete: true })).toThrow(/offset/);
    for (const nationalChainageOffsetMetres of [-1, Infinity, Number.MAX_SAFE_INTEGER]) {
      expect(() => new WorldRoute({ ...data, nationalChainageOffsetMetres })).toThrow(/offset/);
    }
  });
  it('projects to adjacent canonical progress and gives signed lateral offset', () => {
    const route=new WorldRoute(fixture());const s=route.sample(route.length/2);
    expect(route.project(s.x,s.z).chainage).toBeCloseTo(route.length/2,5);
    expect(route.project(s.x,s.z-3).lateral).toBeCloseTo(3,4);
    expect(()=>route.project(s.x,s.z,10000,10)).toThrow(/nearby/);
  });
  it('loads and validates the actual acquired NRN geometry, with honest incomplete status', () => {
    const m=JSON.parse(readFileSync('public/world/route-manifest.json','utf8'));
    const data=JSON.parse(readFileSync('public'+m.route.url,'utf8'));
    const route = new WorldRoute(data);
    expect(route.length).toBeGreaterThan(7900);expect(route.length).toBeLessThan(7930);
    expect(route.fullRouteComplete).toBe(false);
    expect(route.points[0]!.lat).toBeCloseTo(49.37332865898518,9);
    expect(new Set(route.points.map(p=>p.sourceId)).size).toBeGreaterThan(20);
    // Regression GIS-001: DTM bridge depressions once created a 92.7% grade.
    const grades=route.points.slice(1).map((p,i)=>Math.abs((p.height-route.points[i]!.height)/(p.chainage-route.points[i]!.chainage)));
    expect(Math.max(...grades)).toBeLessThan(0.15);
    const bridge=route.sample(5050);expect(bridge.height).toBeGreaterThan(140);expect(bridge.height).toBeLessThan(148);
  });
  it('requires source-backed negative-chainage grid support to meet the unchanged start exactly', () => {
    const manifest=JSON.parse(readFileSync('public/world/route-manifest.json','utf8'));
    const data:RoutePackage=JSON.parse(readFileSync('public'+manifest.route.url,'utf8'));
    expect(data.startApproach?.[0]?.chainage).toBe(-16);
    expect(data.startApproach?.[0]?.sourceId).toContain('a81bcf94294c11de879f000ea65e52d8:47277');
    expect(new WorldRoute(data).points[0]!.chainage).toBe(0);
    const wrongHeight=structuredClone(data);wrongHeight.startApproach!.at(-1)!.height+=.01;
    expect(()=>validateRoute(wrongHeight)).toThrow(/meet canonical/);
    const wrongScale=structuredClone(data);wrongScale.startApproach![0]!.chainage=-32;
    expect(()=>validateRoute(wrongScale)).toThrow(/scale/);
    const noSource=structuredClone(data);noSource.startApproach![0]!.sourceId='';
    expect(()=>validateRoute(noSource)).toThrow(/approach sample/);
  });
});
describe('G03 terrain and package integrity', () => {
  it('samples the same terrain triangles, rejects positions outside terrain', () => {
    const t=new TerrainGrid({schemaVersion:1,id:'test',sourceId:'test',origin:source,columns:2,rows:2,positions:[0,0,0,10,2,0,0,4,10,10,10,10],waterLevelLocal:-1,heightDatum:'test',nativeResolutionMetres:10,renderGridSpacingMetres:[10,10]});
    expect(t.sampleHeight(2,2)).toBeCloseTo(1.2);expect(t.sampleHeight(8,8)).toBeCloseTo(7.2);expect(t.sampleHeight(-5,0)).toBeUndefined();
  });
  it('does not extrapolate fine-source ground or accept conflicting source observations', () => {
    const data={schemaVersion:1 as const,id:'test',sourceId:'test',origin:source,columns:2,rows:2,positions:[0,0,0,10,2,0,0,4,10,10,10,10],waterLevelLocal:-1,heightDatum:'test',nativeResolutionMetres:10,renderGridSpacingMetres:[10,10],corridorGround:{sourceId:'survey-fixture',points:[2.123,9,4.567]}};
    const terrain=new TerrainGrid(data);
    expect(terrain.sourceCorridorHeight(2.123,4.567)).toBe(9);
    expect(terrain.sourceCorridorHeight(2.125,4.567)).toBeUndefined();
    data.corridorGround.points.push(2.123,10,4.567);
    expect(()=>new TerrainGrid(data)).toThrow(/Conflicting/);
  });
  it('fails closed on modified world bytes and missing data rather than accepting HTML',async()=>{
    const bytes=new TextEncoder().encode('{"hello":1}').buffer;const hash=await sha256(bytes);
    const fake=async()=>new Response(bytes);
    expect(await fetchVerifiedJson({url:'/world/a.json',sha256:hash,bytes:bytes.byteLength},fake as typeof fetch)).toEqual({hello:1});
    await expect(fetchVerifiedJson({url:'/world/a.json',sha256:'0'.repeat(64),bytes:bytes.byteLength},fake as typeof fetch)).rejects.toThrow(/checksum/);
    await expect(fetchVerifiedJson({url:'/world/a.json',sha256:hash,bytes:bytes.byteLength},(async()=>new Response('missing',{status:404})) as typeof fetch)).rejects.toThrow(/unavailable/);
  });
  it('evicts unpinned packages and stops when collision data is missing',async()=>{
    const bytes=new TextEncoder().encode('{}').buffer;const hash=await sha256(bytes);
    const cache=new WorldPackageCache(2,(async()=>new Response(bytes)) as typeof fetch);
    const a={id:'a',url:'/world/a',sha256:hash,bytes:2,start:0,end:1000};const b={...a,id:'b',url:'/world/b',start:1000,end:2000};
    expect(cache.readiness([a],0,20).ready).toBe(false);
    await cache.load(a);expect(cache.readiness([a],0,20).ready).toBe(true);
    await expect(cache.load(b)).rejects.toThrow(/Pinned/);
    cache.pin([]);await cache.load(b);expect(cache.has('a')).toBe(false);expect(cache.usedBytes).toBe(2);
    expect(cache.readiness([b],5000,20).ready).toBe(false);
  });
});
