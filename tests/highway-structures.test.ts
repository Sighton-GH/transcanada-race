/**
 * Overpasses, the Cassiar Tunnel and the big bridges' superstructures (src/world/highway-structures.ts),
 * built from the BC MoTI road structure inventory (scripts/highway-structures.mjs).
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { partitionStreamedSurface, THIN_PARTITION } from '../src/render/mesh-geometry';
import { crossSection,INSIDE_SHOULDER_M,OUTSIDE_SHOULDER_M } from '../src/world/carriageway';
import { loadWorld } from '../src/world/load-world';
import { oppositeAt } from '../src/world/medians';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import type { WorldRoute } from '../src/world/route';
import { THIN_LINE_U } from '../src/world/thin-members';
import { buildStructureTile, coveredSpans, nearHighwayStructure, OVERPASS_CLEARANCE_M, overpassPlans, signatureBridgesFor, TUNNEL_CEILING_M, twinPortalBoxes, twinTunnelCover } from '../src/world/highway-structures';
// @ts-expect-error JavaScript build script without types
import { hopeStructures, moduleSource, OUTPUT, SOURCE } from '../scripts/highway-structures.mjs';
import { HOPE_ROUTE_ID } from '../src/world/highway-lanes';
import { registerRoadLinks } from '../src/world/road-link-data';

// The game draws the mapped ramps and crossroads here (tests/road-links*.test.ts, tests/mapped-ramp-drive.test.ts);
// this file holds the modelled ones to their rules, which a route without mapped roads still gets.
registerRoadLinks({ routeId: HOPE_ROUTE_ID, groups: null });

const folder = 'assets/geodata/hope-drive/world';
afterEach(() => vi.unstubAllGlobals());
let cached: WorldRoute | undefined;
async function hope(): Promise<WorldRoute> {
  if (cached) return cached;
  const fetcher: typeof fetch = async input => new Response(Uint8Array.from(readFileSync(join(folder, String(input).slice('/world/'.length)))));
  vi.stubGlobal('fetch', fetcher);
  cached = (await loadWorld(fetcher, 'hope-preview')).route;
  return cached;
}

describe('generated structure list', () => {
  it('is up to date with the inventory source and the route', () => {
    const source = JSON.parse(gunzipSync(readFileSync(SOURCE)).toString());
    expect(readFileSync(OUTPUT, 'utf8')).toBe(moduleSource(hopeStructures(source)));
  });
  it('finds the overpasses and the Cassiar Tunnel on the Horseshoe Bay to Hope route', () => {
    const source = JSON.parse(gunzipSync(readFileSync(SOURCE)).toString());
    const { overpasses, tunnels } = hopeStructures(source);
    expect(overpasses.length).toBeGreaterThan(80);
    expect(tunnels).toHaveLength(1);
    expect(tunnels[0].name).toBe('Cassiar Tun');
    expect(tunnels[0].fromM).toBeGreaterThan(25100); expect(tunnels[0].toM).toBeLessThan(25860);
    // Road, footbridge, rail and SkyTrain decks, every one with a name, skew and width.
    for (const kind of ['road', 'pedestrian', 'rail', 'transit']) expect(overpasses.some((o: { kind: string }) => o.kind === kind)).toBe(true);
    for (const o of overpasses) { expect(o.widthM).toBeGreaterThanOrEqual(3); expect(o.skewDeg).toBeGreaterThan(0); expect(o.skewDeg).toBeLessThan(180); }
    // The highway's own bridges (creeks, rivers) are not overpasses.
    expect(overpasses.some((o: { name: string }) => /Creek|River|Canal|Ironworkers|Port Mann/i.test(o.name))).toBe(false);
  });
});

describe('overpasses', () => {
  it('clear both carriageways by the modelled height and keep piers and abutments off the pavement', async () => {
    const route = await hope();
    const plans = overpassPlans(route);
    // Decks at modelled interchange crossroads give way to the interchange's own bridge.
    expect(plans.length).toBeGreaterThan(55);
    for (const plan of plans) {
      // Highest highway pavement under the deck, across both carriageways and the deck's width.
      let highest = -Infinity;
      for (let r = plan.r0; r <= plan.r1; r += 1) for (const w of [-plan.half, 0, plan.half]) {
        const lateral = r * plan.sin, s = plan.spec.chainageM + r * plan.cos + w / plan.sin, f = route.sample(Math.max(0, Math.min(route.length, s)));
        const c = crossSection(f.width), o = oppositeAt(route, f.chainage, f.width);
        if (lateral > o.vergeOuterM && lateral < c.vergeRightM) highest = Math.max(highest, f.y + ROAD_SURFACE_RISE_M);
      }
      expect(plan.undersideY - highest, plan.spec.name).toBeGreaterThan(OVERPASS_CLEARANCE_M - .3);
      // Piers stand on the median or beyond the verges; abutments beyond the verges.
      const c = crossSection(route.sample(plan.spec.chainageM).width), o = oppositeAt(route, plan.spec.chainageM, route.sample(plan.spec.chainageM).width);
      for (const r of plan.piers) {
        const d = r * plan.sin, onMedian = d < c.pavedLeftM && d > o.pavedInnerM, outside = d > c.vergeRightM || d < o.vergeOuterM;
        expect(onMedian || outside, `${plan.spec.name} pier at ${d.toFixed(1)}`).toBe(true);
      }
      expect(plan.r1 * plan.sin).toBeGreaterThan(c.vergeRightM + 5);
      expect(plan.r0 * plan.sin).toBeLessThan(o.vergeOuterM - 5);
    }
  });

  it('builds each deck in the tile that holds its crossing, with deck, parapets, abutments and fills', async () => {
    const route = await hope();
    const plan = overpassPlans(route).find(p => /Gilmore/.test(p.spec.name))!;
    const tile = buildStructureTile({ route, anchor: { x: 0, y: 0, z: 0 }, interval: [plan.spec.chainageM - 200, plan.spec.chainageM + 200] });
    expect(tile.stats.overpasses).toBeGreaterThan(0);
    expect(tile.structure.indices.length).toBeGreaterThan(600);
    expect(tile.steel.indices.length).toBeGreaterThan(0);
    // Nothing of a deck hangs into the clear height over the lanes.
    const p = tile.structure.positions;
    for (let i = 0; i < p.length; i += 3) {
      const at = route.project(p[i]!, p[i + 2]!, plan.spec.chainageM, 300);
      const c = crossSection(at.sample.width);
      if (at.lateral > c.pavedLeftM && at.lateral < c.pavedRightM && p[i + 1]! > at.sample.y + 1) expect(p[i + 1]! - at.sample.y).toBeGreaterThan(OVERPASS_CLEARANCE_M - .4);
    }
    // The next tile does not build it again.
    const next = buildStructureTile({ route, anchor: { x: 0, y: 0, z: 0 }, interval: [plan.spec.chainageM + 200, plan.spec.chainageM + 600] });
    expect(next.stats.overpasses).toBe(overpassPlans(route).filter(o => o.spec.chainageM >= plan.spec.chainageM + 200 && o.spec.chainageM < plan.spec.chainageM + 600).length);
    expect(nearHighwayStructure(route, plan.ox, plan.oz)).toBe(true);
  });
});

describe('Cassiar Tunnel', () => {
  it('is a covered twin box with both carriageways inside and portals at both ends', async () => {
    const route = await hope();
    const spans = coveredSpans(route);
    expect(spans).toHaveLength(1);
    const [from, to] = spans[0]!;
    expect(to - from).toBeGreaterThan(700);
    // The other direction keeps its carriageway through the tunnel.
    for (let s = from + 10; s < to; s += 50) expect(route.hasOppositeCarriageway(s)).toBe(true);
    const tile = buildStructureTile({ route, anchor: { x: 0, y: 0, z: 0 }, interval: [from - 100, to + 100] });
    expect(tile.stats.portals).toBe(2);
    expect(tile.stats.tunnelRows).toBeGreaterThan(140);
    // Ceiling over the lanes at the modelled height; earth cover over the roof.
    const mid = route.sample((from + to) / 2);
    let ceiling = Infinity;
    const p = tile.structure.positions;
    for (let i = 0; i < p.length; i += 3) if (Math.hypot(p[i]! - mid.x, p[i + 2]! - mid.z) < 20 && p[i + 1]! > mid.y + 4.5) ceiling = Math.min(ceiling, p[i + 1]!);
    expect(ceiling - mid.y).toBeCloseTo(TUNNEL_CEILING_M + ROAD_SURFACE_RISE_M, 0);
    // The earth over it is part of the tile's one ground surface (corridor-ground.ts), made to this height.
    const cover = twinTunnelCover(route, from + 3, to - 3).filter(r => Math.hypot((r.lx + r.rx) / 2 - mid.x, (r.lz + r.rz) / 2 - mid.z) < 25);
    expect(cover.length).toBeGreaterThan(1);
    for (const r of cover) expect(Math.min(r.ly, r.ry) - mid.y).toBeGreaterThan(TUNNEL_CEILING_M + .5);
    expect(twinPortalBoxes(route)).toHaveLength(2);
  });
});

describe('Port Mann and Second Narrows', () => {
  it('stands the Port Mann towers in the median and hangs the Second Narrows truss under the deck', async () => {
    const route = await hope();
    const [portMann, secondNarrows] = [...signatureBridgesFor(route)].sort((a, b) => b.fromM - a.fromM);
    expect(portMann!.kind).toBe('cable-stayed');
    if(portMann!.kind==='cable-stayed'){
      const reference=[[49.219982,-122.813144],[49.215887,-122.811477]] as const;
      for(const [i,[lat,lon]] of reference.entries()){
        const q=route.frame.toLocal({lat,lon,height:0}),station=route.project(q.x,q.z,45500,1800).chainage;
        expect(Math.abs(portMann!.towersM[i]!-station)).toBeLessThan(15); // bounded source rail-clearance allowance
      }
      expect(portMann!.towersM[1]!-portMann!.towersM[0]!).toBeCloseTo(470,5);
    }
    for (const tower of portMann!.kind === 'cable-stayed' ? portMann!.towersM : []) {
      expect(route.sample(tower).structure).toBe('bridge');
      const tile = buildStructureTile({ route, anchor: { x: 0, y: 0, z: 0 }, interval: [tower - 1, tower + 1] });
      // 18 stays per modeled fan, four planes in both directions.
      expect(tile.steel.indices.length / 3).toBeGreaterThanOrEqual(8 * 18 * 8);
      // The tower through the deck stays within the inside shoulders.
      const f = route.sample(tower), c = crossSection(f.width), o = oppositeAt(route, tower, f.width), p = tile.structure.positions;
      for (let i = 0; i < p.length; i += 3) {
        if (Math.abs(p[i + 1]! - f.y - 1) > 1.5) continue;
        const at = route.project(p[i]!, p[i + 2]!, tower, 50);
        expect(at.lateral).toBeLessThan(c.leftEdgeM); expect(at.lateral).toBeGreaterThan(o.pavedInnerM - (c.leftEdgeM - c.pavedLeftM) + .01);
      }
    }
    // The cables are drawn on their own, so that they stay whole lines from far off: every normal points away from the middle of its cable.
    const towers = portMann!.kind === 'cable-stayed' ? portMann!.towersM : [], hung = buildStructureTile({ route, anchor: { x: 0, y: 0, z: 0 }, interval: [towers[0]! - 1, towers[0]! + 1] }).steel;
    const thin = partitionStreamedSurface('rail', hung.positions, hung.indices, hung.uvs).filter(part => part.key.startsWith(THIN_PARTITION));
    expect(thin.reduce((sum, part) => sum + part.indices.length / 3, 0)).toBe(8 * 18 * 8);
    // Gravel far in the west of a section has texture coordinates as low as a cable's marks, and stays gravel.
    for (const kind of ['shoulder', 'terrain', 'barrier']) expect(partitionStreamedSurface(kind, [0, 0, 0, 0, 0, 1, 1, 0, 0], [0, 1, 2], [-17288, 0, -17288, 1, -17287, 0]).map(part => part.key)).toEqual(['0,0']);
    const key = (p: ArrayLike<number>, i: number) => [0, 1, 2].map(k => p[i * 3 + k]!.toFixed(3)).join();
    const drawn = new Map(thin.flatMap(({ positions, normals, uvs }) => Array.from({ length: positions.length / 3 }, (_, i) => [key(positions, i), { normal: normals.slice(i * 3, i * 3 + 3), u: uvs[i * 2]! }] as const)));
    const p = hung.positions, ends = Array.from({ length: p.length / 12 }, (_, i) => i * 4).filter(i => hung.uvs[i * 2]! < THIN_LINE_U); // Four corners at each end of a cable.
    expect(ends).toHaveLength(2 * 8 * 18);
    for (const first of ends) for (let i = first; i < first + 4; i++) {
      const out = [0, 1, 2].map(k => p[i * 3 + k]! - (p[first * 3 + k]! + p[first * 3 + 3 + k]! + p[first * 3 + 6 + k]! + p[first * 3 + 9 + k]!) / 4), { normal, u } = drawn.get(key(p, i))!;
      expect(THIN_LINE_U - u).toBeCloseTo(.08, 6); expect(out.reduce((sum, value, k) => sum + value * normal[k]!, 0) / Math.hypot(...out)).toBeGreaterThan(.9);
    }
    expect(secondNarrows!.kind).toBe('deck-truss');
    const mid = (secondNarrows!.fromM + secondNarrows!.toM) / 2;
    const tile = buildStructureTile({ route, anchor: { x: 0, y: 0, z: 0 }, interval: [secondNarrows!.fromM, secondNarrows!.toM] });
    const s = tile.steel.positions;
    expect(s.length).toBeGreaterThan(0);
    for (let i = 0; i < s.length; i += 3) {
      const at = route.project(s[i]!, s[i + 2]!, mid, 900);
      expect(s[i + 1]!, 'truss below the deck').toBeLessThan(at.sample.y);
    }
  });
  it('anchors all four Port Mann stay planes at the deck edges and clears the modeled travel lanes',async()=>{
    const route=await hope(),bridge=signatureBridgesFor(route).find(b=>b.kind==='cable-stayed')!;
    expect(bridge.cablesPerFan).toBe(18);
    const failures:unknown[]=[];let minimum=Infinity,cables=0;
    for(const tower of bridge.towersM){
      const steel=buildStructureTile({route,anchor:{x:0,y:0,z:0},interval:[tower-1,tower+1]}).steel,p=steel.positions;
      const ends=Array.from({length:p.length/12},(_,i)=>i*4).filter(i=>steel.uvs[i*2]!<THIN_LINE_U);
      const centre=(i:number)=>({x:(p[3*i]!+p[3*i+3]!+p[3*i+6]!+p[3*i+9]!)/4,y:(p[3*i+1]!+p[3*i+4]!+p[3*i+7]!+p[3*i+10]!)/4,z:(p[3*i+2]!+p[3*i+5]!+p[3*i+8]!+p[3*i+11]!)/4});
      const counts=new Map<string,number>();
      for(let i=0;i<ends.length;i+=2){
        const a=centre(ends[i]!),b=centre(ends[i+1]!),at=route.project(b.x,b.z,tower,300),east=crossSection(at.sample.width),west=oppositeAt(route,at.chainage,at.sample.width);
        const expected=[west.vergeOuterM+.12,west.pavedInnerM+.18,east.vergeLeftM+.12,east.vergeRightM-.12];
        const index=expected.reduce((best,value,k)=>Math.abs(value-at.lateral)<Math.abs(expected[best]!-at.lateral)?k:best,0);
        const key=Math.sign(at.chainage-tower)+':'+index;counts.set(key,(counts.get(key)??0)+1);
        if(Math.abs(expected[index]!-at.lateral)>.4)failures.push({anchor:at.lateral,expected:expected[index],tower});
        // Check the cable centreline and its thickness through the actual
        // route's travel-lane envelope, including its diagonal approach.
        for(let j=0;j<=50;j++){
          const t=j/50,x=a.x+(b.x-a.x)*t,z=a.z+(b.z-a.z)*t,y=a.y+(b.y-a.y)*t,q=route.project(x,z,tower+(at.chainage-tower)*t,40);
          const c=crossSection(q.sample.width),w=oppositeAt(route,q.chainage,q.sample.width),l=q.lateral;
          const inLanes=l>=c.leftEdgeM-.1&&l<=c.rightEdgeM+.1||l>=w.pavedOuterM+OUTSIDE_SHOULDER_M-.1&&l<=w.pavedInnerM-INSIDE_SHOULDER_M+.1;
          if(inLanes)minimum=Math.min(minimum,y-q.sample.y-ROAD_SURFACE_RISE_M-.12);
        }
        cables++;
      }
      expect(counts.size).toBe(8);expect([...counts.values()]).toEqual(Array(8).fill(18));
    }
    console.log({cables,minimum,failures});expect(cables).toBe(288);expect(failures).toEqual([]);expect(minimum).toBeGreaterThan(4.8);
  },60000);
  it('keeps the truss whole across the tiles, and off Railway Street, which passes under the start of the bridge', async () => {
    const route = await hope(), bridge = signatureBridgesFor(route).find(b => b.kind === 'deck-truss')!, anchor = { x: 0, y: 0, z: 0 }, size = (from: number, to: number) => buildStructureTile({ route, anchor, interval: [from, to] }).steel.indices.length;
    for (const cut of [23_200, 23_419.5, 23_600]) expect(size(bridge.fromM, cut) + size(cut, bridge.toM)).toBe(size(bridge.fromM, bridge.toM));
    // The street crosses at km 22.89 to 22.92 with its pavement 9 to 12 m under the deck's; the truss is 9 m deep.
    const steel = buildStructureTile({ route, anchor, interval: [bridge.fromM, bridge.fromM + 300] }).steel.positions; expect(steel.length).toBeGreaterThan(0);
    for (let i = 0; i < steel.length; i += 3) expect(route.project(steel[i]!, steel[i + 2]!, bridge.fromM + 100, 400).chainage).toBeGreaterThan(22_922);
  });
});

it('keeps the accelerated vegetation/structure proximity query identical to the exhaustive scan',async()=>{
  const route=await hope(),points:{x:number;z:number}[]=[];
  for(const plan of overpassPlans(route)){
    for(const dx of [-257,-32,0,32,257])for(const dz of [-257,0,257])points.push({x:plan.ox+dx,z:plan.oz+dz});
  }
  for(let s=0;s<route.length;s+=257){
    const p=route.sample(s);
    for(const lateral of [-130,0,130])points.push({x:p.x+Math.cos(p.heading)*lateral,z:p.z-Math.sin(p.heading)*lateral});
  }
  for(const [from,to] of coveredSpans(route)){
    for(let s=from-200;s<=to+200;s+=23){const p=route.sample(s);points.push({x:p.x,z:p.z});}
  }
  for(const {x,z} of points)for(const margin of [-1,0,4,32,33])expect(nearHighwayStructure(route,x,z,margin),`${x},${z},${margin}`).toBe(nearHighwayStructure(route,x,z,margin,false));
},120000);
