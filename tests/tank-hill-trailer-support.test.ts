import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {WorldRoute,easeCorridor} from '../src/world/route';
import {TANK_HILL} from '../src/world/generated/tank-hill';
import {prepareTankHillContextFor,migrateTankHillReceiptPose} from '../src/world/tank-hill-pose-migration';
import {tankHillRigUnits} from '../src/world/tank-hill-trailer-support';
import {twoWayLaneCentres} from '../src/world/carriageway';
import {eastHasExtra} from '../src/world/lane-survey';
import {getVehicleDefinition} from '../src/vehicles/definitions';
import {segments} from '../src/vehicles/traffic-rigs';

it('uses a true tilted suspension ray across a triangle edge, not a vertical height substitute',()=>{
 const floor={positions:[0,0,0,0,0,1,1,0,0,1,0,1],indices:[0,1,2,2,1,3]},sampler=new SurfaceSampler([floor],1),origin={x:-.2,y:1,z:.5},dir={x:.6,y:-.8,z:0};
 expect(sampler.sampleHeight(origin.x,origin.z)).toBeUndefined();
 const h=sampler.ray(origin,dir,2);expect(h?.distance).toBeCloseTo(1.25,8);expect(h?.normal.x).toBeCloseTo(0,8);expect(h?.normal.y).toBeCloseTo(1,8);expect(h?.normal.z).toBeCloseTo(0,8);
 expect(sampler.ray(origin,dir,1)).toBeUndefined();
 const upper={positions:[.2,.4,0,.2,.4,1,.6,.4,0,.6,.4,1],indices:[0,1,2,2,1,3]};
 const both=new SurfaceSampler([floor,upper],1);expect(both.ray(origin,dir,2)?.distance).toBeCloseTo(.75,8);expect(both.ray(origin,dir,2)?.surfaceIndex).toBe(1);
});

it('checks the exact coarse replay steer curve instead of assuming a straight trailer',()=>{
 const def=getVehicleDefinition('traffic-semi'),parts=segments(def,.18),center={x:100,y:def.cogHeightM,z:100},anchors=tankHillRigUnits(center,{carId:def.id,heading:0,steer:.18});
 const tail=anchors.find(u=>u.wheels.length===4)!;expect(Math.abs(parts[1]!.x)).toBeGreaterThan(.05);expect(tail.center.x).toBeCloseTo(center.x+parts[1]!.x,8);expect(tail.center.z).toBeCloseTo(center.z+parts[1]!.z,8);expect(tail.heading).toBeCloseTo(parts[1]!.angle,8);
});

it('verifies actual four old/new tilted trailer wheel contacts for an articulated pose, rejecting an unsupported corrected tail atomically',async()=>{
 const raw=JSON.parse(readFileSync('assets/geodata/hwy1-hope-cache-creek/world/route-7a93ebd7e113db98.json','utf8')),prior=structuredClone(raw);easeCorridor(raw);easeCorridor(prior,'tank-hill-v17');
 const route=new WorldRoute(raw,undefined,[],TANK_HILL.sourceSha256),old=new WorldRoute(prior),ctx=(await prepareTankHillContextFor(route,[{x:8114,y:-23,z:13934}]))!,d=getVehicleDefinition('traffic-semi');
 function build(s:number){
  const a=old.sample(s),l=twoWayLaneCentres(a.width,eastHasExtra(old,s)).ours[0]!,p={x:a.x+Math.cos(a.heading)*l,y:0,z:a.z-Math.sin(a.heading)*l},h=ctx.old.sample(p.x,p.z,a.y-1,a.y+1)!;expect(h.surfaceIndex).toBe(1);p.y=h.height+d.cogHeightM;
  const hy=a.heading/2,pitch=-Math.atan(a.grade)/2,angle=.04,q={x:Math.cos(hy)*Math.sin(pitch),y:Math.sin(hy)*Math.cos(pitch),z:-Math.sin(hy)*Math.sin(pitch),w:Math.cos(hy)*Math.cos(pitch)};
  // Construct relative articulation from the real coupling dimensions. Derive
  // recorded-style spring deflections from exact installed prior ray hits.
  const pose={definitionId:d.id,heading:a.heading,rotation:q,trailerPoses:[-Math.sin(angle)*7,0,4-Math.cos(angle)*7,0,Math.sin(angle/2),0,Math.cos(angle/2),0,0,0,0,0,0,0,0,0,0]};
  const u=tankHillRigUnits(p,pose).find(u=>u.wheels.length)!;
  for(const [j,w] of u.wheels.entries()){const r=ctx.old.ray(w.start,{x:-w.up.x,y:-w.up.y,z:-w.up.z},w.restM+.26);expect(r).toBeDefined();expect(Math.abs(w.restM-r!.distance)).toBeLessThan(.26);pose.trailerPoses[13+j]=w.restM-r!.distance;}
  return {p,pose};
 }
 const good=build(120930),before=structuredClone(good);expect(migrateTankHillReceiptPose(ctx,good.p,good.pose)).toBe(true);expect(good.p.y-before.p.y).toBeCloseTo(19.024196,4);
 expect(good.pose.trailerPoses.slice(0,7)).toEqual(before.pose.trailerPoses.slice(0,7)); // preserve actual coupling
 const tail=tankHillRigUnits(good.p,good.pose).find(u=>u.wheels.length)!;
 for(const w of tail.wheels){const h=ctx.next.ray(w.start,{x:-w.up.x,y:-w.up.y,z:-w.up.z},w.restM+.26);expect(h).toBeDefined();expect(Math.abs(w.restM-h!.distance)).toBeLessThanOrEqual(.27);}
 const bad=build(120630),original=structuredClone(bad);
 expect(()=>migrateTankHillReceiptPose(ctx,bad.p,bad.pose)).toThrow('articulated trailer has no verified continuing wheel/body support');expect(bad).toEqual(original);
 // A near-droop recorded value is not the exact no-contact sentinel. It
 // cannot override positively witnessed old support in the source receipt.
 const forged=build(120930);forged.pose.trailerPoses[13]=-.259;const unchanged=structuredClone(forged);
 expect(()=>migrateTankHillReceiptPose(ctx,forged.p,forged.pose)).toThrow('articulated trailer has no verified continuing wheel/body support');expect(forged).toEqual(unchanged);
});
