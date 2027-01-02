import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { hopePreviewPrefetch, stoppingCollisionSpan, streamingDemand } from '../src/app/swept-collision-span';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createVehicleState } from '../src/vehicles';
import { loadWorld } from '../src/world/load-world';
import { linkPlans, type LinkPlan } from '../src/world/road-links';
import type { WorldRoute } from '../src/world/route';
import { linkPath, model, nearest, pursue } from './support/link-driver';

/** Drive actual mapped Port Mann directional collectors through the corrected junction. */
const folder = 'assets/geodata/hope-drive/world';
afterEach(() => vi.unstubAllGlobals());

async function drive(link: LinkPlan, route: WorldRoute, hash: string, terrainHash: string, speedMps: number, chapterIndex: Parameters<typeof WorldStreamingPilot.install>[8], from=46560, to=46900, keepEnds=false, endSlice?:'leaves'|'joins') {
  // A loop ramp can cross the same highway chainage more than once. For
  // actual endpoint drives keep a contiguous piece of its own distance.
  const lastU=link.rows.at(-1)!.u;
  const rows=endSlice?link.rows.filter(row=>endSlice==='leaves'?row.u<=320:row.u>=lastU-320):link.rows.filter(row=>row.s>=from&&row.s<=to);
  const path = linkPath(route, {...link, rows, leaves: keepEnds&&endSlice!=='joins'&&link.leaves&&link.leaves.taperM>=from&&link.leaves.taperM<=to?link.leaves:undefined, joins: keepEnds&&endSlice!=='leaves'&&link.joins&&link.joins.taperM>=from&&link.joins.taperM<=to?link.joins:undefined}), start = path[0]!, next = path[4]!;
  const vehicle = createVehicleState(model, { x: start[0], y: start[1] + model.cogHeightM + .05, z: start[2] });
  vehicle.heading = Math.atan2(next[0] - start[0], next[2] - start[2]);
  const physics = await PhysicsWorld.create(null, null, vehicle);
  const pilot = await WorldStreamingPilot.install(route, hash, terrainHash, physics, { useStreamedSurfaces() {}, installStreamedSurface() { return () => {}; } }, new AbortController().signal, undefined, 'handoff', chapterIndex, {});
  // Start coverage where the car is, as a restored save does, not at the start of the route.
  pilot.resetCoverage();
  try {
    let least = '', worst = ''; let projected = route.project(start[0], start[2], (from+to)/2, 700), at = 0, required = '', worstOff = 0, worstHeight = 0, minWheels = 4;
    for (let tick = 0; tick < 120 * 140 && at < path.length - 9; tick++) {
      const demand = hopePreviewPrefetch(route, { ...streamingDemand(vehicle, projected, 1, 4), actorSpans: [stoppingCollisionSpan(route, vehicle, projected, 1, 5)] });
      const readiness = pilot.readiness(demand), key = readiness.requiredTileIds.join(':');
      if (!readiness.ready || key !== required) { expect((await pilot.prepareCoverage(demand)).ready).toBe(true); required = key; }
      pilot.setOccupiedCollisionSpans([stoppingCollisionSpan(route, vehicle, projected, 1, 1)]);
      physics.step(pursue(vehicle, path, at, speedMps), { grip: 1, gradeRad: Math.atan(projected.sample.grade) });
      const { x, y, z } = vehicle.position;
      projected = route.project(x, z, projected.chainage, 700);
      at = nearest(path, x, z, at);
      expect(vehicle.destroyed).toBe(false);
      expect(physics.impactCount, `hit a collider at ${at}/${path.length} km ${(projected.chainage / 1000).toFixed(3)}`).toBe(0);
      expect(physics.belowStreamedFloor(y)).toBe(false);
      // Once it has settled where it was put down.
      if (tick > 120 && at > 15) {
        const off = Math.hypot(path[at]![0] - x, path[at]![2] - z); if (off > worstOff) { worstOff = off; worst = `${at}/${path.length} km ${(projected.chainage / 1000).toFixed(3)}`; }
        worstHeight = Math.max(worstHeight, Math.abs(y - model.cogHeightM - path[at]![1]));
        const down = Object.values(vehicle.wheels).filter(w => w.grounded).length; if (down < minWheels) { minWheels = down; least = `${at}/${path.length} km ${(projected.chainage / 1000).toFixed(3)}`; }
      }
    }
    return { reached: at >= path.length - 9, worstOff, worstHeight, minWheels, worst, least };
  } finally {
    pilot.dispose();
    physics.dispose();
  }
}

