import { it, expect } from 'vitest';
import { drawnTiles } from './support/ground-tiles';
import { placed } from './support/link-clearance';
import { LINK_DECK_M, linkPlans, linkPoint } from '../src/world/road-links';
import { linkGroundChains } from '../src/world/road-link-meshes';
import { SurfaceSampler } from '../src/world/surface-sampler';

it('represents the mapped short Keith Creek footbridge without re-fitting the trail or losing its pavement', async () => {
  const {race,tiles}=await drawnTiles([[21000,21800]]),section=race.sections.find(s=>s.world.route.id==='nrn-bc-hope-offline-v1')!,route=section.world.route;
  const group=linkPlans(route,21000,21800).find(p=>p.spec.id==='21-21337')!,link=group.links.find(p=>p.spec.id==='p22')!;
  expect(link.spec.name).toBe('Sea to Sky Trail');
  expect(link.spec.bridges).toEqual([[31,40]]);
  const bridge=link.rows.filter(r=>r.bridge);
  expect(bridge.length).toBeGreaterThanOrEqual(2);
  expect(bridge.at(-1)!.u-bridge[0]!.u).toBeGreaterThan(8);
  expect(bridge.at(-1)!.u-bridge[0]!.u).toBeLessThan(10);
  expect(linkGroundChains({...group,links:[link]}).filter(c=>c.deck)).toHaveLength(1);
  // Preserve the original uniform fitted stations and interpolate the added
  // bridge boundaries on their existing geometry. This also works when an
  // independent alignment correction has changed the path's fitted profile.
  const total=link.rows.at(-1)!.u,step=total/Math.round(total/5);
  const ordinary=link.rows.filter(r=>Math.abs(r.u/step-Math.round(r.u/step))<1e-6);
  expect(bridge.some(r=>ordinary.includes(r))).toBe(true);
  for(const r of bridge.filter(q=>!ordinary.includes(q))){
    const a=ordinary.slice().reverse().find(q=>q.u<r.u)!,b=ordinary.find(q=>q.u>r.u)!;
    expect(a).toBeDefined();expect(b).toBeDefined();
    const f=(r.u-a.u)/(b.u-a.u);
    for(const field of ['x','y','z','left','right','laneLeft','laneRight'] as const)
      expect(r[field]).toBeCloseTo(a[field]+(b[field]-a[field])*f,6);
  }
  const sample=(kind:string)=>new SurfaceSampler(tiles.flatMap(t=>t.surfaces.filter(s=>s.kind===kind).map(s=>({positions:placed(s.positions,t.anchor),indices:s.indices}))),8);
  const road=sample('road'),ground=sample('terrain'),structure=sample('structure'),move=route.frame.transformTo(race.route.frame);
  let samples=0,slab=0;
  for(let i=1;i<bridge.length;i++){
    const a=bridge[i-1]!,b=bridge[i]!,n=Math.ceil((b.u-a.u)/.5);
    for(let k=0;k<n;k++)for(const o of [-1,0,1]){
      const f=(k+.5)/n,A=linkPoint(a,o),B=linkPoint(b,o),p=move.point({x:A[0]+(B[0]-A[0])*f,y:A[1]+(B[1]-A[1])*f,z:A[2]+(B[2]-A[2])*f});
      expect(road.sampleHeight(p.x,p.z,p.y-.2,p.y+.2)).toBeDefined();
      const bed=ground.sampleHeight(p.x,p.z,p.y-10,p.y+10);
      expect(bed).toBeDefined();expect(p.y-bed!).toBeGreaterThan(.55);
      if(structure.sampleHeight(p.x,p.z,p.y-LINK_DECK_M.path-.2,p.y-.1)!==undefined)slab++;
      samples++;
    }
  }
  expect(samples).toBeGreaterThan(45);
  expect(slab/samples).toBeGreaterThan(.9);
},120000);
