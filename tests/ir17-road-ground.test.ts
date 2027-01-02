import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {placed} from './support/link-clearance';
import {linkPlans,linkPoint} from '../src/world/road-links';
import {profileFaults,launch} from '../src/world/link-profile';
import {SurfaceSampler} from '../src/world/surface-sampler';
import source from '../src/world/generated/ir17-road-ground.json';

it('fits IR 17 Road to the native ground while retaining its highway apron and both lanes',async()=>{
  const {race,tiles}=await drawnTiles([[278600,280200]]),section=race.sections.find(q=>q.world.route.id===source.routeId)!,route=section.world.route;
  const group=linkPlans(route,107600,108400).find(g=>g.spec.id==='x-107983')!,link=group.links.find(l=>l.spec.id===source.linkId)!,host=group.links.find(l=>l.spec.id==='c124')!,rows=link.rows;
  expect(rows).toHaveLength(source.samples.length);
  const mean=rows.reduce((a,r,i)=>a+Math.abs(route.frame.toGlobal({x:r.x,y:r.y,z:r.z}).height-source.samples[i]![2]!),0)/rows.length;
  expect(mean).toBeLessThan(.85); // Base 1.518m MAE, trial 0.752m.
  const bends=profileFaults(rows).filter(f=>f.kind==='grade change per 5m');
  expect(bends.every(f=>Math.abs(f.size)<.035)).toBe(true);
  expect(launch(rows,100,true).worst).toBeLessThan(.23);
  // Mouth is fixed to the host and highway, not lowered to the independent
  // DTM, which is ~0.8m below the current route's fitted grade.
  const first=[27.455903,27.455269,27.454634,27.453998,27.453362,27.452726,27.452091];
  first.forEach((y,i)=>expect(rows[i]!.y).toBeCloseTo(y,5));
  expect(host.rows.at(-1)!.y).toBeCloseTo(27.480117,5);
  const move=route.frame.transformTo(race.route.frame),sampler=(kind:string)=>new SurfaceSampler(tiles.flatMap(t=>t.surfaces.filter(s=>s.kind===kind).map(s=>({positions:placed(s.positions,t.anchor),indices:s.indices}))),8);
  const road=sampler('road'),shoulder=sampler('shoulder');
  for(const off of [-1.8,1.8]){
    const lane=rows.map(r=>{const p=linkPoint(r,off);return move.point({x:p[0],y:p[1],z:p[2]});});
    let samples=0;
    for(let i=1;i<lane.length;i++){
      const a=lane[i-1]!,b=lane[i]!,n=Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.4);
      for(let k=0;k<n;k++){
        const t=k/n,x=a.x+t*(b.x-a.x),y=a.y+t*(b.y-a.y),z=a.z+t*(b.z-a.z);
        expect(road.sampleHeight(x,z,y-2,y+2)??shoulder.sampleHeight(x,z,y-2,y+2)).toBeDefined();samples++;
      }
    }
    expect(samples).toBeGreaterThan(180);
  }
  // The native road does not stop climbing at the built link endpoint.
  // The old coarse terrain rises too sharply where the lowered road was
  // blended back to it. Keep the actual rendered apron and nearby ground
  // source-faithful, without extending pavement beyond the mapped link.
  const tip=rows.at(-1)!,p=linkPoint(tip,0),origin=move.point({x:p[0],y:p[1],z:p[2]});
  const end=route.frame.toGlobal({x:p[0],y:p[1],z:p[2]});
  const next=race.route.frame.toLocal({lat:50.2284291,lon:-121.577086,height:end.height});
  const dx=next.x-origin.x,dz=next.z-origin.z,len=Math.hypot(dx,dz),ground=sampler('terrain');
  // Native 1m DTM observations, same licensed source and conversion, at
  // 2m steps toward the first mapped continuation node and along its direction.
  const observed=[241.743,241.946,242.143,242.343,242.559,242.750,242.954,243.167,243.377,243.611,243.931];
  const heights:number[]=[];
  for(let d=0;d<=20;d+=.5){
    const x=origin.x+dx/len*d,z=origin.z+dz/len*d;
    const y=ground.sampleHeight(x,z,origin.y-15,origin.y+15);
    expect(y).toBeDefined();heights.push(race.route.frame.toGlobal({x,y:y!,z}).height);
  }
  const error=observed.reduce((a,y,i)=>a+Math.abs(y-heights[i*4]!),0)/observed.length;
  expect(error).toBeLessThan(.45);
  // The base's continuation had a 32% coarse-terrain step; the road-only
  // trial worsened it to 48%. The native terrain correction must improve it.
  const maxGrade=Math.max(...heights.slice(2).map((y,i)=>Math.abs(y-heights[i+1]!)/.5));
  expect(maxGrade).toBeLessThan(.30);
},120000);
