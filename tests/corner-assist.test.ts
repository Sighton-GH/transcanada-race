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
  async function flatOut(id: string, assist: boolean) {
    const def = getVehicleDefinition(id), start = route.sample(30);
    const state = createVehicleState(def, { x: start.x, y: start.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: start.z }); state.heading = start.heading;
    const world = await PhysicsWorld.create(surface, land, state); worlds.push(world);
    const line = new Autopilot().racingLine(route, def);
    let progressM = 30, ticks = 0, minEdgeM = Infinity, steerChanged = 0, issue: string | null = null;
    while (ticks < 120 * 400 && progressM < route.length - 30) {
      const steering = routeFollowingControl(state, route, { progressM, laneOffsetM: 0, targetSpeedMps: def.boostedEnvelopeMps, endM: route.length, yawDampingGain: .1, slipSteerGain: .2, path: { offsetAt: s => line.offsetAt(s), curvatureAt: s => line.curvatureAt(s) } }).input.steer;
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
  it('is on by default and kept in saved settings', () => {
    expect(defaultSettings().cornerAssist).toBe(true);
    expect(validateSettings({ ...defaultSettings(), cornerAssist: false }).cornerAssist).toBe(false);
  });
});
