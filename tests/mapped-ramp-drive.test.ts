/**
 * G03/G19/G22: a car on the race road's real streamed tiles drives the mapped ramps and crossroads
 * (src/world/road-links.ts), each from end to end. No collider is hit, the car never loses the
 * pavement or falls through it.
 *
 * The normal run drives a few of the hardest. All of them take about an hour on one core; run
 * them after changing the road links, the ground or structures, in parts side by side:
 *
 *   TCR_RAMP_DRIVE=0-60000 [TCR_RAMP_DRIVE_OUT=artifacts/temp/ramps.json] npx vitest run tests/mapped-ramp-drive.test.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { stoppingCollisionSpan, streamingDemand } from '../src/app/swept-collision-span';
import { WorldStreamingPilot, type PilotSection } from '../src/app/world-streaming-pilot';
import { createVehicleState } from '../src/vehicles';
import { localVerticalAt } from '../src/world/race-vertical';
import { loadRaceWorldWithTerrains, type RaceWorld } from '../src/world/race-world';
import { frameAt } from '../src/world/interchanges';
import { innerEdge, linkPlans, type LinkPlan, type P3 } from '../src/world/road-links';
import { linkPath, model, nearest, pursue } from './support/link-driver';
import { raceWorldFetch } from './support/race-world-fetch';

const range = (process.env.TCR_RAMP_DRIVE ?? '').split('-').map(Number), whole = range.length === 2 && range.every(Number.isFinite), out = process.env.TCR_RAMP_DRIVE_OUT;
/** Joined chainages whose links are driven in the normal run: an overpass in Burnaby, 264 Street, and the two roads under Spences Bridge. */
const SAMPLE = [29800, 73100, 315040];
const SPEED_MPS = 13;

function pilotSections(race: RaceWorld): PilotSection[] {
  return race.sections.map(section => ({ route: section.world.route, startM: section.startM, endM: section.endM, offsetM: section.offsetM,
    routeSha256: section.world.manifest.route.sha256, terrainSha256: section.world.manifest.terrain!.sha256, fetch: section.fetch, servedAt: section.leg.servedAt,
    grading: { get waterLevelLocal() { return section.world.terrain?.waterLevelLocal; }, ground: (x: number, z: number) => section.world.terrain?.sampleHeight(x, z) } }));
}

// A fresh Rapier world drives each link. Release its entire coverage before
// switching worlds so only the route installer survives between jobs.
class RampInstaller {
  private active!: PhysicsWorld;
  private pilot: WorldStreamingPilot | undefined;
  async attach(race: RaceWorld, physics: PhysicsWorld) {
    this.active = physics;
    if (this.pilot) return this.pilot;
    const current = () => this.active, { route, manifest } = race;
    const bridge: Pick<PhysicsWorld, 'addSurface' | 'removeSurface' | 'trees' | 'land'> = {
      addSurface: (...args) => this.active.addSurface(...args),
      removeSurface: (...args) => this.active.removeSurface(...args),
      get trees() { return current().trees; },
      get land() { return current().land; },
    };
    this.pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, bridge as PhysicsWorld, { useStreamedSurfaces() {}, installStreamedSurface() { return () => {}; } }, new AbortController().signal, undefined, 'handoff', undefined,
      { waterLevelLocal: race.terrain.waterLevelLocal }, undefined, pilotSections(race));
    this.pilot.resetCoverage();
    return this.pilot;
  }
  release() { this.pilot?.resetCoverage(); }
  dispose() { const pilot = this.pilot; this.pilot = undefined; pilot?.dispose(); }
}

