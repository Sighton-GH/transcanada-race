import {expect,it} from 'vitest';
import {raceWorld} from './support/ground-tiles';
import {linkPlans,linkLaneWidthAt,LINK_LANE_M} from '../src/world/road-links';
import {laneCuts} from '../src/world/road-link-meshes';

it('preserves the mapped lane counts along the east Port Mann collector and uses the one-lane arrival',async()=>{
 const race=await raceWorld(),r=race.sections[0]!.world.route;
 const g=linkPlans(r,43500,48600).find(p=>p.spec.id==='44-45279')!;
 const link=g.links.find(l=>l.spec.id==='r310')!;
 expect(link.spec.laneBands?.length).toBeGreaterThan(8);
 for(const [a,b,n] of link.spec.laneBands!)expect(linkLaneWidthAt(link.spec,(a+b)/2)).toBeCloseTo(n*LINK_LANE_M,1);
 const west=g.links.find(l=>l.spec.id==='r303')!;expect(west.spec.laneBands?.length).toBeGreaterThan(8);for(const [a,b,n] of west.spec.laneBands!)expect(linkLaneWidthAt(west.spec,(a+b)/2)).toBeCloseTo(n*LINK_LANE_M,1);
 const cases=[[43850,2],[44000,3],[44300,2],[44510,3],[45000,2],[46000,2],[47000,3],[47700,2],[48000,1]] as const;
 for(const [s,lanes] of cases){
  const row=link.rows.reduce((a,b)=>Math.abs(a.s-s)<Math.abs(b.s-s)?a:b);

  expect(row.laneRight-row.laneLeft,`actual row width at ${s}`).toBeCloseTo(lanes*LINK_LANE_M,1);
  expect(row.right-row.left).toBeGreaterThanOrEqual(lanes*LINK_LANE_M);
 }
 expect(link.joins).toBeDefined();
 const full=link.rows.reduce((a,b)=>Math.abs(a.s-link.joins!.parallelM)<Math.abs(b.s-link.joins!.parallelM)?a:b);
 expect(full.laneRight-full.laneLeft).toBeCloseTo(LINK_LANE_M,0);
 for(const row of link.rows){
  const cuts=laneCuts(row,3,true);
  expect(cuts.every((v,i)=>i===0||v>=cuts[i-1]!)).toBe(true);
  expect(cuts[0]).toBe(row.left);expect(cuts.at(-1)).toBe(row.right);expect(cuts).toContain(Math.max(row.left,Math.min(row.right,row.laneLeft)));expect(cuts).toContain(Math.max(row.left,Math.min(row.right,row.laneRight)));
 }
},60000);
