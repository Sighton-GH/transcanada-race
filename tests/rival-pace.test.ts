// Rivals at race pace when out of sight (realism audit item 2, 17 Dec 2026). 06-RACER-AI, D39.
import { describe, expect, it } from 'vitest';
import { createRivals, rivalOpenRoadMps, stepRivals } from '../src/ai/rivals';
import { moveSpare, rivalCruiseSpeedMps, rivalFuelPace, rivalRoadLimitMps, rivalStyle, rivalTrafficFactor, routeCurvatureSampler, type RoadShape } from '../src/ai/rival-pace';
import { getVehicleDefinition, requestService, VEHICLES } from '../src/vehicles';
import type { RouteMetadata } from '../src/race/types';

const kmh = (mps: number) => mps * 3.6;
const ROAD = 100 / 3.6;

describe('open-road rival pace', () => {
  it('holds 80 to 97% of the car\'s own top speed on a straight, whatever the limit, spread by driver pace', () => {
    const def = getVehicleDefinition('atlas-v16');
    const slow = rivalCruiseSpeedMps(def, { pace: .79 }, 1, 0), fast = rivalCruiseSpeedMps(def, { pace: .95 }, 1, 0);
    expect(slow).toBeCloseTo(def.stockTopSpeedMps * .8, 6); expect(fast).toBeCloseTo(def.stockTopSpeedMps * .97, 6);
    // Never more than the car can do by itself: no hidden catch-up (D39).
    for (const car of VEHICLES) expect(rivalCruiseSpeedMps(car, { pace: 1 }, 1, 0)).toBeLessThan(car.stockTopSpeedMps);
  });
  it('slows on a wet road and with engine damage', () => {
    const def = getVehicleDefinition('atlas-v16'), dry = rivalCruiseSpeedMps(def, { pace: .9 }, 1, 0);
    expect(rivalCruiseSpeedMps(def, { pace: .9 }, .65, 0)).toBeLessThan(dry);
    expect(rivalCruiseSpeedMps(def, { pace: .9 }, 1, .5)).toBeLessThan(dry);
  });
  it('each driver keeps inside what tyres and brakes hold, the bold ones closer to it', () => {
    const careful = rivalStyle({ pace: .79, caution: .98, consistency: .99 }), bold = rivalStyle({ pace: .95, caution: .73, consistency: .82 });
    for (const key of ['slowCornerG', 'fastCornerG', 'brakeG', 'cruiseShare', 'throttle'] as const) expect(bold[key], key).toBeGreaterThan(careful[key]);
    expect(bold.slowCornerG).toBeLessThan(1); expect(bold.fastCornerG).toBeLessThan(bold.slowCornerG); expect(bold.headwayS).toBeLessThan(careful.headwayS);
  });
  it('a driver from a save made before the field was spread drives exactly as it did', () => {
    // Leila Stone and Jules Hart as they were until January 2027: a save keeps each rival's own traits.
    const leila = rivalStyle({ pace: .95, caution: .8, efficiency: .85, consistency: .88 }), jules = rivalStyle({ pace: .79, caution: .96, efficiency: .91, consistency: .93 });
    const was = { cruiseShare: [.97, .8], slowCornerG: [.96152, .76528], fastCornerG: [.7432, .5648], brakeG: [.6832, .5048], headwayS: [.3794, .6916], closingMps2: [6.332, 4.548], throttle: [1, .92], nitroRoomMps: [6.504, 11.856], wander: [.035882, .024118], tyreShare: [.72, .72] };
    for (const [key, [fast, slow]] of Object.entries(was) as [keyof typeof was, number[]][]) { expect(leila[key], key).toBeCloseTo(fast!, 4); expect(jules[key], key).toBeCloseTo(slow!, 4); }
  });
  it('goes on getting slower below the careful driver and quicker above the quick one, without a step, and never beyond the car or its tyres', () => {
    let last = rivalStyle({ pace: .55 });
    for (let pace = .55; pace <= 1.0001; pace += .005) {
      const style = rivalStyle({ pace: Math.min(1, pace) });
      for (const key of ['cruiseShare', 'slowCornerG', 'fastCornerG', 'brakeG', 'throttle'] as const) { expect(style[key], `${key} at ${pace.toFixed(3)}`).toBeGreaterThanOrEqual(last[key] - 1e-9); expect(style[key] - last[key], `${key} at ${pace.toFixed(3)}`).toBeLessThan(.03); }
      last = style;
    }
    expect(last.cruiseShare).toBeLessThan(1); expect(last.tyreShare).toBeLessThan(.85); expect(last.brakeG).toBeLessThan(1);
  });
  it('has a field with aces, quick and steady drivers and some most players can beat', () => {
    const pace = createRivals(['atlas-v16']).map(r => r.traits.pace), between = (low: number, high: number) => pace.filter(p => p >= low && p < high).length;
    expect(between(.97, 1.01)).toBe(3); expect(between(.88, .97)).toBe(5); expect(between(.79, .88)).toBe(3); expect(between(.6, .79)).toBe(4);
  });
  it('reads the slope from the road, so a climb slows a wasteful driver out of sight as it does near the player', () => {
    const climb = routeCurvatureSampler(() => ({ heading: 0, grade: .05 }), 3000), [flat, hill] = [undefined, climb.gradeAt!(1500)].map(grade => rivalOpenRoadMps(createRivals(['atlas-v16']).find(r => r.id === 'luca-roy')!, {}, 20_000, 1, grade));
    expect(climb.gradeAt!(1500)).toBeCloseTo(.05, 6); expect(hill!).toBeLessThan(flat! * .95);
  });
  it('eases off to make the next station rather than run dry, and only then', () => {
    expect(rivalFuelPace(1, .00001, 40_000)).toBe(1);
    const tight = rivalFuelPace(.4, .00001, 60_000); expect(tight).toBeLessThan(1); expect(tight).toBeGreaterThanOrEqual(.5);
  });
});

