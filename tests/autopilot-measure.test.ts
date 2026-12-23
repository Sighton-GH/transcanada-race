import { afterEach, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { PhysicsWorld } from '../src/app/physics-world';
import { Autopilot } from '../src/ai/autopilot';
import { routeFollowingControl, type RouteFollowerObstacle } from '../src/ai/physical-agents';
import { carriagewayLayout } from '../src/world/carriageway';
import { buildRoadGeometry, buildRoadSurface, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { buildGroundGeometry } from '../src/world/ground-surface';
import { TerrainGrid, type TerrainPackage } from '../src/world/terrain';
import { WorldRoute, type RoutePackage, type WorldManifest } from '../src/world/route';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT } from '../src/vehicles';

// Opt-in measurement only (TCR_AUTOPILOT_MEASURE=out.json): average speed of watch mode against the car's top speed.
const out = process.env.TCR_AUTOPILOT_MEASURE;
const worlds: PhysicsWorld[] = [];
afterEach(() => worlds.splice(0).forEach(w => w.dispose()));
function slice(pkg: RoutePackage, fromM: number, toM: number): WorldRoute {
  const pts = pkg.points.filter(p => p.chainage >= fromM && p.chainage <= toM).map(p => ({ ...p, chainage: p.chainage - fromM }));
  return new WorldRoute({ ...pkg, points: pts, id: `${pkg.id}-${fromM}`, startApproach: undefined, meshVertexJoinsFromM: undefined, meshStationSpacingM: undefined } as RoutePackage);
}
async function drive(route: WorldRoute, land: { positions: Float32Array; indices: Uint32Array } | null, id: string) {
  const def = getVehicleDefinition(id), start = route.sample(30), offset = Math.min(2.2, start.width * .23);
  const state = createVehicleState(def, { x: start.x + Math.cos(start.heading) * offset, y: start.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: start.z - Math.sin(start.heading) * offset });
  state.heading = start.heading;
  const world = await PhysicsWorld.create(buildRoadSurface(route), land, state); worlds.push(world);
  const pilot = new Autopilot();
  // TCR_TRAFFIC=1: same-way traffic as real bodies, driven as rivals drive, about one car every 250 m in each lane near the car.
  type Car = { id: string; lane: number; speed: number; progressM: number };
  const traffic: Car[] = [];
  let nextId = 0, spawnAtM = 400, carsMet = 0;
  const spawn = (fromM: number) => {
    while (spawnAtM < Math.min(route.length - 200, fromM + 1500)) {
      const lanes = carriagewayLayout(route.sample(spawnAtM).width).laneCentresM, lane = lanes[nextId % lanes.length]!;
      const s = route.sample(spawnAtM), carId = nextId % 2 ? 'aurora-e' : 'atlas-v16', d = getVehicleDefinition(carId);
      const car = createVehicleState(d, { x: s.x + Math.cos(s.heading) * lane, y: s.y + ROAD_SURFACE_RISE_M + d.cogHeightM, z: s.z - Math.sin(s.heading) * lane });
      car.heading = s.heading; car.rotation = { x: 0, y: Math.sin(s.heading / 2), z: 0, w: Math.cos(s.heading / 2) };
      const speed = 22 + (nextId % 5) * 3; car.speedMps = speed;
      try { world.addAgent(`t${nextId}`, car); traffic.push({ id: `t${nextId}`, lane, speed, progressM: spawnAtM }); carsMet++; } catch { /* overlaps or over budget: skip */ }
      nextId++; spawnAtM += 250 / Math.max(1, lanes.length) + (nextId % 3) * 40;
    }
  };
  let lastImpacts = 0, progressM = 30, ticks = 0, recovers = 0, nearTop = 0, minEdgeM = Infinity, issue: string | null = null;
  while (ticks < 120 * 900 && progressM < route.length - 30) {
    let obstacles: RouteFollowerObstacle[] = [];
    if (process.env.TCR_TRAFFIC) {
      spawn(progressM);
      for (const car of [...traffic]) if (car.progressM < progressM - 300) { world.removeAgent(car.id); traffic.splice(traffic.indexOf(car), 1); }
      // Traffic sees the player, as the game's rivals and traffic do (PhysicalAgentCoordinator.obstacles).
      const me = route.project(state.position.x, state.position.z, progressM, 60);
      const player: RouteFollowerObstacle = { id: 'player', progressM: me.chainage, laneOffsetM: me.lateral, direction: 1, speedMps: Math.max(0, state.speedMps), lengthM: def.lengthM, widthM: def.widthM };
      obstacles = traffic.map(car => {
        const a = world.getAgent(car.id)!.state, p = route.project(a.position.x, a.position.z, car.progressM, 60), d = getVehicleDefinition(a.definitionId);
        car.progressM = p.chainage;
        world.setAgentInput(car.id, routeFollowingControl(a, route, { progressM: p.chainage, laneOffsetM: car.lane, targetSpeedMps: car.speed, endM: route.length, grip: 1, obstacles: [player] }).input, { grip: 1 });
        return { id: car.id, progressM: p.chainage, laneOffsetM: p.lateral, direction: 1 as const, speedMps: Math.max(0, a.speedMps), lengthM: d.lengthM, widthM: d.widthM };
      });
    }
    const step = pilot.step(state, route, { progressM, endM: route.length, elapsedS: ticks * VEHICLE_FIXED_DT, grip: 1, obstacles, divided: true });
    if (process.env.TCR_OBS && progressM > Number(process.env.TCR_OBS) && progressM < Number(process.env.TCR_OBS) + 200 && ticks % 15 === 0) process.stderr.write(`O s=${progressM.toFixed(0)} path=${step.laneOffsetM.toFixed(2)} v=${state.speedMps.toFixed(1)} tgt=${step.targetSpeedMps.toFixed(1)} ` + obstacles.filter(o => Math.abs(o.progressM - progressM) < 120).map(o => `${o.id}@${(o.progressM - progressM).toFixed(0)}/${o.laneOffsetM.toFixed(1)}/${o.speedMps.toFixed(0)}`).join(' ') + '\n');
    if (step.recover) recovers++;
    if (process.env.TCR_DEBUG && ticks % 30 === 0) { const pp = route.project(state.position.x, state.position.z, progressM, 100); process.stderr.write(`D ${(ticks/120).toFixed(2)} s=${progressM.toFixed(0)} lat=${pp.lateral.toFixed(2)} path=${step.laneOffsetM.toFixed(2)} w=${pp.sample.width.toFixed(1)} v=${state.speedMps.toFixed(1)} tgt=${step.targetSpeedMps.toFixed(1)} steer=${step.input.steer.toFixed(3)} k=${(step.curvaturePerM*1000).toFixed(2)} yaw=${state.yawRate.toFixed(3)} latv=${state.lateralSpeedMps.toFixed(2)}\n`); }
    world.step(step.input, { grip: 1 }); ticks++;
    const local = world.body.translation();
    if (Math.hypot(local.x, local.z) > 2048) world.rebase({ x: Math.round(local.x / 256) * 256, y: 0, z: Math.round(local.z / 256) * 256 });
    const p = route.project(state.position.x, state.position.z, progressM, 100);
    progressM = p.chainage;
    if (process.env.TCR_IMPACT && world.impactCount !== lastImpacts) { lastImpacts = world.impactCount; process.stderr.write(`IMPACT ${progressM.toFixed(1)} v=${state.speedMps.toFixed(1)} dy=${(state.position.y - p.sample.y).toFixed(3)} lat=${p.lateral.toFixed(2)} wheels=${Object.values(state.wheels).map(w => w.grounded ? 1 : 0).join('')} grade=${p.sample.grade.toFixed(4)} dmg=${state.damage.structure.toFixed(3)} with=${world.lastImpact?.otherActorId ?? 'surface'} side=${world.lastImpact?.side} dv=${world.lastImpact?.deltaVMps.toFixed(1)}\n`); }
    if (process.env.TCR_FINE && progressM > Number(process.env.TCR_FINE) && progressM < Number(process.env.TCR_FINE) + 120 && ticks % 3 === 0) process.stderr.write(`F s=${progressM.toFixed(1)} v=${state.speedMps.toFixed(2)} thr=${step.input.throttle.toFixed(2)} brk=${step.input.brake.toFixed(2)} n=${step.input.nitro?1:0} steer=${step.input.steer.toFixed(3)} ang=${state.steeringAngleRad.toFixed(4)} yaw=${state.yawRate.toFixed(3)} latv=${state.lateralSpeedMps.toFixed(2)} loads=${Object.values(state.wheels).map(w => (w.normalLoadN/1000).toFixed(1)).join(',')} gear=${state.gear}\n`);
    if (state.speedMps >= def.stockTopSpeedMps * .9) nearTop++;
    minEdgeM = Math.min(minEdgeM, p.sample.width / 2 - Math.abs(p.lateral) - def.widthM / 2);
    if (state.destroyed || state.position.y < p.sample.y - 3) { issue = `destroyed or fell at ${progressM.toFixed(0)} m`; break; }
  }
  const timeS = ticks * VEHICLE_FIXED_DT;
  return { id, km: +(progressM / 1000).toFixed(2), timeS: +timeS.toFixed(1), avgKmh: +(progressM / timeS * 3.6).toFixed(1), topKmh: +(def.stockTopSpeedMps * 3.6).toFixed(0), peakKmh: +(state.peakSpeedMps * 3.6).toFixed(0), nearTopPct: +(nearTop / ticks * 100).toFixed(1), recovers, minEdgeM: +minEdgeM.toFixed(2), carsMet, impacts: world.impactCount, damage: +state.damage.structure.toFixed(3), issue };
}
it.skipIf(!out)('measures watch mode pace', async () => {
  const manifest = JSON.parse(readFileSync('public/world/route-manifest.json', 'utf8')) as WorldManifest;
  const dev = new WorldRoute(JSON.parse(readFileSync(`public${manifest.route.url}`, 'utf8')) as RoutePackage);
  const terrain = new TerrainGrid(JSON.parse(readFileSync(`public${manifest.terrain!.url}`, 'utf8')) as TerrainPackage);
  const land = buildGroundGeometry(terrain, buildRoadGeometry(dev).samples).surface;
  const hope = JSON.parse(readFileSync('assets/geodata/hope-drive/world/route-b49a78331277f987.json', 'utf8')) as RoutePackage;
  const cars = (process.env.TCR_CARS ?? 'northstar-rs,aurora-e,atlas-v16').split(',');
  const all: Array<[string, WorldRoute, typeof land | null]> = [['dev 0-7.9 km', dev, land], ['hope km 40-70', slice(hope, 40000, 70000), null], ['hope km 130-160', slice(hope, 130000, 160000), null]];
  const roads = all.filter(([name]) => !process.env.TCR_ROAD || name.startsWith(process.env.TCR_ROAD));
  const rows: unknown[] = [];
  for (const [name, route, ground] of roads) for (const id of cars) { const r = { road: name, ...(await drive(route, ground, id)) }; rows.push(r); process.stderr.write(JSON.stringify(r) + '\n'); }
  writeFileSync(out!, JSON.stringify(rows, null, 1));
}, 1_800_000);
