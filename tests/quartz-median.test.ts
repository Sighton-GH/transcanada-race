import {expect,it} from 'vitest';import {rivers} from '../src/world/generated/river-structures';import {medianAt,CONCRETE_MEDIAN_M} from '../src/world/medians';import {westboundProfile} from '../src/world/westbound';import {crossSection} from '../src/world/carriageway';import {raceWorld,drawnTiles} from './support/ground-tiles';import {SurfaceSampler} from '../src/world/surface-sampler';
const id='hwy1-revelstoke-golden-dev-v1';
it('uses the sourced concrete median for narrow Quartz project sections without changing the mapped lanes or wide junctions',async()=>{
 const world=await raceWorld(),section=world.sections.find(s=>s.world.route.id===id)!,r=section.world.route,d=rivers[id]!.find(d=>d.name==='Quartz Creek')!,[a,b]=d.concreteMedian!;
 expect(b-a).toBeGreaterThan(4200);expect(b-a).toBeLessThan(4600);let narrow=0,wide=0;
 for(let s=a+100;s<b-100;s+=25){const p=r.sample(s),w=westboundProfile(r.id,s,p.width),m=medianAt(r.id,s);if(!w)continue;expect(m.gapM).toBe(w.gapM);if(w.gapM<CONCRETE_MEDIAN_M){expect(m).toMatchObject({barrier:'concrete',swaleDepthM:0,mappedConcreteCentre:true});narrow++;}else{expect(m.mappedConcreteCentre).toBeUndefined();wide++;}}
 expect(narrow).toBeGreaterThan(80);expect(wide).toBeGreaterThan(10);expect(medianAt(r.id,a-1).mappedConcreteCentre).toBeUndefined();expect(medianAt(r.id,b+1).mappedConcreteCentre).toBeUndefined();
 for(let s=d.from+10;s<d.to-10;s+=20)expect(medianAt(world.route.id,s+section.offsetM).mappedConcreteCentre).toBe(true);
},90000);
it('streams a single solid paved central deck and a centered barrier between the real Quartz lanes',async()=>{
 const world=await raceWorld(),section=world.sections.find(s=>s.world.route.id===id)!,d=rivers[id]!.find(d=>d.name==='Quartz Creek')!,a=section.offsetM+d.from,b=section.offsetM+d.to;
 const {race,tiles}=await drawnTiles([[a-25,b+30]]);const route=race.route;
 const of=(kind:string)=>new SurfaceSampler(tiles.flatMap(t=>t.surfaces.filter(q=>q.kind===kind).map(q=>({positions:Float64Array.from(q.positions,(v,i)=>v+(i%3===0?t.anchor.x:i%3===1?t.anchor.y:t.anchor.z)),indices:q.indices}))),8);
 const road=of('road'),barrier=of('barrier');let checked=0;
 for(let s=a+12;s<b-12;s+=8){const p=route.sample(s),west=westboundProfile(route.id,s,p.width)!;expect(west).toBeDefined();const east=crossSection(p.width),centre=(east.pavedLeftM+west.pavedInnerM)/2;const at=(o:number)=>[p.x+Math.cos(p.heading)*o,p.z-Math.sin(p.heading)*o] as const;
  const top=barrier.sampleHeight(...at(centre));expect(top,`median barrier ${s}`).toBeDefined();expect(top!-p.y).toBeGreaterThan(.45);expect(top!-p.y).toBeLessThan(2);
  for(const o of [centre-.75,centre+.75]){const deck=road.sampleHeight(...at(o));expect(deck,`central deck ${s}/${o}`).toBeDefined();expect(Math.abs(deck!-p.y)).toBeLessThan(.6);}
  for(const o of [east.pavedLeftM+.25,west.pavedInnerM-.25])expect(barrier.sampleHeight(...at(o),p.y+.25,p.y+2)).toBeUndefined();checked++;
 }
 expect(checked).toBeGreaterThan(18);
},120000);