async function drive(installer: RampInstaller, race: RaceWorld, path: readonly P3[], around: number) {
  const { route } = race, start = path[0]!, next = path[4]!;
  const vehicle = createVehicleState(model, { x: start[0], y: start[1] + model.cogHeightM + .05, z: start[2] });
  vehicle.heading = Math.atan2(next[0] - start[0], next[2] - start[2]);
  const physics = await PhysicsWorld.create(null, null, vehicle);
  try {
    const pilot = await installer.attach(race, physics);
    let projected = route.project(start[0], start[2], around, 900), at = 0, required = '', worstOff = 0, worstHeight = 0, minWheels = 4, where = '';
    const demanded = () => ({ ...streamingDemand(vehicle, projected, 1, 4), actorSpans: [stoppingCollisionSpan(route, vehicle, projected, 1, 5)] });
    if (!(await pilot.prepareCoverage(demanded())).ready) return 'no road under the start';
    physics.setVehicle(vehicle);
    const o = physics.origin; physics.rebase({ x: Math.round((vehicle.position.x - o.x) / 256) * 256, y: 0, z: Math.round((vehicle.position.z - o.z) / 256) * 256 });
    for (let tick = 0; at < path.length - 9; tick++) {
      const place = () => `at ${at} of ${path.length} m, km ${(projected.chainage / 1000).toFixed(3)}`;
      if (tick > 120 * (20 + path.length / 5)) return `stuck ${place()}`;
      const demand = demanded(), readiness = pilot.readiness(demand), key = readiness.requiredTileIds.join(':');
      if (!readiness.ready || key !== required) { if (!(await pilot.prepareCoverage(demand)).ready) return `no road ${place()}`; required = key; }
      pilot.setOccupiedCollisionSpans([stoppingCollisionSpan(route, vehicle, projected, 1, 1)]);
      if (tick % 120 === 0) physics.setGravityUp(localVerticalAt(route.frame, vehicle.position).up);
      physics.step(pursue(vehicle, path, at, SPEED_MPS), { grip: 1, gradeRad: Math.atan(projected.sample.grade), ambientTemperatureC: 15, windForwardMps: 0 });
      vehicle.fuelL = Math.max(vehicle.fuelL, 20);
      const { x, y, z } = vehicle.position;
      projected = route.project(x, z, projected.chainage, 900); at = nearest(path, x, z, at);
      if (physics.impactCount || vehicle.destroyed) return `hit something ${place()}`;
      if (physics.belowStreamedFloor(y)) return `fell ${place()}`;
      if (tick > 120 && at > 15) {
        const p = path[at]!, off = Math.hypot(p[0] - x, p[2] - z), height = Math.abs(y - model.cogHeightM - p[1]), wheels = Object.values(vehicle.wheels).filter(w => w.grounded).length;
        if (off > worstOff) worstOff = off;
        if (off > 2.6) return `${off.toFixed(1)} m off the lane ${place()}`;
        if (height > worstHeight) worstHeight = height;
        if (height > 1) return `${height.toFixed(1)} m from the planned height ${place()}`;
        if (wheels < minWheels) { minWheels = wheels; where = place(); }
        if (wheels < 2) return `${wheels} wheels down ${place()}`;
      }
      const dx = x - physics.origin.x, dz = z - physics.origin.z;
      if (Math.hypot(dx, dz) > 2048) physics.rebase({ x: Math.round(dx / 256) * 256, y: 0, z: Math.round(dz / 256) * 256 });
    }
    void where;
    return null;
  } catch (error) {
    installer.dispose();
    throw error;
  } finally {
    try { installer.release(); } finally { physics.dispose(); }
  }
}

