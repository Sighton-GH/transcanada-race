import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { easeCorridor, WorldRoute, type RoutePackage } from '../src/world/route';
import { easeCentreline } from '../src/world/centreline-easing';
import { JOIN_TURN_M } from '../src/world/route-sections';
import { migrateCanyonReplay, migrateCanyonSave } from '../src/world/canyon-migration';
import { createCampaign } from '../src/race/campaign';
import { createVehicleState, getVehicleDefinition } from '../src/vehicles';
import type { ReplayData } from '../src/race/replay';

it('G02/G03 retains the Golden stations, deck interiors and legacy lane offsets', () => {
  const root = 'assets/geodata/hwy1-golden-banff/world/';
  const file = JSON.parse(readFileSync(root + 'route-manifest.json', 'utf8'))
    .route.url.split('/')
    .pop();
  const data: RoutePackage = JSON.parse(readFileSync(root + file, 'utf8'));
  const source = new WorldRoute(data);
  const historic = easeCentreline(data.points, data.origin, { denseStartM: JOIN_TURN_M + 10 });
  const old = new WorldRoute({ ...data, points: historic.points, eased: true });
  easeCorridor(data);
  const route = new WorldRoute(data, source);
  expect(route.length).toBe(source.length);
  for (const s of [2450, 3100, 4600, 5170, 6800, 8650, 10700]) {
    expect(route.sample(s).structure).toBe('bridge');
    expect(route.sample(s).width).toBe(9);
    expect(route.undividedAt(s)).toBe(false);
  }
  expect(route.sample(14600).width).toBeCloseTo(12.6);
  const progressM = 3200,
    a = old.sample(progressM),
    b = route.sample(progressM);
  const position = { x: a.x + Math.cos(a.heading) * 1.8, y: a.y + 0.7, z: a.z - Math.sin(a.heading) * 1.8 };
  const vehicle = createVehicleState(getVehicleDefinition('atlas-v16'), position);
  vehicle.heading = a.heading;
  const campaign = createCampaign({ carId: vehicle.definitionId, mode: 'free-drive' });
  campaign.progressM = progressM;
  const save = {
    schemaVersion: 1 as const,
    releaseId: 'legacy',
    datasetId: route.id,
    routeHash: 'test',
    vehicle,
    campaign,
    settingsRef: 'settings:v1',
    globalPosition: route.frame.toGlobal(position),
  };
  const car = { ...position, heading: a.heading, id: 'player' };
  const replay = { frames: [{ progressM, vehicles: [car] }] } as ReplayData;
  for (let i = 0; i < 2; i++) {
    migrateCanyonSave(route, save);
    migrateCanyonReplay(route, replay);
    expect(vehicle.position.y).toBeCloseTo(b.y + 0.7);
    expect(route.project(car.x, car.z, progressM).lateral).toBeCloseTo(1.8, 1);
    expect(vehicle.heading).toBeCloseTo(b.heading);
    expect(car.x).toBeCloseTo(vehicle.position.x);
  }
});
