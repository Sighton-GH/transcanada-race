import {expect,it,vi} from 'vitest';
import {roadLinkData} from '../src/world/road-link-data';
import {crossingsOver,gorePlaces,linkCrossingsOver,linkNoses,linkPlans,roadLinkGroups} from '../src/world/road-links';
import {WorldRoute} from '../src/world/route';
import {trials} from '../src/trials/pack-3';
import {raceWorld} from './support/ground-tiles';

it('loads precise crossings and gore locations for every verified route without planning the whole race first',async()=>{
 const world=await raceWorld();
 const checks=world.sections.map(({world:{route}})=>{
  const source=roadLinkData(route.id)?.precomputed;
  expect(source).toEqual({packageSha256:route.verifiedPackageSha,roads:trials.roads,ends:trials.ends});
  expect(route.verifiedPackageSha).toMatch(/^[0-9a-f]{64}$/);
  const sample=vi.spyOn(route,'sample'),start=performance.now();
  const over=linkCrossingsOver(route),noses=linkNoses(route),ms=performance.now()-start;
  expect(sample).not.toHaveBeenCalled();sample.mockRestore();
  return {route,over,noses,ms};
 });
 let groups=0,over=0,noses=0;
 for(const {route,over:cachedOver,noses:cachedNoses,ms} of checks){
  const plans=linkPlans(route),specs=roadLinkGroups(route),ordered=specs.flatMap(g=>plans.filter(p=>p.spec===g));
  expect(cachedOver).toEqual(ordered.flatMap(p=>crossingsOver(route,p)));
  expect(cachedNoses).toEqual(ordered.flatMap(p=>gorePlaces(route,p)));
  groups+=specs.length;over+=cachedOver.length;noses+=cachedNoses.length;
  console.log({route:route.id,groups:specs.length,metadataMs:ms,over:cachedOver.length,noses:cachedNoses.length});
 }
 expect(groups).toBeGreaterThan(900);expect(over).toBeGreaterThan(100);expect(noses).toBeGreaterThan(100);
},90000);

it('recomputes an unverified route or a mismatched diagnostic geometry instead of trusting its package ID',async()=>{
 const {world:{route}}=(await raceWorld()).sections[2]!;
 const unverified=new WorldRoute(route.data,route.source),sample=vi.spyOn(unverified,'sample');
 expect(unverified.verifiedPackageSha).toBeUndefined();
 expect(linkCrossingsOver(unverified)).toEqual(linkCrossingsOver(route));expect(sample).toHaveBeenCalled();sample.mockRestore();
 const alternate=new WorldRoute(route.data,route.source,[],route.verifiedPackageSha),probe=vi.spyOn(alternate,'sample'),before=trials.roads;
 try{trials.roads='now';linkCrossingsOver(alternate);expect(probe).toHaveBeenCalled();}finally{trials.roads=before;probe.mockRestore();}
},60000);