it('drives both Port Mann collectors through the restricted-service split without losing the real streamed deck', async () => {
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(folder, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  const { route, manifest, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
  const failures: string[] = [];
  const collectors = linkPlans(route, 46560, 46900).find(group => group.spec.id === '44-45279')!.links.filter(link => ['r310','r303'].includes(link.spec.id));
  expect(collectors.map(link=>link.spec.id).sort()).toEqual(['r303','r310']);
  for (const link of collectors) {
    const name = link.spec.id;
    let result: Awaited<ReturnType<typeof drive>>;
    try { result = await drive(link, route, manifest.route.sha256, manifest.terrain!.sha256, 14, chapterIndex); } catch (error) { failures.push(`${name}: ${(error as Error).message.split('\n')[0]}`); continue; }
    console.log(name, JSON.stringify(result));
    const problems = [
      !result.reached && 'did not reach the end',
      result.worstOff >= 2.5 && `${result.worstOff.toFixed(2)} m from the lane centre at ${result.worst}`,
      // Riding on the pavement: suspension travel only, never sunk into it or airborne above it.
      result.worstHeight >= .8 && `${result.worstHeight.toFixed(2)} m above the lane`,
      result.minWheels < 3 && `${result.minWheels} wheels down at ${result.least}`,
    ].filter(Boolean);
    if (problems.length) failures.push(`${name}: ${problems.join(', ')}`);
  }
  expect(failures).toEqual([]);
}, 240_000);

it('keeps the mapped restricted service connection physically continuous even if a player enters it',async()=>{
 const fetcher:typeof fetch=async input=>{const path=String(input);if(!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path)||path.includes('..'))throw Error('Unexpected world URL');return new Response(Uint8Array.from(readFileSync(join(folder,path.slice('/world/'.length)))));};
 vi.stubGlobal('fetch',fetcher);
 const {route,manifest,chapterIndex}=await loadWorld(fetcher,'hope-preview'),link=linkPlans(route,46560,46900).find(g=>g.spec.id==='44-45279')!.links.find(l=>l.spec.id==='c565')!;
 expect(link.spec.restrictedAccess).toBe(true);
 const result=await drive(link,route,manifest.route.sha256,manifest.terrain!.sha256,7,chapterIndex);
 console.log('service',JSON.stringify(result));expect(result.reached).toBe(true);expect(result.worstOff).toBeLessThan(2.5);expect(result.worstHeight).toBeLessThan(.8);expect(result.minWheels).toBeGreaterThanOrEqual(3);
},180000);

it('drives both the north Port Mann collector and Mary Hill Bypass underpass without an artificial crest',async()=>{
 const fetcher:typeof fetch=async input=>{const path=String(input);if(!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path)||path.includes('..'))throw Error('Unexpected world URL');return new Response(Uint8Array.from(readFileSync(join(folder,path.slice('/world/'.length)))));};
 vi.stubGlobal('fetch',fetcher);
 const {route,manifest,chapterIndex}=await loadWorld(fetcher,'hope-preview'),links=linkPlans(route,44180,44380).find(g=>g.spec.id==='44-45279')!.links.filter(l=>['c376.1','r310'].includes(l.spec.id));
 expect(links.map(l=>l.spec.id).sort()).toEqual(['c376.1','r310']);
 for(const link of links){const result=await drive(link,route,manifest.route.sha256,manifest.terrain!.sha256,14,chapterIndex,44180,44380);
  console.log(link.spec.id,JSON.stringify(result));expect(result.reached).toBe(true);expect(result.worstOff).toBeLessThan(2.5);expect(result.worstHeight).toBeLessThan(.8);expect(result.minWheels).toBeGreaterThanOrEqual(3);}
},180000);

it('drives actual Port Mann eastbound departure and arrival tapers with the adjacent highway intact',async()=>{
 const fetcher:typeof fetch=async input=>{const path=String(input);if(!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path)||path.includes('..'))throw Error('Unexpected world URL');return new Response(Uint8Array.from(readFileSync(join(folder,path.slice('/world/'.length)))));};
 vi.stubGlobal('fetch',fetcher);
 const {route,manifest,chapterIndex}=await loadWorld(fetcher,'hope-preview'),link=linkPlans(route,43400,48600).find(g=>g.spec.id==='44-45279')!.links.find(l=>l.spec.id==='r310')!;
 expect(link.leaves).toBeDefined();expect(link.joins).toBeDefined();
 for(const [from,to] of [[43500,43950],[48050,48505]] as const){
  const result=await drive(link,route,manifest.route.sha256,manifest.terrain!.sha256,12,chapterIndex,from,to,true);
  console.log('real collector merge',from,JSON.stringify(result));expect(result.reached).toBe(true);expect(result.worstOff).toBeLessThan(2.5);expect(result.worstHeight).toBeLessThan(.8);expect(result.minWheels).toBeGreaterThanOrEqual(3);
 }
},240000);

it.each([['r157','joins',40606],['r330','leaves',42000],['r328','joins',43082],['r323','leaves',48334]] as const)('drives mapped %s %s at the actual transfer instead of a synthetic through-road crop',async(id,which,at)=>{
 const fetcher:typeof fetch=async input=>{const path=String(input);if(!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path)||path.includes('..'))throw Error('Unexpected world URL');return new Response(Uint8Array.from(readFileSync(join(folder,path.slice('/world/'.length)))));};
 vi.stubGlobal('fetch',fetcher);
 const {route,manifest,chapterIndex}=await loadWorld(fetcher,'hope-preview');
 const link=linkPlans(route,at-1000,at+1000).flatMap(g=>g.links).find(l=>l.spec.id===id)!;
 expect(link).toBeDefined();expect(link[which]?.sourceCombinedWidthM).toBeGreaterThan(0);
 const result=await drive(link,route,manifest.route.sha256,manifest.terrain!.sha256,12,chapterIndex,at-350,at+350,true,which);
 console.log(id,JSON.stringify(result));expect(result.reached).toBe(true);expect(result.worstOff).toBeLessThan(2.5);expect(result.worstHeight).toBeLessThan(.8);expect(result.minWheels).toBeGreaterThanOrEqual(3);
},180000);
