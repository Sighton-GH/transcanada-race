import { tunnelLightAt, tunnelPieces } from '../src/render/look/tunnels';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
// @ts-expect-error Offline compiler.
import { compile, output } from '../scripts/pass-structures.mjs';
import { sheds } from '../src/world/generated/pass-structures';
import { closedSnowShed,slattedSnowShed } from '../src/world/snow-shed-design';
import {crossSection} from '../src/world/carriageway';
import {oppositeAt} from '../src/world/medians';
import { buildStructureTile } from '../src/world/highway-structures';
import { tunnelSpans } from '../src/world/tunnel-lining';
import { raceWorld } from './support/ground-tiles';

it('merges paired OSM galleries and leaves the downhill side open between supports',async()=>{
  expect(readFileSync(output,'utf8')).toBe(compile());
  expect(sheds).toHaveLength(8);
  const route=(await raceWorld()).sections.at(-2)!.world.route;
  expect(tunnelSpans(route)).toEqual([]);
  for(const {from,to,open,ids} of sheds){
    const anchor=route.sample(from);
    const {structure}=buildStructureTile({route,anchor,interval:[from,to]});
    const p=structure.positions;
    expect(p.length).toBeGreaterThan(0);
    let posts=0;
    for(let i=0;i<p.length;i+=3){
      const q=route.project(anchor.x+p[i]!,anchor.z+p[i+2]!,from,to-from+20);
      const h=anchor.y+p[i+1]!-q.sample.y;
      if(h<5){
        expect(Math.abs(q.lateral)).toBeGreaterThan(q.sample.width/2);
        if(open*q.lateral>0)posts++;
      }
    }
    expect(posts).toBeGreaterThan(0);
    if(!closedSnowShed(ids))expect(posts).toBeLessThan(p.length/12);
  }
},30000);

it('admits light between the columns only where the gallery has an open side',async()=>{
  const race=await raceWorld(), route=race.route, offset=race.sections.at(-2)!.offsetM;
  const pieces=tunnelPieces(route);
  for(const {from,to,open,ids} of sheds){
    const pitch=(to-from)/Math.ceil((to-from)/8);
    const p=route.sample(offset+from+7.5*pitch);
    const at=(d:number)=>tunnelLightAt(pieces,p.x+Math.cos(p.heading)*d,p.y+1,p.z-Math.sin(p.heading)*d).open;
    // Test the two sides of the whole gallery, not two offsets from the
    // eastbound centre (the latter both move when the mapped lane is corrected).
    const divided=route.hasOppositeCarriageway(p.chainage),left=divided?oppositeAt(route,p.chainage,p.width).pavedOuterM+.3:-p.width*.48,right=divided?crossSection(p.width).pavedRightM-.3:p.width*.48;
    const valley=open>0?right:left,hill=open>0?left:right;
    if(closedSnowShed(ids))expect(at(valley),String(from)).toBeLessThan(.02);else if(slattedSnowShed(ids)){expect(at(valley),String(from)).toBeGreaterThan(.12);expect(at(valley),String(from)).toBeLessThan(.5);}else expect(at(valley),String(from)).toBeGreaterThan(.25);
    expect(at(hill),String(from)).toBeLessThan(.02);
  }
});

it('keeps the Single Bench gallery shut on its downslope side as the documented solid concrete wall requires',async()=>{
 const race=await raceWorld(),route=race.route,offset=race.sections.at(-2)!.offsetM,bench=sheds.find(d=>d.ids.includes(305887745))!;
 const p=route.sample(offset+(bench.from+bench.to)/2),pieces=tunnelPieces(route).filter(q=>q.length===bench.to-bench.from&&q.lining==='shed');
 expect(pieces.length).toBeGreaterThan(0);
 expect(pieces.every(q=>q.openSide===0)).toBe(true);
 const at=(d:number)=>tunnelLightAt(pieces,p.x+Math.cos(p.heading)*d,p.y+1,p.z-Math.sin(p.heading)*d).open;
 expect(at(p.width*.48)).toBeLessThan(.02);
 // Sample a bay interior, where an open gallery would have no downhill
 // support below its header. The closed wall must be present even here.
 const local=race.sections.at(-2)!.world.route,pitch=(bench.to-bench.from)/Math.ceil((bench.to-bench.from)/8),s=bench.from+8.5*pitch,anchor=local.sample(s);
 const {structure}=buildStructureTile({route:local,anchor,interval:[s-.25,s+.25]});
 let low=0,high=0;
 for(let i=0;i<structure.positions.length;i+=3){
  const v=structure.positions,q=local.project(anchor.x+v[i]!,anchor.z+v[i+2]!,s,20),h=anchor.y+v[i+1]!-q.sample.y;
  if(q.lateral>crossSection(q.sample.width).pavedRightM){if(h<1)low++;if(h>6)high++;}
 }
 expect(low).toBeGreaterThan(0);expect(high).toBeGreaterThan(0);
},30000);

it('uses timber ventilation slats only in the four documented open Parks Canada galleries',async()=>{
 const race=await raceWorld(),route=race.sections.at(-2)!.world.route;
 for(const {from,to,ids} of sheds){
  const at=(from+to)/2,anchor=route.sample(at),pieces=buildStructureTile({route,anchor,interval:[at-5,at+5]});
  const timber=Reflect.get(pieces,'timber') as {positions:Float32Array;indices:Uint32Array}|undefined;
  const expected=from>=70_000&&!closedSnowShed(ids);
  if(expected){
   expect(timber?.indices.length,String(from)).toBeGreaterThan(0);
   const p=timber!.positions;
   for(let i=0;i<p.length;i+=3){
    const q=route.project(anchor.x+p[i]!,anchor.z+p[i+2]!,at,30);
    expect(q.lateral,String(from)).toBeGreaterThan(crossSection(q.sample.width).pavedRightM);
   }
  }else expect(timber?.indices.length??0,String(from)).toBe(0);
 }
},30000);
