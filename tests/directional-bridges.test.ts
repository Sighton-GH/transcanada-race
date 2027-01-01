import {highwayFence} from '../src/app/tile-land';
import {expect,it} from 'vitest';
import {raceWorld,drawnTiles} from './support/ground-tiles';
import {directionalBridges} from '../src/world/generated/river-structures';
import {deckBoundaryStations,mappedDeckSides,railUnderDirectionalDeck} from '../src/world/directional-bridges';
import {westboundAt} from '../src/world/westbound';
import {carriagewayLayout} from '../src/world/carriageway';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {highwayBridgeAt} from '../src/world/road-links';
import {BridgeJoints,expansionStations} from '../src/render/look/bridge-joints';

it('keeps the two OSM carriageways and their exact joints distinct in both section and joined frames',async()=>{
 const race=await raceWorld(),sec=race.sections.at(-1)!,route=sec.world.route,pairs=directionalBridges[route.id]!;
 expect(pairs).toHaveLength(3);
 for(const p of pairs){
  expect(p.east.from).not.toBe(p.west.from);expect(p.east.to).not.toBe(p.west.to);
  const first=Math.min(p.east.from,p.west.from),last=Math.max(p.east.to,p.west.to);
  for(const s of [p.from,(first+Math.max(p.east.from,p.west.from))/2,(Math.max(p.east.from,p.west.from)+Math.min(p.east.to,p.west.to))/2,(last+Math.min(p.east.to,p.west.to))/2,p.to]){
   const expected={east:p.east.from<=s&&s<=p.east.to,west:p.west.from<=s&&s<=p.west.to};
   expect(mappedDeckSides(route,s)).toEqual(expected);expect(mappedDeckSides(race.route,s+sec.offsetM)).toEqual(expected);
   expect(route.sample(s).structure).toBe(expected.east?'bridge':'road');
   if(expected.east||expected.west)expect(highwayBridgeAt(route,s)).toBe(true);
  }
  for(const [side,d] of [['east',p.east],['west',p.west]] as const){
   for(const [edge,inside,outside] of [[d.from,d.from+.001,d.from-.001],[d.to,d.to-.001,d.to+.001]]){
    expect(mappedDeckSides(race.route,edge!+sec.offsetM)?.[side]).toBe(true);
    expect(mappedDeckSides(race.route,inside!+sec.offsetM)?.[side]).toBe(true);
    expect(mappedDeckSides(race.route,outside!+sec.offsetM)?.[side]??false).toBe(false);
   }
  }
  expect(deckBoundaryStations(route,p.from,p.to,'east')).toEqual([p.east.from,p.east.to]);
  expect(expansionStations(route,(p.east.from+p.east.to)/2).sort((a,b)=>a-b)).toEqual([p.east.from,p.east.to]);
  const centre=(p.east.from+p.east.to)/2,joints=new BridgeJoints();joints.update(route,centre,{x:0,z:0});
  const westEnds=[p.west.from,p.west.to].map(s=>westboundAt(route,s)!);
  for(const v of [joints.c,joints.d])expect(westEnds.some(w=>Math.hypot(v[0]-w.x,v[1]-w.z)<.001)).toBe(true);
  expect(joints.widths[2]).toBeLessThan(10);expect(joints.widths[3]).toBeLessThan(10);
  const fences=highwayFence(route,[p.from-20,p.to+20],sec.offsetM);
  for(const [side,d] of [[1,p.east],[-1,p.west]] as const){
   const stations=fences.filter(f=>f.id?.startsWith(side+':')).map(f=>f.index!*1.5);
   expect(stations.some(s=>s>=d.from&&s<=d.to)).toBe(false);
   expect(stations.some(s=>s<d.from)).toBe(true);expect(stations.some(s=>s>d.to)).toBe(true);
  }
 }
 for(const p of pairs.slice(0,2)){
  expect(p.rail.length).toBeGreaterThan(0);
  for(const [ax,az,bx,bz] of p.rail)expect(railUnderDirectionalDeck(route,(ax+bx)/2,(az+bz)/2,(p.from+p.to)/2)).toBe(true);
 }
},30000);
it('streams both deck lanes, cap/soffit surfaces and an open median on each mapped crossing',async()=>{
 const race=await raceWorld(),sec=race.sections.at(-1)!,pairs=directionalBridges[sec.world.route.id]!;
 const {tiles}=await drawnTiles(pairs.map(p=>[p.from+sec.offsetM-30,p.to+sec.offsetM+30] as const));
 const surfaces=tiles.flatMap(t=>t.surfaces.filter(s=>['road','terrain','structure'].includes(s.kind)).map(s=>({kind:s.kind,anchor:t.anchor,sampler:new SurfaceSampler([s],16)})));
 const sample=(kind:string,x:number,z:number,low:number,high:number)=>surfaces.filter(t=>t.kind===kind).some(t=>t.sampler.sampleHeight(x-t.anchor.x,z-t.anchor.z,low-t.anchor.y,high-t.anchor.y)!==undefined);
 const missing:unknown[]=[],obstructed:unknown[]=[],median:unknown[]=[];let n=0;
 for(const p of pairs){
  for(const [direction,d] of [['east',p.east],['west',p.west]] as const){
   for(const s0 of [d.from+3,(d.from+d.to)/2,d.to-3]){
    const s=s0+sec.offsetM,car=direction==='east'?race.route.sample(s):westboundAt(race.route,s)!;
    const sign=direction==='east'?1:-1;
    for(const l of carriagewayLayout(car.width).laneCentresM){
     const x=car.x+Math.cos(car.heading)*l*sign,z=car.z-Math.sin(car.heading)*l*sign;
     if(!sample('road',x,z,car.y-.8,car.y+.8)||!sample('structure',x,z,car.y-5,car.y-.6))missing.push({direction,s0,l});
     if(sample('terrain',x,z,car.y+.15,car.y+10))obstructed.push({direction,s0,l});n++;
    }
   }
  }
  const s=(Math.max(p.east.from,p.west.from)+Math.min(p.east.to,p.west.to))/2+sec.offsetM,e=race.route.sample(s),w=westboundAt(race.route,s)!;
  const x=(e.x+w.x)/2,z=(e.z+w.z)/2,y=Math.min(e.y,w.y);
  if(sample('structure',x,z,y-5,y+.7))median.push({s});
 }
 console.log({n,missing,obstructed,median});expect(missing).toEqual([]);expect(obstructed).toEqual([]);expect(median).toEqual([]);expect(n).toBeGreaterThan(30);
},240000);
