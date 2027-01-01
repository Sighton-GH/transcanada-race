/**
 * Opt-in measurement of what a drive earns, burns and wears out (G06/G07/G14), on the joined race route with the
 * streamed road the game collides with, stepped as TransCanadaGame.step does, without other road users. Nothing here
 * is a pass/fail gate; docs/DAMAGE.md holds the figures it gave.
 *
 *   TCR_ECONOMY=out.json TCR_DRIVER=autopilot TCR_LIVE_SPAN=0:943000 TCR_CARS=atlas-v16 \
 *   npx vitest run tests/economy-live.test.ts
 *
 * TCR_DRIVER: autopilot (with its extra grip), player (the same driver in the player's own car), or a speed in km/h
 * for a driver who holds the lane at that speed. TCR_CREDITS is the money at the start and TCR_TANK the share of the tank or battery.
 * TCR_BROKE=1 takes every dollar away again as it comes in, and TCR_NO_TRUCK=1 leaves the autopilot only the stations.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { it, vi } from 'vitest';
import { Autopilot } from '../src/ai/autopilot';
import { plausibleProgressStep, routeFollowingControl } from '../src/ai/physical-agents';
import { FuelStop } from '../src/app/fuel-stop';
import { PhysicsWorld } from '../src/app/physics-world';
import { raceMetadata } from '../src/app/race-route';
import { requestRepair, repairTick } from '../src/app/repair';
import { energyDelivered, payForEnergy, serviceBudget, serviceMoney } from '../src/app/service-bill';
import { advanceSupportTruck } from '../src/app/support-truck';
import { driveCoverage, streamingDemand, sweptCollisionSpan, stoppingCollisionSpan } from '../src/app/swept-collision-span';
import { WorldStreamingPilot, type PilotSection } from '../src/app/world-streaming-pilot';
import { isDividedLaneGraph } from '../src/ai/traffic';
import { campaignWallet, createCampaign, stepCampaign } from '../src/race';
import type { RouteMetadata } from '../src/race/types';
import { createVehicleState, damageScore, getVehicleDefinition, partWear, requestService, SUPPORT_TRUCK, VEHICLE_FIXED_DT as dt, WEAR_PARTS, type VehicleInput, type VehicleState } from '../src/vehicles';
import { ROADSIDE_M } from '../src/world/carriageway';
import { stationsForRoute } from '../src/world/fuel-stations';
import { localVerticalAt } from '../src/world/race-vertical';
import { loadRaceWorldWithTerrains, type RaceWorld } from '../src/world/race-world';
import { buildRoadChainageSampler } from '../src/world/road-chainage';
import { buildRoadGeometry, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { tunnelSpanAt, tunnelSpans } from '../src/world/tunnel-lining';
import { raceWorldFetch } from './support/race-world-fetch';

const out = process.env.TCR_ECONOMY, driver = process.env.TCR_DRIVER ?? 'autopilot', ACTIVE = ['requested', 'approaching', 'connecting', 'transferring'];
const sections = (race: RaceWorld): PilotSection[] => race.sections.map(section => ({ route: section.world.route, startM: section.startM, endM: section.endM, offsetM: section.offsetM,
  routeSha256: section.world.manifest.route.sha256, terrainSha256: section.world.manifest.terrain!.sha256, fetch: section.fetch, servedAt: section.leg.servedAt,
  grading: { get waterLevelLocal() { return section.world.terrain?.waterLevelLocal; }, ground: (x: number, z: number) => section.world.terrain?.sampleHeight(x, z) } }));

async function drive(race: RaceWorld, roadChainageAt: ReturnType<typeof buildRoadChainageSampler>, id: string, fromM: number, toM: number) {
  const { route, manifest } = race, def = getVehicleDefinition(id), start = route.sample(fromM), offset = Math.min(2.2, start.width * .23), watching = driver === 'autopilot', holdMps = Number(driver) / 3.6;
  const car: VehicleState = createVehicleState(def, { x: start.x + Math.cos(start.heading) * offset, y: start.y + ROAD_SURFACE_RISE_M + def.cogHeightM + .05, z: start.z - Math.sin(start.heading) * offset });
  { const share = Number(process.env.TCR_TANK ?? 1); car.fuelL *= share; car.batteryKwh *= share; }
  car.heading = start.heading; car.assists.steering = holdMps > 0;
  const physics = await PhysicsWorld.create(null, null, car);
  const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, { useStreamedSurfaces() {}, installStreamedSurface: () => () => {} },
    new AbortController().signal, undefined, 'handoff', undefined, { waterLevelLocal: race.terrain.waterLevelLocal }, undefined, sections(race));
  const campaign = createCampaign({ carId: id, seed: 7, mode: 'free-drive', initialWeather: 'clear', startUtcMs: Date.UTC(2026, 6, 15, 18), startingCredits: Number(process.env.TCR_CREDITS ?? 0) });
  campaign.progressM = campaign.validatedProgressM = fromM; campaign.nextCheckpointM = (Math.floor(fromM / 10000) + 1) * 10000;
  const base: RouteMetadata = { id: route.id, hash: manifest.route.sha256, lengthM: route.length, availableLengthM: route.length, complete: false, progressIsContinuous: true, region: '', roadSpeedMps: 27.8, servicePointsM: [] };
  const wallet = campaignWallet(campaign), stations = stationsForRoute(route.id), fuelStop = new FuelStop(stations, chainage => route.twoWayAt(chainage)), tunnels = tunnelSpans(route), autopilot = new Autopilot(), project = () => route.project(car.position.x, car.position.z, campaign.progressM, 350);
  const rebase = () => { const o = physics.origin; physics.rebase({ x: Math.round((car.position.x - o.x) / 256) * 256, y: 0, z: Math.round((car.position.z - o.z) / 256) * 256 }); };
  const put = (atM: number) => {
    const s = route.sample(atM), lane = Math.min(2.2, s.width * .23);
    car.position = { x: s.x + Math.cos(s.heading) * lane, y: s.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: s.z - Math.sin(s.heading) * lane }; car.heading = s.heading;
    car.rotation = { x: 0, y: Math.sin(s.heading / 2), z: 0, w: Math.cos(s.heading / 2) }; car.speedMps = car.lateralSpeedMps = car.yawRate = 0; car.verticalSpeedMps = 0; car.angularVelocity = { x: 0, y: 0, z: 0 };
    physics.setVehicle(car); autopilot.reset();
  };
  pilot.resetCoverage(); await pilot.prepareCoverage(streamingDemand(car, project(), 1, 4)); physics.setVehicle(car); rebase();
  let ticks = 0, lastDistance = 0, required = '', repairing = false, resets = 0, impacts = 0, hits = 0, fuelPaid = 0, repairPaid = 0, freeUnits = 0, fills = 0, services = 0, slowS = 0, worstSeen = 0, wasPhase = 'idle', lowest = Infinity, lowestFraction = 1, stoppedS = 0;
  const log: unknown[] = [], gained: Record<string, number> = Object.fromEntries(WEAR_PARTS.map(part => [part, 0])), before: Record<string, number> = { ...gained };
  const note = (what: string) => log.push([+(campaign.progressM / 1000).toFixed(1), what, Math.round(wallet.credits), ...WEAR_PARTS.map(part => +partWear(car, part).toFixed(2))]);
  while (campaign.progressM < toM && ticks < 60000 / dt) {
    const p = project(), metadata = raceMetadata(base, campaign.progressM), bodies = [{ state: car as Readonly<VehicleState>, projection: p }];
    if (campaign.traffic.agents.length) campaign.traffic.agents = campaign.traffic.agents.filter(agent => metadata.trafficLanes!.some(lane => lane.id === agent.lane && lane.direction === agent.direction));
    if (ticks % 120 === 0) physics.setGravityUp(localVerticalAt(route.frame, car.position).up);
    if (process.env.TCR_PROGRESS && ticks % 12000 === 0) appendFileSync(process.env.TCR_PROGRESS, `${id} ${driver} km ${(campaign.progressM / 1000).toFixed(1)} ${(car.speedMps * 3.6).toFixed(0)} km/h $${wallet.credits.toFixed(0)}\n`);
    // At a steady road speed the streamed road is looked at ten times a second, which is plenty and much faster.
    if (!(holdMps > 0) || ticks % 12 === 0) {
    const span = () => { const stop = stoppingCollisionSpan(route, car, p, 1, 1); return [pilot.hasInstalledCollision(stop) ? stop : sweptCollisionSpan(route, car, p)].filter(s => pilot.hasInstalledCollision(s)); };
    pilot.setOccupiedCollisionSpans(span());
    const safe = driveCoverage(route, bodies, 1, 0, d => pilot.fitsOccupied(d));
    if (!pilot.readiness(safe).ready) { await pilot.prepareCoverage(safe, { ...safe, velocityMps: 0, actorSpans: [] }); required = ''; }
    const ahead = driveCoverage(route, bodies, 1, 4, d => pilot.fitsOccupied(d));
    if (pilot.fitsOccupied(ahead)) { const readiness = pilot.readiness(ahead), key = readiness.requiredTileIds.join(':'); if (!readiness.ready && key !== required) { try { await pilot.prepareCoverage(ahead, safe); } catch (error) { if (!/budget/.test(String(error))) throw error; } required = key; } }
    }
    const active = ACTIVE.includes(car.service.phase), atStation = !!fuelStop.station(car, p), truck = advanceSupportTruck(car, route, p.chainage, p.lateral, [], dt);
    let input: VehicleInput, wantsRepair = false;
    if (holdMps > 0) {
      // Calls the truck at a quarter tank and has the car serviced once a part is half worn, as a player who watches the HUD.
      const electric = def.propulsion === 'electric', left = electric ? car.batteryKwh / def.batteryCapacityKwh : car.fuelL / def.fuelCapacityL;
      if (left < .25 && !active) requestService(car, 'mobile');
      input = { ...routeFollowingControl(car, route, { progressM: campaign.progressM, laneOffsetM: Math.min(2.2, p.sample.width * .23), targetSpeedMps: ACTIVE.includes(car.service.phase) ? Math.min(holdMps, SUPPORT_TRUCK.adviseSpeedMps) : holdMps, endM: route.length, grip: 1, cornerGripFraction: .5, cornerLimitG: .6 }).input, performanceMode: false };
      wantsRepair = repairing ? wallet.credits > 5000 : WEAR_PARTS.some(part => partWear(car, part) > .5) && wallet.credits > 5000;
    } else {
      const step = autopilot.step(car, route, { progressM: campaign.progressM, endM: route.length, elapsedS: campaign.elapsedS, grip: 1, obstacles: [], autodriveHelp: watching ? 1 : 0, divided: isDividedLaneGraph(metadata.trafficLanes), stations, supportTruck: !process.env.TCR_NO_TRUCK, money: serviceMoney(car, wallet) }, dt);
      input = step.input; wantsRepair = step.repair; if (step.serviceRequest) requestService(car, step.serviceRequest); if (step.recover) { resets++; note('reset'); put(campaign.progressM); continue; }
    }
    if (wantsRepair && !repairing) { note('service'); const outcome = requestRepair(car, wallet, atStation); repairing = outcome.ok && outcome.paid; services++; } else if (!wantsRepair) repairing = false;
    if (repairing) { const was = wallet.credits; if (repairTick(car, wallet, atStation)) repairing = false; repairPaid += was - wallet.credits; for (const part of WEAR_PARTS) before[part] = partWear(car, part); if (!repairing) note('serviced'); }
    const service = active ? (car.service.mode === 'mobile' ? truck : { partnerPresent: atStation, resource: car.service.resource, relativeSpeedMps: 0, distanceM: 0, atStation }) : undefined;
    const delivered = energyDelivered(car);
    physics.step(input, { autodriveHelp: watching ? 1 : 0, grip: p.distance > p.sample.width / 2 + ROADSIDE_M ? .8 : 1, rough: p.distance > p.sample.width / 2 + ROADSIDE_M, gradeRad: Math.atan(p.sample.grade), service: service && { ...service, ...serviceBudget(car, wallet) } }, dt, p.distance <= p.sample.width / 2 + ROADSIDE_M && !!tunnelSpanAt(tunnels, p.chainage));
    const paid = payForEnergy(car, wallet, delivered); ticks++; if (process.env.TCR_BROKE) wallet.credits = 0;
    const units = energyDelivered(car) - delivered; if (units > 0) { fuelPaid += paid; if (!paid) freeUnits += units; }
    if (car.service.phase !== wasPhase) { if (car.service.phase === 'transferring') { fills++; note(`fill ${car.service.mode} ${Math.round((car.fuelL / (def.fuelCapacityL || 1) + car.batteryKwh / (def.batteryCapacityKwh || 1) * (def.propulsion === 'electric' ? 1 : 0)) * 100)}%`); } if (wasPhase === 'transferring') note(`fill ends: ${car.service.reason}`); wasPhase = car.service.phase; }
    fuelStop.update(car, p, dt);
    for (const part of WEAR_PARTS) { const now = partWear(car, part); gained[part]! += Math.max(0, now - before[part]!); before[part] = now; worstSeen = Math.max(worstSeen, now); }
    lowestFraction = Math.min(lowestFraction, def.propulsion === 'electric' ? car.batteryKwh / def.batteryCapacityKwh : car.fuelL / def.fuelCapacityL);
    if (active) slowS += dt; if (car.speedMps < 1) stoppedS += dt;
    if (Math.hypot(car.position.x - physics.origin.x, car.position.z - physics.origin.z) > 2048) rebase();
    const impact = physics.impactCount !== impacts; impacts = physics.impactCount; if (impact) { hits++; note(`impact ${physics.lastImpact!.deltaVMps.toFixed(1)}`); }
    if (car.destroyed) { note('totalled'); break; }
    if (physics.playerRolledOver) { resets++; put(campaign.progressM); continue; }
    const q = project(), progressM = roadChainageAt(car.position) ?? q.chainage;
    stepCampaign(campaign, dt, { progressM, progressStepM: plausibleProgressStep(route, campaign.progressM, q.lateral, car.speedMps), speedMps: car.speedMps, distanceDeltaM: Math.max(0, car.distanceM - lastDistance), damage: 0, energyFraction: 1, onRoad: true, collisionSeverity: impact ? .2 : 0 }, metadata);
    if (Math.abs(progressM - campaign.progressM) > 3) campaign.progressM = progressM;
    if (campaign.status !== 'racing') break;
    lastDistance = car.distanceM; campaign.checkpointEvents.length = 0; if (campaign.progressM - fromM > 20000) lowest = Math.min(lowest, wallet.credits);
  }
  const km = (campaign.progressM - fromM) / 1000, round = (n: number, d = 0) => +n.toFixed(d);
  const report = { id, driver, fromKm: fromM / 1000, km: round(km, 1), hours: round(ticks * dt / 3600, 2), avgKmh: round(km / (ticks * dt) * 3600), fuelL: round(car.fuelUsedL), kwh: round(car.energyUsedKwh - car.energyRegeneratedKwh), per100Km: round((def.propulsion === 'electric' ? car.energyUsedKwh - car.energyRegeneratedKwh : car.fuelUsedL) / km * 100, 1),
    earned: round(wallet.earned), fuelPaid: round(fuelPaid), repairPaid: round(repairPaid), left: round(wallet.credits), costShare: round((fuelPaid + repairPaid) / wallet.earned, 2), wearPer100Km: Object.fromEntries(Object.entries(gained).map(([k, v]) => [k, round(v / km * 100, 3)])), worstSeen: round(worstSeen, 2), damage: round(damageScore(car.damage), 3), hits, resets, fills, services, freeUnits: round(freeUnits, 1), withTruckS: round(slowS), stoppedS: round(stoppedS), lowest: round(Math.min(lowest, 1e9)), lowestFraction: round(lowestFraction, 3), log: log.slice(0, 200) };
  pilot.dispose(); physics.dispose(); return report;
}

it.skipIf(!out)('measures what a drive earns, burns and wears out', async () => {
  vi.stubGlobal('fetch', raceWorldFetch());
  try {
    const race = await loadRaceWorldWithTerrains(raceWorldFetch()), rows: unknown[] = [], strip = buildRoadGeometry(race.route);
    const roadChainageAt = buildRoadChainageSampler({ positions: new Float32Array(strip.positions), indices: new Uint32Array(strip.indices) }, strip.samples.map(sample => sample.chainage));
    for (const span of (process.env.TCR_LIVE_SPAN ?? '0:943000').split(',')) for (const id of (process.env.TCR_CARS ?? 'atlas-v16').split(',')) {
      const [from, to] = span.split(':').map(Number) as [number, number];
      rows.push(await drive(race, roadChainageAt, id, from, Math.min(to, race.route.length - 200))); writeFileSync(out!, JSON.stringify(rows));
    }
  } finally { vi.unstubAllGlobals(); }
}, 7_200_000);
