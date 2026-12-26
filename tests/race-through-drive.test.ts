import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { routeFollowingControl } from '../src/ai/physical-agents';
import { PhysicsWorld } from '../src/app/physics-world';
import { stoppingCollisionSpan, streamingDemand } from '../src/app/swept-collision-span';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT as dt, type VehicleState } from '../src/vehicles';
import { openRaceWorld } from '../src/race/open-race-world';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import type { WorldRoute } from '../src/world/route';
import { raceWorldFetch } from './support/race-world-fetch';
import { localVerticalAt } from '../src/world/race-vertical';
import { tunnelSpanAt, tunnelSpans } from '../src/world/tunnel-lining';
import { ROADSIDE_M } from '../src/world/carriageway';

// Opt-in through-drive of the joined race route (src/world/race-world.ts), every section's tiles
// streamed by one coordinator into one frame, as the game streams them, and its sections loaded and let go on the way. TCR_RACE_DRIVE=from:to
// picks the joined chainages (default: the whole route), e.g. TCR_RACE_DRIVE=168000:176000 to
// cross the Hope join. The unmodified car only receives steering, throttle and brake; any
// impact, fall or departure from the pavement fails, and so do fewer than four wheels on the
// road within 10 m of a join. TCR_RACE_DRIVE_LANE drives off the centre line (metres, right
// positive), TCR_RACE_DRIVE_DEBUG logs the wheels near each join, TCR_RACE_DRIVE_OUT names a JSON report.
const span = process.env.TCR_RACE_DRIVE;
const model = getVehicleDefinition('atlas-v16');

/** Test driver: route following plus anticipation of abrupt grade changes and tight bends. */
function driver(route: WorldRoute, fromM: number, toM: number) {
  const limits = new Uint8Array(Math.ceil(route.length) + 1).fill(25);
  let lastGrade = 0;
  // Only the stretch that is driven, and a little beyond.
  for (let i = Math.max(1, route.firstPointFrom(fromM - 200)); i < route.pointCount; i++) {
    const a = route.pointAt(i - 1), b = route.pointAt(i);
    if (a.chainage > toM + 500) break;
    const grade = (b.y - a.y) / (b.chainage - a.chainage), change = Math.abs(grade - lastGrade);
    lastGrade = grade;
    // A section join is a step of a metre or two sideways: slow over it, as over a grade break.
    const join = (route.data.sectionJoins ?? []).includes(b.chainage);
    if (change < .035 && !join) continue;
    const speed = join ? 12 : change > .1 ? 7 : 12;
    for (let m = Math.max(0, Math.floor(a.chainage) - 110); m < Math.min(limits.length, a.chainage + 30); m++) limits[m] = Math.min(limits[m]!, speed);
  }
  for (let m = Math.max(0, Math.floor(fromM / 5) * 5 - 200); m < Math.min(route.length - 10, toM + 500); m += 5) {
    const turn = Math.abs(route.sample(m + 10).heading - route.sample(m).heading), bend = Math.min(turn, 2 * Math.PI - turn) / 10;
    if (bend < 1e-4) continue;
    const v = Math.sqrt(3 / bend);
    for (let k = Math.max(0, m - 150); k <= m + 10 && k < limits.length; k++) limits[k] = Math.min(limits[k]!, v);
  }
  return (vehicle: VehicleState, station: number, grip: number, endM: number) => routeFollowingControl(vehicle, route, {
    progressM: station, laneOffsetM: Number(process.env.TCR_RACE_DRIVE_LANE ?? 0), targetSpeedMps: limits[Math.floor(station)]!, endM: route.length, stopM: endM, grip,
  }).input;
}

