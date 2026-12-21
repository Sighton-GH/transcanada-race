import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PhysicalAgentCoordinator, routeFollowingControl, type PhysicalAgentContext } from '../src/ai/physical-agents';
import { lineUpField } from '../src/ai/start-grid';
import { DIVIDED_FREEWAY_LANES } from '../src/ai/traffic';
import { Autopilot } from '../src/ai/autopilot';
import { PhysicsWorld } from '../src/app/physics-world';
import { heldAtStart } from '../src/app/start-countdown';
import { countdownCue, createCampaign, getStandings, raceStarted, stepCampaign, type CountdownCue } from '../src/race/campaign';
import { createVehicleState, getVehicleDefinition, VEHICLES, VEHICLE_FIXED_DT, type VehicleInput } from '../src/vehicles';
import { buildGroundGeometry } from '../src/world/ground-surface';
import { buildRoadGeometry, buildRoadSurface } from '../src/world/road-surface';
import { WorldRoute, type RoutePackage, type WorldManifest } from '../src/world/route';
import { TerrainGrid, type TerrainPackage } from '../src/world/terrain';

// Development road excerpt (public/world) and its cut terrain: the same triangles the renderer draws.
const manifest = JSON.parse(readFileSync('public/world/route-manifest.json', 'utf8')) as WorldManifest;
const route = new WorldRoute(JSON.parse(readFileSync(`public${manifest.route.url}`, 'utf8')) as RoutePackage);
const terrain = new TerrainGrid(JSON.parse(readFileSync(`public${manifest.terrain!.url}`, 'utf8')) as TerrainPackage);

it('D03/D39/G09 actual Rapier: all fifteen rivals are real cars on the grid from the first tick, held until GO, and none is added later', async () => {
  const start = route.sample(0), playerDef = getVehicleDefinition('atlas-v16'), offset = Math.min(2.2, start.width * .23);
  // The player's spawn pose in src/app/game.ts (spawnVehicle).
  const player = createVehicleState(playerDef, { x: start.x + Math.cos(start.heading) * offset, y: start.y + .12 + playerDef.cogHeightM, z: start.z - Math.sin(start.heading) * offset });
  player.heading = start.heading;
  const physics = await PhysicsWorld.create(buildRoadSurface(route), buildGroundGeometry(terrain, buildRoadGeometry(route).samples).surface, player);
  try {
    const coordinator = new PhysicalAgentCoordinator(physics, route);
    const campaign = createCampaign({ carId: player.definitionId, vehicleIds: VEHICLES.map(v => v.id), seed: 9, startUtcMs: Date.UTC(2026, 5, 21, 14) });
    const meta = { id: route.id, hash: 'development-excerpt', lengthM: route.length, availableLengthM: route.length, complete: false, roadSpeedMps: 27.8, trafficLanes: DIVIDED_FREEWAY_LANES };
    const context: PhysicalAgentContext = { elapsedS: 0, playerProgressM: 0, environment: { grip: 1 }, routeMetadata: meta };
    lineUpField(campaign, route, 0);
    expect(coordinator.promoteGrid(campaign.rivals, context)).toBe(15);
    const roster = campaign.rivals.map(rival => rival.id), grid = campaign.rivals.map(rival => ({ ...rival.vehicle.position })), playerGrid = { ...physics.state.position };
    expect(getStandings(campaign).map(row => row.id).at(-1)).toBe('player');
    const cues: (CountdownCue | null)[] = [];
    let progressM = 0, holdTicks = 0;
    for (let tick = 0; tick < 120 * (4.5 + 10); tick++) {
      const hold = !raceStarted(campaign); context.startHold = hold; context.elapsedS = campaign.elapsedS; context.playerProgressM = progressM;
      // The player floors it the whole time: before GO the pedals are held.
      const drive = routeFollowingControl(physics.state, route, { progressM, laneOffsetM: offset, targetSpeedMps: 25, endM: route.length, maxThrottle: 1,
        obstacles: campaign.rivals.map(rival => { const def = getVehicleDefinition(rival.carId), p = route.project(rival.vehicle.position.x, rival.vehicle.position.z, rival.progressM, 40);
          return { id: rival.id, progressM: rival.progressM, laneOffsetM: p.lateral, direction: 1 as const, speedMps: Math.max(0, rival.vehicle.speedMps), lengthM: def.lengthM, widthM: def.widthM }; }) }).input;
      const input = hold ? heldAtStart({ ...drive, throttle: 1, brake: 0, nitro: true }) : drive;
      coordinator.prepare(campaign.rivals, context); physics.step(input, context.environment); coordinator.finish(campaign.rivals, context);
      progressM = route.project(physics.state.position.x, physics.state.position.z, progressM, 100).chainage;
      stepCampaign(campaign, VEHICLE_FIXED_DT, { progressM, speedMps: physics.state.speedMps, onRoad: true }, { ...meta, physicalRivalIds: coordinator.physicalRivalIds });
      coordinator.synchronizeFar(campaign.rivals);
      const cue = countdownCue(campaign); if (cue !== cues.at(-1)) cues.push(cue);
      expect(coordinator.states.size).toBe(15);
      if (hold) {
        holdTicks++; expect(campaign.elapsedS).toBe(0);
        expect(Math.hypot(physics.state.position.x - playerGrid.x, physics.state.position.z - playerGrid.z)).toBeLessThan(.05);
        campaign.rivals.forEach((rival, i) => expect(Math.hypot(rival.vehicle.position.x - grid[i]!.x, rival.vehicle.position.z - grid[i]!.z), rival.id).toBeLessThan(.05));
      }
    }
    expect(holdTicks).toBe(540);
    expect(cues).toEqual(['ready', '3', '2', '1', 'GO', null]);
    expect(campaign.elapsedS).toBeCloseTo(10, 6); // The race clock started at GO.
    expect(campaign.rivals.map(rival => rival.id)).toEqual(roster);
    expect(coordinator.counts.promotions).toBe(15); expect(coordinator.counts.demotions).toBe(0); expect(coordinator.counts.rejectedSpawns).toBe(0);
    expect(coordinator.events.filter(event => event.kind === 'promoted').every(event => event.elapsedS === 0)).toBe(true);
    expect(progressM).toBeGreaterThan(20);
    campaign.rivals.forEach((rival, i) => expect(Math.hypot(rival.vehicle.position.x - grid[i]!.x, rival.vehicle.position.z - grid[i]!.z), rival.id).toBeGreaterThan(10));
    expect(campaign.rivals.every(rival => rival.status === 'racing' && !rival.vehicle.destroyed)).toBe(true);
  } finally { physics.dispose(); }
}, 60_000);