describe('bends and traffic', () => {
  const def = getVehicleDefinition('atlas-v16'), [rival] = createRivals(['atlas-v16']);
  // 5 km straight, a 250 m radius bend from 5 km to 5.4 km, then straight again.
  const bendAt: RoadShape = Object.assign((s: number) => s >= 5000 && s <= 5400 ? 1 / 250 : 0, {});
  const limit = (s: number, shape: RoadShape = bendAt, inLane = false) => rivalRoadLimitMps(rival!, def, shape, s, 20_000, 1, inLane);
  it('brakes for a bend ahead, from far enough back, and takes it near its corner speed', () => {
    const style = rivalStyle(rival!.traits), corner = limit(5200), g = corner * corner / 250 / 9.80665;
    expect(g).toBeGreaterThan(style.fastCornerG - .01); expect(g).toBeLessThan(style.slowCornerG + .01);
    // From any point before it, the planned braking still gets down to the corner speed in time.
    for (const back of [50, 150, 300]) expect(limit(5000 - back)).toBeLessThanOrEqual(Math.sqrt(corner ** 2 + 2 * 9.80665 * style.brakeG * (back + 20)));
    expect(limit(2000)).toBeGreaterThan(90);
  });
  it('is slower for a bend over a crest, where the tyres carry less, and on a wet road', () => {
    const crested: RoadShape = Object.assign((s: number) => bendAt(s), { verticalAt: (s: number) => s >= 5000 && s <= 5400 ? -.0012 : 0 });
    expect(limit(5200, crested)).toBeLessThan(limit(5200) - 1);
    expect(rivalRoadLimitMps(rival!, def, bendAt, 5200, 20_000, .6)).toBeLessThan(limit(5200) * .85);
  });
  it('takes the racing line faster than the lane, and loses it when held to the lane', () => {
    const lined: RoadShape = Object.assign((s: number) => bendAt(s), { lineCurvatureAt: (s: number) => bendAt(s) * .8, lineOffsetAt: () => 0 });
    expect(limit(5200, lined)).toBeGreaterThan(limit(5200, lined, true) * 1.05);
  });
  it('moves across the road more slowly the harder the bend already works the tyres', () => {
    expect(moveSpare(60, 0)).toBe(1); expect(moveSpare(60, 1 / 600)).toBeLessThan(.5); expect(moveSpare(80, 1 / 300)).toBe(.25);
  });
  it('traffic ahead costs pace but never stops a rival', () => {
    expect(rivalTrafficFactor(undefined, 0)).toBe(1);
    const cars = (n: number) => Array.from({ length: n }, (_, i) => ({ progressM: 50 + i * 20, direction: 1 as const }));
    expect(rivalTrafficFactor(cars(2), 0)).toBeCloseTo(1 / 1.2, 9);
    expect(rivalTrafficFactor(cars(9), 0)).toBe(.6);
    expect(rivalTrafficFactor([{ progressM: 50, direction: -1 }, { progressM: 500, direction: 1 }], 0)).toBe(1);
  });
  it('reads curvature from route headings', () => {
    const radius = 400, sample = (s: number) => ({ heading: s < 1000 ? 0 : (s - 1000) / radius });
    const curvatureAt = routeCurvatureSampler(sample, 3000);
    expect(curvatureAt(500)).toBeCloseTo(0, 9);
    expect(curvatureAt(2000)).toBeCloseTo(1 / radius, 6);
  });
  it('an unseen rival is fast on the straight and slows through the bend', () => {
    const route: RouteMetadata = { id: 'pace-fixture', hash: 'x', lengthM: 20000, availableLengthM: 20000, complete: true, progressIsContinuous: true,
      roadSpeedMps: ROAD, curvatureAt: bendAt };
    const [rival] = createRivals(['atlas-v16']).slice(0, 1);
    rival!.releaseS = 0;
    let t = 0, onStraight = 0, inBend = Infinity;
    while (rival!.progressM < 5400 && t < 300) {
      t += 1 / 60; stepRivals([rival!], 1 / 60, t, route, 1);
      if (rival!.progressM > 2500 && rival!.progressM < 3500) onStraight = Math.max(onStraight, rival!.speedMps);
      if (rival!.progressM > 5050 && rival!.progressM < 5350) inBend = Math.min(inBend, rival!.speedMps);
    }
    expect(kmh(onStraight)).toBeGreaterThan(300);
    expect(inBend).toBeLessThan(Math.sqrt(9.80665 * rivalStyle(rival!.traits).slowCornerG * 250) + 2);
  });
});