it('G03/G19/G22 drives mapped ramps and crossroads of the race road without leaving the pavement', { timeout: 4 * 3600_000 }, async () => {
  vi.stubGlobal('fetch', raceWorldFetch());
  const race = await loadRaceWorldWithTerrains(raceWorldFetch()), jobs: Array<{ name: string; path: P3[]; around: number }> = [];
  for (const section of race.sections) {
    const route = section.world.route, move = route.frame.transformTo(race.route.frame);
    // Include the adjacent passing lanes when sweeping a median interchange.
    for (const [from,to] of [[48100,49620],[58250,59900],[145500,146600],[446800,448300]] as const) {
      if (!whole || range[1]! < from || range[0]! > to || section.startM > from || section.endM < to) continue;
      for (const sign of [1,-1] as const) {
        const path = Array.from({ length: (to-from)/2+1 }, (_,i): P3 => {
          const s = (sign > 0 ? from+i*2 : to-i*2) - section.offsetM;
          const f = frameAt(route,s), e = innerEdge(route,s,sign), d = e.line + sign*1.8;
          const p = move.point({ x:f.x+f.nx*d, y:e.height, z:f.z+f.nz*d });
          return [p.x,p.y,p.z];
        });
        jobs.push({name: 'km '+from/1000+' through lane '+sign, path, around: sign > 0 ? from : to});
      }
    }
    const add = (link: LinkPlan) => {
      const middle = (link.fromM + link.toM) / 2 + section.offsetM;
      if (link.spec.kind === 'path' || link.spec.kind === 'rail' || link.fromM + section.offsetM < section.startM + 120 || link.toM + section.offsetM > section.endM - 120) return;
      const path = linkPath(route, link).map(([x, y, z]): P3 => { const p = move.point({ x, y, z }); return [p.x, p.y, p.z]; });
      // A road that just begins (it goes on beyond what the game draws) is entered a car's length in, not on its last metre.
      const inside = link.leaves || link.spec.startsOn ? 0 : 7;
      if (path.length > 40) jobs.push({ name: `${section.world.route.id} ${link.spec.id} ${link.spec.name ?? link.spec.kind} km ${(middle / 1000).toFixed(1)}`, path: path.slice(inside), around: middle });
    };
    if (whole) { for (const plan of linkPlans(route, range[0]! - section.offsetM, range[1]! - section.offsetM)) for (const link of plan.links) { const m = (link.fromM + link.toM) / 2 + section.offsetM; if (m >= range[0]! && m < range[1]!) add(link); } }
    else for (const at of SAMPLE) if (at >= section.startM && at < section.endM) for (const link of linkPlans(route, at - section.offsetM - 50, at - section.offsetM + 50).flatMap(p => p.links)) add(link);
  }
  const failures: string[] = [];
  const installer = new RampInstaller();
  try {
    for (const job of jobs) {
      let problem: string | null;
      try { problem = await drive(installer, race, job.path, job.around); } catch (error) { problem = (error as Error).message.split('\n')[0]!; }
      if (problem) failures.push(`${job.name}: ${problem}`);
      if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify({ range: whole ? range : 'sample', links: jobs.length, driven: jobs.indexOf(job) + 1, failures }, null, 1)); }
    }
  } finally { installer.dispose(); }
  expect(jobs.length).toBeGreaterThan(0);
  expect(failures).toEqual([]);
});

it('drives the corrected Pacific Way shared-host ramp nose on real streamed collision', {timeout:240000}, async()=>{
 vi.stubGlobal('fetch',raceWorldFetch());
 const race=await loadRaceWorldWithTerrains(raceWorldFetch()),installer=new RampInstaller();
 try{
  for(const sample of [{route:'hwy1-cache-creek-kamloops-dev-v1',group:'367-77557',link:'r15'}]){
   const section=race.sections.find(s=>s.world.route.id===sample.route)!,route=section.world.route,move=route.frame.transformTo(race.route.frame);
   const group=linkPlans(route).find(g=>g.spec.id===sample.group)!,link=group.links.find(l=>l.spec.id===sample.link)!;
   expect(link,JSON.stringify(sample)).toBeDefined();
   const path=linkPath(route,link).map(([x,y,z]):P3=>{const p=move.point({x,y,z});return [p.x,p.y,p.z];});
   expect(path.length).toBeGreaterThan(40);
   const error=await drive(installer,race,path,(link.fromM+link.toM)/2+section.offsetM);
   expect(error,JSON.stringify(sample)).toBeNull();
  }
 }finally{installer.dispose();vi.unstubAllGlobals();}
});
