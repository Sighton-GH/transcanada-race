import {expect,it} from 'vitest';
import {raceWorld} from './support/ground-tiles';
import {linkPlans,linkPavementAt} from '../src/world/road-links';
import {launch} from '../src/world/link-profile';

it('keeps the grade and shared pavement continuous at mapped ramp noses that join another ramp',async()=>{
 const world=await raceWorld(),issues:unknown[]=[];let probes=0;
 for(const sample of [
  {route:'hwy1-cache-creek-kamloops-dev-v1',group:'367-77557',link:'r15',host:'r16',before:1.17589},
 ]){
  const route=world.sections.find(s=>s.world.route.id===sample.route)!.world.route,g=linkPlans(route).find(x=>x.spec.id===sample.group)!,plan=g.links.find(x=>x.spec.id===sample.link)!,host=g.links.find(x=>x.spec.id===sample.host)!;
  expect(plan).toBeDefined();expect(host).toBeDefined();
  const {rows,spec}=plan,againstStart=!!spec.startsOn,step=againstStart?-1:1,noseIndex=againstStart?rows.findIndex(r=>r.beside):rows.map(r=>r.beside).lastIndexOf(true),nose=rows[noseIndex]!;
  expect(nose?.beside).toBe(true);
  const both=[launch(rows,100),launch(rows,100,true)],worst=Math.max(...both.map(v=>v.worst));
  const h=rows[noseIndex+step]!,prev=rows[noseIndex-step]!,before=(nose.y-prev.y)/Math.abs(nose.u-prev.u),after=(h.y-nose.y)/Math.abs(h.u-nose.u);
  expect(worst,JSON.stringify({sample,both,before,after})).toBeLessThan(.3);
  expect(worst).toBeLessThan(sample.before*.5);
  console.log({id:sample.link,worst,before,after});
  for(let i=noseIndex+step;rows[i]&&!rows[i]!.beside;i+=step){
   const r=rows[i]!;if(Math.abs(r.u-nose.u)>30||r.bridge||r.hideAll)break;
   for(const o of [r.left,r.laneLeft,0,r.laneRight,r.right]){
    const y=r.y+r.tilt*o;
    for(const hit of linkPavementAt(route,r.x+r.nx*o,r.z+r.nz*o,r.s,.3).filter(v=>v.plan===host&&!v.row.bridge)){
     probes++;const gap=Math.abs(hit.y-y);if(gap>.18)issues.push({link:sample.link,i,o,gap});
    }
   }
  }
 }
 console.log({probes,issues});expect(probes).toBeGreaterThan(5);expect(issues).toEqual([]);
},60000);
