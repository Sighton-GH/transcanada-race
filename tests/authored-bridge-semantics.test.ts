import { expect,it } from 'vitest';
import { raceWorld } from './support/ground-tiles';
import { mappedDeckSides } from '../src/world/directional-bridges';
import { rivers } from '../src/world/generated/river-structures';
import { canyon,canyonRoute } from '../src/world/generated/canyon-structures';
import { highwayBridgeAt } from '../src/world/road-links';
import { addedBridges } from '../src/world/road-link-data';
import { expansionStations } from '../src/render/look/bridge-joints';
it('uses the same authored bridge spans for road queries and drawn infrastructure, locally and on the joined route',async()=>{
 const race=await raceWorld();
 let checked=0,expanded=0;
 for(const section of race.sections){
  const r=section.world.route;
  for(const d of [...(rivers[r.id]??[]),...(r.id===canyonRoute?canyon.decks:[])]){
   for(const s of [d.from+.02,(d.from+d.to)/2,d.to-.02]){
    const expected=mappedDeckSides(r,s)?.east===false?'road':'bridge';
    expect(r.sample(s).structure,d.name).toBe(expected);
    expect(race.route.sample(section.offsetM+s).structure,d.name).toBe(expected);
    expect(highwayBridgeAt(r,s),d.name).toBe(true);checked++;
   }
   if(!mappedDeckSides(r,d.from)&&r.sample(d.from-.02).structure!=='bridge'){
    expect(expansionStations(r,d.from)).toContain(d.from);expanded++;
   }
  }
 }
 expect(checked).toBeGreaterThan(75);expect(expanded).toBeGreaterThan(0);
});
it('the local-road compiler can reset inferred bridges without erasing surveyed highway spans',async()=>{
 const race=await raceWorld(),r=race.sections.at(-1)!.world.route;
 const d=rivers[r.id]!.find(d=>d.source==='OSM 1028559017/1028559015')!;
 // The source package stays intact: raw structure flags end before the full mapped bridge.
 expect(r.source.data.points.some(p=>p.chainage>d.from+5&&p.chainage<d.to-5&&p.structure==='road')).toBe(true);
 try {
  r.addedBridges=[];
  expect(r.sample(d.to-2).structure).toBe('bridge');
  const s=900;expect(r.sample(s).structure).toBe('road');
  r.addedBridges=[[s-3,s+3],[s+2,s+5]];
  expect(r.sample(s+4).structure).toBe('bridge');
  expect(r.addedBridges).toContainEqual([s-3,s+5]);
  expect(r.sample(d.to-2).structure).toBe('bridge');
 } finally { r.addedBridges=addedBridges(r.id); }
});
