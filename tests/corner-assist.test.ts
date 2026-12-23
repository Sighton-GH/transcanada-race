import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PhysicsWorld } from '../src/app/physics-world';
import { Autopilot } from '../src/ai/autopilot';
import { cornerAssist } from '../src/ai/corner-assist';
import { routeFollowingControl } from '../src/ai/physical-agents';
import { defaultSettings, validateSettings } from '../src/app/settings';
import { buildRoadGeometry, buildRoadSurface, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { buildGroundGeometry } from '../src/world/ground-surface';
import { TerrainGrid, type TerrainPackage } from '../src/world/terrain';
import { loadRaceWorld } from '../src/world/race-world';
import { raceWorldFetch } from './support/race-world-fetch';
import { WorldRoute, type RoutePackage, type WorldManifest } from '../src/world/route';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT, type VehicleInput } from '../src/vehicles';

// G06/G08: a whole run with the gas held down (and nitro) stays on the road with the corner assist; the steering is a
// skilled player's stand-in (pursuit of the racing line), never touched by the assist. Packaged development road, not full Canada.
describe('flat-out corner assist', () => {
  const manifest = JSON.parse(readFileSync('public/world/route-manifest.json', 'utf8')) as WorldManifest;
  const route = new WorldRoute(JSON.parse(readFileSync(`public${manifest.route.url}`, 'utf8')) as RoutePackage);
  const terrain = new TerrainGrid(JSON.parse(readFileSync(`public${manifest.terrain!.url}`, 'utf8')) as TerrainPackage);
  const land = buildGroundGeometry(terrain, buildRoadGeometry(route).samples).surface, surface = buildRoadSurface(route);
  const worlds: PhysicsWorld[] = [];
  afterEach(() => worlds.splice(0).forEach(world => world.dispose()));
  async function flatOut(id: string, assist: boolean, holdLaneM?: number) {
    const def = getVehicleDefinition(id), centre = route.sample(30), side = holdLaneM ?? 0;
    const start = { x: centre.x + Math.cos(centre.heading) * side, y: centre.y, z: centre.z - Math.sin(centre.heading) * side, heading: centre.heading };
    const state = createVehicleState(def, { x: start.x, y: start.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: start.z }); state.heading = start.heading;
    const world = await PhysicsWorld.create(surface, land, state); worlds.push(world);
    const line = new Autopilot().racingLine(route, def);
    let progressM = 30, ticks = 0, minEdgeM = Infinity, steerChanged = 0, issue: string | null = null;
    while (ticks < 120 * 400 && progressM < route.length - 30) {
      const steering = routeFollowingControl(state, route, { progressM, laneOffsetM: 0, targetSpeedMps: def.boostedEnvelopeMps, endM: route.length, yawDampingGain: .1, slipSteerGain: .2, path: { offsetAt: s => holdLaneM ?? line.offsetAt(s), curvatureAt: s => line.curvatureAt(s) } }).input.steer;
      const held: VehicleInput = { throttle: 1, brake: 0, steer: steering, nitro: true, performanceMode: true };
      const input = assist ? cornerAssist(state, route, line, progressM, route.length, 1, held).input : held;
      if (input.steer !== held.steer) steerChanged++;
      world.step(input, { grip: 1 }); ticks++;
      const local = world.body.translation();
      if (Math.hypot(local.x, local.z) > 2048) world.rebase({ x: Math.round(local.x / 256) * 256, y: 0, z: Math.round(local.z / 256) * 256 });
      const p = route.project(state.position.x, state.position.z, progressM, 100); progressM = p.chainage;
      minEdgeM = Math.min(minEdgeM, p.sample.width / 2 - Math.abs(p.lateral) - def.widthM / 2);
      if (state.destroyed || state.position.y < p.sample.y - 3 || minEdgeM < -1.5) { issue = `left the road or crashed at ${progressM.toFixed(0)} m`; break; }
    }
    return { issue, completed: progressM >= route.length - 30, minEdgeM, impacts: world.impactCount, steerChanged, avgKmh: progressM / (ticks * VEHICLE_FIXED_DT) * 3.6, peakKmh: state.peakSpeedMps * 3.6 };
  }
  it.each(['northstar-rs', 'atlas-v16'])('keeps %s on the road on a full-throttle run, and the steering is never changed', async id => {
    const assisted = await flatOut(id, true);
    expect(assisted.issue, JSON.stringify(assisted)).toBeNull(); expect(assisted.completed).toBe(true);
    expect(assisted.impacts).toBe(0); expect(assisted.steerChanged).toBe(0);
    // The stand-in steers only roughly to the line; within a metre of the edge line is still on the shoulder.
    expect(assisted.minEdgeM).toBeGreaterThan(-1);
    expect(assisted.peakKmh).toBeGreaterThan(250);
    // The same run without it leaves the road at the first sharp bend.
    const unassisted = await flatOut(id, false);
    expect(unassisted.issue, JSON.stringify(unassisted)).not.toBeNull();
  }, 120_000);
  it('still slows a car that keeps to the middle of the road through the bends', async () => {
    const run = await flatOut('northstar-rs', true, 0);
    expect(run.issue, JSON.stringify(run)).toBeNull(); expect(run.completed).toBe(true); expect(run.impacts).toBe(0);
  }, 120_000);
  it('is on by default and kept in saved settings', () => {
    expect(defaultSettings().cornerAssist).toBe(true);
    expect(validateSettings({ ...defaultSettings(), cornerAssist: false }).cornerAssist).toBe(false);
  });
});

// Reported by the owner: top speed and nitro dropped beside other cars. Passing moves the car off the racing line, and the
// assist took the swerve back to the line (never made: the player steers) for a bend.
it('G06/G08 a clear road allows the same speed in every lane and while changing lanes', async () => {
  const { route } = await loadRaceWorld(raceWorldFetch()), def = getVehicleDefinition('atlas-v16'), line = new Autopilot().racingLine(route, def);
  const held: VehicleInput = { throttle: 1, brake: 0, steer: 0, nitro: true, performanceMode: true };
  const plan = (m: number, lateralM: number, yawRad: number) => {
    const p = route.sample(m), state = createVehicleState(def, { x: p.x + Math.cos(p.heading) * lateralM, y: p.y + .5, z: p.z - Math.sin(p.heading) * lateralM });
    state.heading = p.heading + yawRad; state.speedMps = 380 / 3.6;
    return cornerAssist(state, route, line, m, route.length, 1, held);
  };
  for (const m of [51_000, 52_000]) {
    const edge = route.sample(m).width / 2 - def.widthM / 2 - .3, onLine = plan(m, line.offsetAt(m), 0).plannedMps;
    expect(onLine * 3.6).toBeGreaterThan(400);
    for (const lateralM of [-edge, -edge / 2, 0, edge / 2, edge]) for (const yawRad of [-.035, 0, .035]) {
      const result = plan(m, lateralM, yawRad);
      expect(result.plannedMps / onLine, `km ${m / 1000}, ${lateralM.toFixed(1)} m, ${yawRad} rad`).toBeGreaterThan(.95);
      expect(result.active).toBe(false); expect(result.input.nitro).toBe(true);
    }
  }
}, 60_000);
