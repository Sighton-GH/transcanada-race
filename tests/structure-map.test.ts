import { expect, it } from 'vitest';
import { raceWorld } from './support/ground-tiles';
import { tunnelSpans } from '../src/world/tunnel-lining';
import { portals } from '../src/world/generated/canyon-tunnels';
import { rivers } from '../src/world/generated/river-structures';
import { sheds } from '../src/world/generated/pass-structures';
import { canyon } from '../src/world/generated/canyon-structures';
// @ts-expect-error OSM source.
import { roads } from '../scripts/east-structures.mjs';

it('uses corrected China Bar portals and retains the roof shadows on the joined route',async()=>{
  const race=await raceWorld();
  const spans=tunnelSpans(race.route);
  expect(spans.slice(0,7)).toEqual(portals.map(p=>[p.from+race.sections[1]!.offsetM,p.to+race.sections[1]!.offsetM]));
  expect(spans.slice(7)).toEqual(sheds.map(p=>[p.from+race.sections.at(-2)!.offsetM,p.to+race.sections.at(-2)!.offsetM]));
});

it('covers audited OSM highway spans once at their geographic position',async()=>{
  const race=await raceWorld();
  const ways=roads();
  const map: Record<string,number> = {
    'Jackass Mountain':1476348744,'Monte Creek':121055191,Clanwilliam:122574742,
    'Quartz Creek':1230740031,Yoho:154714220,'Kicking Horse cantilever':1364242352,Park:154721986,
    BIGHORN:498383450,FRENCHMANS:498383456,BLACKWALL:1228968365,'MARMOT VIADUCT':498383451,
  };
  for(const [name,id] of Object.entries(map)){
    const way=ways.find((w:{id:number})=>w.id===id);
    expect(way.tags.bridge).toBeTruthy();
    const records=race.sections.flatMap(({world:{route}},i)=>{
      const spans=[...(rivers[route.id]??[]),...(i===race.sections.length-1?canyon.decks:[])];
      return spans.filter(d=>d.name===name).map(d=>({route,d}));
    });
    expect(records,name).toHaveLength(1);
    const {route,d}=records[0]!;
    const points=way.points.map(([lat,lon]:number[])=>route.frame.toLocal({lat:lat!,lon:lon!,height:route.sample(d.from).height}));
    // OSM joins some viaducts and their main bridge. Require actual overlap,
    // allowing for the old road at Quartz Creek being displaced by 159 m.
    const near=points.map((p:{x:number;z:number})=>route.project(p.x,p.z,(d.from+d.to)/2,800));
    expect(near.some((p:{distance:number;chainage:number})=>p.distance<(name==='Quartz Creek'?180:100)&&p.chainage>=d.from-25&&p.chainage<=d.to+25),name).toBe(true);
  }
  const ids=sheds.flatMap(d=>d.ids);
  expect(new Set(ids).size).toBe(ids.length);
  for(const w of ways) if(w.tags.tunnel==='avalanche_protector')expect(ids).toContain(w.id);
},30000);