it.skipIf(!span)('G02/G03/G06/G19 streams the joined race route across its section joins without impacts', async () => {
  const fetched: string[] = [];
  const race = await openRaceWorld(raceWorldFetch(fetched));
  const { route, manifest } = race;
  const [fromText, toText] = (span ?? '').split(':');
  const fromM = Math.max(0, Number(fromText) || 0), toM = Math.min(route.length - 40, Number(toText) || route.length - 40);
  const start = route.sample(fromM);
  const vehicle = createVehicleState(model, { x: start.x, y: start.y + ROAD_SURFACE_RISE_M + model.cogHeightM + .05, z: start.z });
  vehicle.heading = start.heading;
  const controls = driver(route, fromM, toM);
  const physics = await PhysicsWorld.create(null, null, vehicle);
  let pilot: WorldStreamingPilot | undefined;
  const surfaces = new Set<string>(), sectionsSeen = new Set<number>();
  const joins = route.data.sectionJoins ?? [];
  let station = fromM, ticks = 0, rebases = 0, peakDistance = 0, lastProgress = fromM, lastAdvanceTick = 0, stepMs = 0;
  const joinWheels = joins.map(() => 4), joinCrossed = joins.map(() => false);
  vi.stubGlobal('fetch', raceWorldFetch());
  try {
    pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, {
      useStreamedSurfaces() {},
      installStreamedSurface(id, kind) {
        const key = id + '/' + kind;
        expect(surfaces.has(key)).toBe(false);
        surfaces.add(key);
        return () => { expect(surfaces.delete(key)).toBe(true); };
      },
    }, new AbortController().signal, undefined, 'handoff', undefined, { waterLevelLocal: race.terrain.waterLevelLocal }, undefined, race.store);
    // As TransCanadaGame.installHandoffPose: collision under the start first, then the car.
    pilot.resetCoverage();
    let projected = route.project(vehicle.position.x, vehicle.position.z, fromM, 50);
    expect((await pilot.prepareCoverage(streamingDemand(vehicle, projected, 1, 4))).ready).toBe(true);
    physics.setVehicle(vehicle);
    const o = physics.origin;
    // Height too, as the game does: the earth's curve puts Ontario 28 km below the origin, where 32-bit heights only resolve 2 mm.
    physics.rebase({ x: Math.round((vehicle.position.x - o.x) / 256) * 256, y: Math.round((vehicle.position.y - o.y) / 256) * 256, z: Math.round((vehicle.position.z - o.z) / 256) * 256 });
    let required = '';
    const grip = 1, tunnels = tunnelSpans(route);
    // As the game: gravity follows the local vertical at the car (src/world/race-vertical.ts).
    let lean = 0;
    while (ticks < 120 * 16 * 3600) {
      const demand = { ...streamingDemand(vehicle, projected, grip, 4), actorSpans: [stoppingCollisionSpan(route, vehicle, projected, grip, 5)] };
      const readiness = pilot.readiness(demand), key = readiness.requiredTileIds.join(':');
      if (!readiness.ready || key !== required) {
        const result = await pilot.prepareCoverage(demand);
        expect(result.ready, JSON.stringify(result)).toBe(true);
        required = key;
      }
      pilot.setOccupiedCollisionSpans([stoppingCollisionSpan(route, vehicle, projected, grip, 1)]);
      if (ticks % 120 === 0) pilot.near(station, vehicle.speedMps);
      if (ticks % 120 === 0) for (const i of race.store.loadedIndexes) sectionsSeen.add(i);
      if (ticks % 120 === 0) { const up = localVerticalAt(route.frame, vehicle.position).up; physics.setGravityUp(up); lean = Math.max(lean, Math.acos(up.y) * 180 / Math.PI); }
      const inTunnel = projected.distance <= projected.sample.width / 2 + ROADSIDE_M && !!tunnelSpanAt(tunnels, projected.chainage);
      const stepStart = performance.now();
      physics.step(controls(vehicle, station, grip, toM), { grip, gradeRad: Math.atan(projected.sample.grade), ambientTemperatureC: 15, windForwardMps: 0 }, dt, inTunnel);
      stepMs += performance.now() - stepStart;
      ticks++;
      // The fuel stops are not part of this test: keep the tank from running dry over 440 km.
      vehicle.fuelL = Math.max(vehicle.fuelL, 20);
      const { x, y, z } = vehicle.position;
      projected = route.project(x, z, station, 350);
      station = projected.chainage;
      peakDistance = Math.max(peakDistance, projected.distance);
      if (vehicle.destroyed || physics.impactCount || physics.belowStreamedFloor(y) || projected.distance > projected.sample.width / 2) {
        throw new Error('Drive lost pavement or impacted a collider');
      }
      const dx = x - physics.origin.x, dz = z - physics.origin.z;
      if (Math.hypot(dx, dz) > 2048) { physics.rebase({ x: Math.round(dx / 256) * 256, y: Math.round((y - physics.origin.y) / 256) * 256, z: Math.round(dz / 256) * 256 }); rebases++; }
      const wheels = Object.values(vehicle.wheels).filter(wheel => wheel.grounded).length;
      joins.forEach((join, i) => {
        if (Math.abs(station - join) <= 10) joinWheels[i] = Math.min(joinWheels[i]!, wheels);
        if (process.env.TCR_RACE_DRIVE_DEBUG && Math.abs(station - join) <= 15) console.info(JSON.stringify({ station: +station.toFixed(2), lateral: +projected.lateral.toFixed(2), y: +(y - projected.sample.y).toFixed(3), speed: +vehicle.speedMps.toFixed(1), wheels: Object.fromEntries(Object.entries(vehicle.wheels).map(([k, w]) => [k, w.grounded ? +w.compressionM.toFixed(3) : null])) }));
        if (station > join + 10 && !joinCrossed[i]) { joinCrossed[i] = true; console.info(JSON.stringify({ join, minutes: +(ticks * dt / 60).toFixed(1), wheels: joinWheels[i] })); }
      });
      if (station > lastProgress + 1) { lastProgress = station; lastAdvanceTick = ticks; }
      if (ticks - lastAdvanceTick > 120 * 15) throw new Error('Vehicle stalled');
      if (station > toM - 40 && Math.abs(vehicle.speedMps) < .15) break;
    }
    const report = { dataset: route.id, fromM, toM, station, minutes: +(ticks * dt / 60).toFixed(1), rebases, peakDistance, joins, joinWheels, joinCrossed,
      peakTiles: pilot.diagnostics(station).peakInstalledTiles, tilesFetched: fetched.length, peakFrameLeanDeg: +lean.toFixed(2), sectionLoads: race.store.counts.loads, sectionsSeen: [...sectionsSeen], sectionsAtEnd: race.store.loadedIndexes, sectionMB: +(race.store.counts.bytes / 1e6).toFixed(1), impacts: physics.impactCount, physicsStepMs: +(stepMs / ticks).toFixed(4) };
    console.info(JSON.stringify(report));
    if (process.env.TCR_RACE_DRIVE_OUT) { mkdirSync('artifacts/temp', { recursive: true }); writeFileSync(process.env.TCR_RACE_DRIVE_OUT, JSON.stringify(report, null, 2)); }
    joins.forEach((join, i) => { if (join > fromM + 20 && join < toM - 20) { expect(joinCrossed[i]).toBe(true); expect(joinWheels[i]).toBe(4); } });
    expect(physics.impactCount).toBe(0);
    expect(station).toBeGreaterThan(toM - 40);
  } catch (error) {
    console.error(JSON.stringify({ station, ticks, impacts: physics.impactCount, speedMps: vehicle.speedMps, peakDistance, fuelL: vehicle.fuelL, joinWheels }));
    throw error;
  } finally {
    try { pilot?.dispose(); } finally { physics.dispose(); vi.unstubAllGlobals(); }
  }
  expect(surfaces.size).toBe(0);
}, 16 * 60 * 60_000);