it('returns an interrupted far rival service to racing so it can retry', () => {
  const [rival] = createRivals(['atlas-v16']);
  const r = rival!, v = r.vehicle, route: RouteMetadata = { id: 'station-fixture', hash: 'x', lengthM: 20000, availableLengthM: 20000, complete: true, progressIsContinuous: true, roadSpeedMps: ROAD, servicePointsM: [500] };
  r.status = 'servicing'; r.progressM = 500; r.nextServiceM = 500; r.energy = .2;
  v.fuelL = 10; v.speedMps = 2;
  expect(requestService(v, 'stationary')).toBe(true);
  v.service.phase = 'connecting';
  stepRivals([r], 1 / 120, 1, route, 1);
  expect(v.service.phase).toBe('cancelled');
  expect(r.status).toBe('racing');
  expect(r.nextServiceM).toBe(500);
  expect(r.history.at(-1)?.kind).toBe('service-interrupted');
  for (let i = 0; i < 15 * 120 && !r.history.some(h => h.kind === 'service-start'); i++) stepRivals([r], 1 / 120, 1 + i / 120, route, 1);
  expect(r.history.some(h => h.kind === 'service-start')).toBe(true);
  expect(r.status).toBe('servicing');
});


it('does not refuel a far rival at a station it already missed', () => {
  const [rival] = createRivals(['atlas-v16']);
  const r = rival!, v = r.vehicle, route: RouteMetadata = { id: 'missed-station-fixture', hash: 'x', lengthM: 20000, availableLengthM: 20000, complete: true, progressIsContinuous: true, roadSpeedMps: ROAD, servicePointsM: [500, 10000] };
  r.status = 'racing'; r.progressM = 520; r.nextServiceM = 500; r.energy = .2; v.fuelL = 10;
  stepRivals([r], 1 / 120, 1, route, 1);
  expect(r.nextServiceM).toBe(10000);
  expect(v.service.phase).toBe('idle');
  expect(r.status).toBe('racing');
});


it('keeps backward travel and lateral skid out of forward rival progress', () => {
  const route: RouteMetadata = { id: 'signed-progress-fixture', hash: 'x', lengthM: 20000, availableLengthM: 20000, complete: true, progressIsContinuous: true, roadSpeedMps: ROAD };
  const [back, slide] = createRivals(['atlas-v16']);
  for (const r of [back!, slide!]) { r.status = 'racing'; r.progressM = 500; }
  back!.vehicle.speedMps = -10;
  slide!.vehicle.speedMps = 0; slide!.vehicle.lateralSpeedMps = 12;
  const dt = 1 / 120;
  stepRivals([back!, slide!], dt, 1, route, 1);
  expect(back!.progressM).toBeCloseTo(500 - 10 * dt, 8);
  expect(back!.vehicle.distanceM).toBeGreaterThan(0);
  expect(slide!.progressM).toBeCloseTo(500, 8);
  expect(slide!.vehicle.distanceM).toBeGreaterThan(0);
});