it('D03/G08/G09 actual Rapier: the autopilot waits on the grid through the countdown, then races up from the back', async () => {
  const start = route.sample(0), playerDef = getVehicleDefinition('northstar-rs'), offset = Math.min(2.2, start.width * .23);
  const player = createVehicleState(playerDef, { x: start.x + Math.cos(start.heading) * offset, y: start.y + .12 + playerDef.cogHeightM, z: start.z - Math.sin(start.heading) * offset });
  player.heading = start.heading;
  const physics = await PhysicsWorld.create(buildRoadSurface(route), buildGroundGeometry(terrain, buildRoadGeometry(route).samples).surface, player);
  try {
    const coordinator = new PhysicalAgentCoordinator(physics, route), pilot = new Autopilot();
    const campaign = createCampaign({ carId: player.definitionId, vehicleIds: VEHICLES.map(v => v.id), seed: 9, startUtcMs: Date.UTC(2026, 5, 21, 14) });
    const meta = { id: route.id, hash: 'development-excerpt', lengthM: route.length, availableLengthM: route.length, complete: false, roadSpeedMps: 27.8, trafficLanes: DIVIDED_FREEWAY_LANES };
    const context: PhysicalAgentContext = { elapsedS: 0, playerProgressM: 0, environment: { grip: 1 }, routeMetadata: meta };
    lineUpField(campaign, route, 0);
    expect(coordinator.promoteGrid(campaign.rivals, context)).toBe(15);
    const playerGrid = { ...physics.state.position };
    let progressM = 0, playerHits = 0, lastImpact = physics.lastImpact;
    for (let tick = 0; tick < 120 * (4.5 + 45); tick++) {
      const hold = !raceStarted(campaign); context.startHold = hold; context.elapsedS = campaign.elapsedS; context.playerProgressM = progressM;
      coordinator.prepare(campaign.rivals, context);
      // As src/app/game.ts: before GO the autopilot is reset and the held pedals stand; from GO it drives.
      let input: VehicleInput = { throttle: 0, brake: 0, steer: 0 };
      if (hold) pilot.reset();
      else input = pilot.step(physics.state, route, { progressM, endM: route.length, elapsedS: campaign.elapsedS, grip: 1, obstacles: coordinator.obstacles, divided: true }).input;
      if (hold) input = heldAtStart(input);
      physics.step(input, context.environment); coordinator.finish(campaign.rivals, context);
      if (physics.lastImpact && physics.lastImpact !== lastImpact) { lastImpact = physics.lastImpact; playerHits++; }
      progressM = route.project(physics.state.position.x, physics.state.position.z, progressM, 100).chainage;
      stepCampaign(campaign, VEHICLE_FIXED_DT, { progressM, speedMps: physics.state.speedMps, onRoad: true }, { ...meta, physicalRivalIds: coordinator.physicalRivalIds });
      coordinator.synchronizeFar(campaign.rivals);
      if (hold) expect(Math.hypot(physics.state.position.x - playerGrid.x, physics.state.position.z - playerGrid.z)).toBeLessThan(.05);
    }
    // Measured 20 December 2026: 763 m in the first 45 s with 4 rivals passed by distance, no contact.
    // The pack runs two abreast at similar speeds, so a pass waits for a lane to open (KNOWN-ISSUES START-1220).
    expect(progressM).toBeGreaterThan(600);
    expect(campaign.rivals.filter(rival => rival.progressM < progressM).length).toBeGreaterThanOrEqual(2);
    expect(playerHits).toBe(0); expect(physics.impactCount).toBe(0); expect(physics.state.damage.structure).toBe(0);
    expect(campaign.rivals.every(rival => rival.status === 'racing' && !rival.vehicle.destroyed)).toBe(true);
  } finally { physics.dispose(); }
}, 120_000);
