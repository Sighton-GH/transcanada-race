import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { Autopilot } from '../src/ai/autopilot';
import { DRIVE, FlatOutDriver } from '../src/ai/flat-out';
import { FlatOutLine, GRID_M, LOAD_SPEEDS, ROAD_USE, smoothOffsets } from '../src/ai/flat-out-line';
import { steeringGains } from '../src/ai/flat-out-steering';
import type { RouteFollowerObstacle } from '../src/ai/physical-agents';
import { crossSection } from '../src/world/carriageway';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { WorldRoute, type RouteCoordinate } from '../src/world/route';
import { raceWorld } from './support/ground-tiles';
import { createVehicleState, getVehicleDefinition, VEHICLES, VEHICLE_FIXED_DT as dt } from '../src/vehicles';

// G06 Physics, G08 Controls, G09 Opponents: watch mode's flat-out driver. Synthetic roads are test geometry only.
interface Shape { bare?: boolean; lengthM?: number; undivided?: boolean; width?: number; turn?: (s: number) => number; height?: (s: number) => number }
function road(shape: Shape = {}): WorldRoute {
  const origin = { lat: 49.3, lon: -123.1, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
  let chainage = 0, x = 0, z = 0, heading = 0;
  for (let s = 0; s <= (shape.lengthM ?? 5000); s += 10) {
    if (s > 0) { heading += (shape.turn?.(s) ?? 0) * 10; x += Math.sin(heading) * 10; z += Math.cos(heading) * 10; }
    const geo = frame.toGlobal({ x, y: shape.height?.(s) ?? 0, z });
    if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
    points.push({ ...geo, chainage, width: shape.width ?? 9.2, sourceId: 'synthetic-flat-out-fixture' });
  }
  const lone = new WorldRoute({ schemaVersion: 1, id: 'synthetic-flat-out', title: 'Synthetic flat-out fixture', fullRouteComplete: false, elevationStatus: 'test fixture',
    sourceIds: ['synthetic-flat-out-fixture'], origin, points, ...(shape.undivided ? { undivided: true } : {}) });
  // One section of a joined race route: that is where the streamed road has paved shoulders.
  return shape.bare ? lone : new WorldRoute(lone.data, undefined, [{ route: lone, startM: 0, endM: lone.length, offsetM: 0 }]);
}
/** Pavement with its shoulders as one strip, as the game's streamed road is flat across. */
function pavement(route: WorldRoute) {
  const positions: number[] = [], indices: number[] = [];
  for (let s = 0, i = 0; s <= route.length; s += 5, i++) {
    const p = route.sample(s);
    for (const o of [-9, 9]) positions.push(p.x + Math.cos(p.heading) * o, p.y + ROAD_SURFACE_RISE_M, p.z - Math.sin(p.heading) * o);
    if (i) { const a = (i - 1) * 2, b = a + 1, c = i * 2, d = c + 1; indices.push(a, c, b, b, c, d); }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}
const worlds: PhysicsWorld[] = [];
afterEach(() => worlds.splice(0).forEach(world => world.dispose()));
type Car = { id: string; fromM: number; lateralM: number; speedMps: number; direction?: 1 | -1; widthM?: number; lengthM?: number; /** Moves over by this much, at 1.2 m/s, once the driver is `atS` from it. */ closes?: { byM: number; atS: number } };
async function drive(route: WorldRoute, id: string, options: { startMps?: number; seconds?: number; cars?: Car[]; fromM?: number; help?: number } = {}) {
  const def = getVehicleDefinition(id), fromM = options.fromM ?? 40, start = route.sample(fromM);
  const state = createVehicleState(def, { x: start.x, y: start.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: start.z }); state.assists.steering = false; state.heading = start.heading; state.speedMps = options.startMps ?? 0; state.gear = options.startMps ? def.gearRatios.length : 1;
  const world = await PhysicsWorld.create(pavement(route), null, state); worlds.push(world);
  const pilot = new Autopilot(), cars = options.cars ?? [];
  const movedM = new Map<string, number>();
  let progressM = fromM, worstOffM = 0, closestM = Infinity, slowestMps = Infinity, recovers = 0, widestM = 0, t = 0, airborneS = 0;
  for (; t < (options.seconds ?? 90) && progressM < route.length - 700; t += dt) {
    for (const { id: car, fromM: at, speedMps, closes } of cars) if (closes && (movedM.has(car) || at + speedMps * t - progressM < (state.speedMps - speedMps) * closes.atS)) movedM.set(car, Math.sign(closes.byM) * Math.min(Math.abs(closes.byM), Math.abs(movedM.get(car) ?? 0) + 1.2 * dt));
    const obstacles: RouteFollowerObstacle[] = cars.map(car => ({ id: car.id, progressM: car.fromM + car.speedMps * (car.direction ?? 1) * t, laneOffsetM: car.lateralM + (movedM.get(car.id) ?? 0), direction: car.direction ?? 1, speedMps: car.speedMps, lengthM: car.lengthM ?? 4.6, widthM: car.widthM ?? 1.85 }));
    const step = pilot.step(state, route, { progressM, endM: route.length, elapsedS: t, grip: 1, obstacles, divided: true, autodriveHelp: options.help });
    if (step.recover) recovers++;
    world.step(step.input, { grip: 1, autodriveHelp: options.help });
    const p = route.project(state.position.x, state.position.z, progressM, 60); progressM = p.chainage;
    if (t > 3) { worstOffM = Math.max(worstOffM, Math.abs(p.lateral - step.laneOffsetM)); slowestMps = Math.min(slowestMps, state.speedMps); }
    widestM = Math.max(widestM, Math.abs(p.lateral) + def.widthM / 2);
    if (Object.values(state.wheels).every(w => !w.grounded)) airborneS += dt;
    for (const o of obstacles) if (Math.abs(o.progressM - progressM) < (def.lengthM + o.lengthM) / 2) closestM = Math.min(closestM, Math.abs(o.laneOffsetM - p.lateral) - (def.widthM + o.widthM) / 2);
    if (state.destroyed) break;
  }
  return { seconds: t, progressM, averageMps: (progressM - fromM) / t, worstOffM, closestM, slowestMps, recovers, impacts: world.impactCount, widestM, airborneS, peakMps: state.peakSpeedMps };
}

describe('flat-out line over the paved width', () => {
  it('uses the shoulders a car can drive on and stays on the pavement', () => {
    const route = road({ turn: s => s > 1500 && s <= 1900 ? .0025 : 0 }), def = getVehicleDefinition('atlas-v16'), line = new FlatOutLine(route, def), section = crossSection(9.2);
    let least = Infinity, most = -Infinity;
    for (let s = 200; s < 4000; s += 5) { const o = line.offsetAt(s); least = Math.min(least, o); most = Math.max(most, o); expect(o - def.widthM / 2).toBeGreaterThan(section.pavedLeftM); expect(o + def.widthM / 2).toBeLessThan(section.pavedRightM); }
    // From the outside (left) of a right-hand bend, across to its inside on the right shoulder, beyond the lanes.
    expect(least).toBeLessThan(-3); expect(most).toBeGreaterThan(9.2 / 2 - def.widthM / 2);
  });
  it('stays on the lanes of a road without shoulders', () => {
    const def = getVehicleDefinition('atlas-v16'), line = new FlatOutLine(road({ bare: true, turn: s => .002 * Math.sin(s / 200) }), def);
    for (let s = 50; s < 4900; s += 7) expect(Math.abs(line.offsetAt(s)) + def.widthM / 2).toBeLessThan(4.6);
  });
  it('has a line over the whole route, also where a divided stretch has one lane each way', async () => {
    const { route } = await raceWorld(), def = getVehicleDefinition('atlas-v16'), one: number[] = [], bad: number[] = [];
    for (let s = 0; s < route.length; s += 8) if (!route.undividedAt(s) && crossSection(route.sample(s).width).lanes === 1) one.push(s);
    expect(one.length).toBeGreaterThan(100);
    // One such stretch spoils the line of the two kilometres before it, and the throttle with it.
    for (const s of one.filter((m, i) => !i || m - one[i - 1]! > 100)) { const line = new FlatOutLine(route, def); for (let m = s - 1600; m < s + 400; m += 40) if (!Number.isFinite(line.offsetAt(m))) bad.push(m); }
    expect(bad).toEqual([]);
  }, 60_000);
  it('turns less than the road does', () => {
    const route = road({ turn: s => s > 1500 && s <= 1600 ? .004 : 0 }), line = new FlatOutLine(route, getVehicleDefinition('northstar-rs'));
    let sharpest = 0;
    for (let i = 100; i < 300; i++) { const [a, b, c] = [i - 1, i, i + 1].map(j => line.at(j)) as [ReturnType<FlatOutLine['at']>, ReturnType<FlatOutLine['at']>, ReturnType<FlatOutLine['at']>]; sharpest = Math.max(sharpest, Math.abs(b.chunk.bend[b.k]! + a.chunk.offset[a.k]! - 2 * b.chunk.offset[b.k]! + c.chunk.offset[c.k]!) / GRID_M ** 2); }
    expect(sharpest).toBeLessThan(.004 * .75);
  });
  it('carries on without a step from one solved stretch to the next, and keeps only those near the car', () => {
    const route = road({ lengthM: 12000, turn: s => .0012 * Math.sin(s / 260) }), line = new FlatOutLine(route, getVehicleDefinition('aurora-e'));
    let jump = 0; for (let i = 1; i < line.count - 1; i++) { const a = line.at(i - 1), b = line.at(i), c = line.at(i + 1); jump = Math.max(jump, Math.abs(a.chunk.offset[a.k]! - 2 * b.chunk.offset[b.k]! + c.chunk.offset[c.k]!)); }
    expect(jump).toBeLessThan(.25); expect(line.solvedChunks).toBeLessThanOrEqual(5);
  });
  it('gives the same line when worked out ahead a little at a time', () => {
    const route = road({ lengthM: 9000, turn: s => .0012 * Math.sin(s / 260), height: s => 4 * Math.sin(s / 170) }), def = getVehicleDefinition('atlas-v16'), whole = new FlatOutLine(route, def), ahead = new FlatOutLine(route, def);
    for (let i = 0; i < 1100; i++) { for (let k = 0; k < 6; k++) ahead.prepare(i + 200); ahead.at(i); }
    expect(ahead.solvedChunks).toBeLessThanOrEqual(5);
    for (let i = 0; i < 1100; i++) whole.at(i);
    for (let i = 1000; i < 1100; i++) { const a = ahead.at(i), b = whole.at(i); expect(a.chunk.offset[a.k]).toBeCloseTo(b.chunk.offset[b.k]!, 9); expect(a.chunk.crestMps[a.k]).toBe(b.chunk.crestMps[b.k]); }
  });
  it('holds bounds and fixed starting points in the least-squares solve', () => {
    const n = 60, zero = () => new Float64Array(n), low = zero().fill(-2), high = zero().fill(2), out = zero(); for (let i = 25; i < 32; i++) low[i] = 1;
    out[0] = -1.5; out[1] = -1.5; out[2] = -1.5;
    smoothOffsets(n, zero(), low, high, zero(), zero().fill(1e-5), out, 3);
    expect(out[0]).toBeCloseTo(-1.5, 6); expect(out[2]).toBeCloseTo(-1.5, 6);
    for (let i = 25; i < 32; i++) expect(out[i]).toBeGreaterThan(.94);
    for (let i = 0; i < n; i++) expect(Math.abs(out[i]!)).toBeLessThan(2.06);
  });
  it('sees a crest unload the tyres and a dip take the room under the floor, more with speed', () => {
    const hump = (sign: number) => road({ height: s => sign * 3 * Math.exp(-(((s - 2000) / 60) ** 2)) }), def = getVehicleDefinition('atlas-v16'), L = LOAD_SPEEDS.length;
    const at = (route: WorldRoute, l: number) => { const line = new FlatOutLine(route, def); let load = Infinity, room = Infinity, crest = Infinity; for (let i = 235; i < 265; i++) { const { chunk, k } = line.at(i); load = Math.min(load, chunk.load[k * L + l]!); room = Math.min(room, chunk.room[k * L + l]!); crest = Math.min(crest, chunk.crestMps[k]!); } return { load, room, crest }; };
    const crest = hump(1), dip = hump(-1);
    expect(at(crest, 0).load).toBeGreaterThan(at(crest, 3).load); expect(at(crest, 3).load).toBeLessThan(.4); expect(at(crest, 0).crest).toBeLessThan(110);
    expect(at(dip, 0).room).toBeGreaterThan(.15); expect(at(dip, 6).room).toBeLessThan(ROAD_USE.floorClearM);
  });
});

describe('preview steering', () => {
  it.each(VEHICLES.map(v => v.id))('settles %s on a bend without staying beside it, with and without the stability assist', id => {
    const def = getVehicleDefinition(id);
    for (const stability of [true, false]) for (const v of [30, 80, 130]) {
      const g = steeringGains(def, v, stability), a = def.wheelbaseM * (1 - def.frontWeightFraction), b = def.wheelbaseM - a, m = def.massKg, C = 2 * def.corneringStiffnessNPerRad, front = C * def.frontWeightFraction, rear = C - front, inertia = m * (def.lengthM ** 2 + def.widthM ** 2) / 12;
      // The bend starts a second and a half ahead of the car.
      const bend = 6 / (v * v); let e = 0, slip = 0, turn = 0, yaw = 0, worst = 0;
      for (let t = 0; t < 14; t += 1 / 240) {
        const curve = (ahead: number) => t + ahead > 1.5 ? bend : 0;
        let angle = -(g.off * e + g.slip * slip + g.turn * turn + g.yaw * yaw); for (let i = 0; i < g.preview.length; i++) angle += g.preview[i]! * curve((i + .5) / 40);
        const Ff = front * (angle - (slip + a * yaw) / v), Fr = rear * -(slip - b * yaw) / v, assist = stability ? 3.2 * (v * angle / def.wheelbaseM - yaw) : 0;
        e += (slip + v * turn) / 240; turn += (yaw - v * curve(0)) / 240; const dSlip = (Ff + Fr) / m - v * yaw, dYaw = (a * Ff - b * Fr) / inertia + assist; slip += dSlip / 240; yaw += dYaw / 240;
        worst = Math.max(worst, Math.abs(e));
      }
      expect(worst).toBeLessThan(.35); expect(Math.abs(e)).toBeLessThan(.08);
    }
  });
});

describe('flat-out driving in actual Rapier', () => {
  const winding = () => road({ lengthM: 7000, turn: s => s > 500 && s < 6500 ? .0011 * Math.sin((s - 500) / 190) : 0 });
  it.each(['northstar-rs', 'atlas-v16', 'aurora-e', 'kestrel-918'])('holds %s inside its margin to the pavement edge through fast bends at over 300 km/h', async id => {
    const r = await drive(winding(), id, { startMps: 70 });
    expect(r).toMatchObject({ impacts: 0, recovers: 0 }); expect(r.averageMps * 3.6).toBeGreaterThan(300); expect(r.worstOffM).toBeLessThan(ROAD_USE.outsideMarginM);
  });
  it('goes straight on, without weaving, where the road\'s centre jumps sideways', async () => {
    // As at km 535.04 of the race route: the centre line steps across within 20 m and the pavement goes with it.
    const r = await drive(road({ turn: s => s === 2500 ? .045 : s === 2520 ? -.045 : 0 }), 'monarch-ss', { startMps: 95 });
    expect(r).toMatchObject({ impacts: 0, recovers: 0 }); expect(r.progressM).toBeGreaterThan(4200); expect(r.slowestMps * 3.6).toBeGreaterThan(330); expect(r.worstOffM).toBeLessThan(.8);
  });
  it('does not leave the ground over a crest or hit its floor in a dip', async () => {
    for (const sign of [1, -1]) { const r = await drive(road({ height: s => sign * 5 * Math.exp(-(((s - 2500) / 110) ** 2)) }), 'atlas-v16', { startMps: 80 }); expect(r).toMatchObject({ impacts: 0, recovers: 0, airborneS: 0 }); expect(r.progressM).toBeGreaterThan(4200); }
  });
  it('weaves through traffic in both lanes of a divided road at speed', async () => {
    const lanes = crossSection(9.2).laneCentresM as [number, number];
    // Two abreast (so only the shoulder is open), then staggered cars and lorries.
    const cars: Car[] = [{ id: 'a', fromM: 900, lateralM: lanes[0], speedMps: 27 }, { id: 'b', fromM: 902, lateralM: lanes[1], speedMps: 27 }, { id: 'c', fromM: 1300, lateralM: lanes[1], speedMps: 28, widthM: 2.55, lengthM: 12 },
      { id: 'd', fromM: 1420, lateralM: lanes[0], speedMps: 25 }, { id: 'e', fromM: 1700, lateralM: lanes[0], speedMps: 25, widthM: 2.55, lengthM: 12 }, { id: 'f', fromM: 1790, lateralM: lanes[1], speedMps: 30 }];
    const r = await drive(road(), 'atlas-v16', { startMps: 80, cars });
    expect(r).toMatchObject({ impacts: 0, recovers: 0 }); expect(r.closestM).toBeGreaterThan(.2); expect(r.slowestMps * 3.6).toBeGreaterThan(250); expect(r.widestM).toBeLessThan(crossSection(9.2).pavedRightM);
  });
  it('slips through a gap that closes when it is too late to stop, instead of braking into the cars', async () => {
    // The left car moves over when the driver is a second or so away, which leaves 15 cm on either side. Lanes only, so there is no other way.
    const half = (getVehicleDefinition('atlas-v16').widthM + 1.9) / 2;
    for (const [byM, atS] of [[.5, 1], [.7, 1], [.7, 1.6]] as const) {
      const cars: Car[] = [{ id: 'left', fromM: 1400, lateralM: .6 - half - .15 - byM, speedMps: 25, widthM: 1.9, closes: { byM, atS } }, { id: 'right', fromM: 1401, lateralM: .6 + half + .15, speedMps: 25, widthM: 1.9 }];
      const r = await drive(road({ bare: true }), 'atlas-v16', { startMps: 100, seconds: 30, cars });
      expect(r.closestM, `${byM} m, ${atS} s`).toBeGreaterThan(0); expect(r.slowestMps).toBeGreaterThan(100);
    }
  });
  it('goes round a car in a fast bend that only its wings hold it in, on the side that is open', async () => {
    // Radius 340 m at over 300 km/h is well past what the tyres hold without downforce, and watch mode takes it with its help. The cars in it stand a lane to the right and left in turn.
    const lanes = crossSection(9.2).laneCentresM as [number, number], cars: Car[] = [0, 1, 2, 3, 4, 5].map(i => ({ id: `c${i}`, fromM: 1050 + i * 260, lateralM: lanes[i % 2]! + (i % 2 ? .3 : -.3), speedMps: 24 }));
    for (const side of [1, -1]) {
      const r = await drive(road({ turn: s => s > 1000 && s < 3600 ? side / 340 : 0 }), 'atlas-v16', { startMps: 105, cars, help: 1 });
      expect(r, `bend ${side}`).toMatchObject({ impacts: 0, recovers: 0 }); expect(r.closestM).toBeGreaterThan(.1); expect(r.widestM).toBeLessThan(crossSection(9.2).pavedRightM);
    }
  });
  it('passes a slow car between oncoming ones on a two-way road, and waits behind it when it cannot', async () => {
    const route = road({ undivided: true, width: 9 }), slow: Car = { id: 'slow', fromM: 800, lateralM: 1.85, speedMps: 22, widthM: 2.55, lengthM: 12 };
    const open = await drive(route, 'aurora-e', { startMps: 60, cars: [slow, { id: 'on1', fromM: 1500, lateralM: -1.85, speedMps: 25, direction: -1 }, { id: 'on2', fromM: 2500, lateralM: -1.85, speedMps: 25, direction: -1, widthM: 2.55, lengthM: 12 }] });
    expect(open).toMatchObject({ impacts: 0, recovers: 0 }); expect(open.closestM).toBeGreaterThan(.15); expect(open.averageMps * 3.6).toBeGreaterThan(220);
    // Lorries nose to tail the other way and one ahead: it follows, and touches nothing.
    const wall: Car[] = Array.from({ length: 60 }, (_, i) => ({ id: `w${i}`, fromM: 700 + i * 30, lateralM: -1.85, speedMps: 20, direction: -1 as const, widthM: 2.55, lengthM: 12 }));
    const shut = await drive(route, 'atlas-v16', { startMps: 50, seconds: 14, cars: [{ ...slow, fromM: 500 }, { ...slow, id: 'slow2', fromM: 500, lateralM: 4.6 }, ...wall] });
    expect(shut.closestM).toBeGreaterThan(0); expect(shut.progressM).toBeLessThan(500 + 22 * 14);
  });
  it('gets round a car standing right in front of it, and stops short of one it cannot pass', async () => {
    for (const [ahead, lengthM] of [[3, 4.6], [8, 12], [14, 4.6], [20, 12]] as const) {
      const def = getVehicleDefinition('atlas-v16'), car: Car = { id: 'dead', fromM: 40 + ahead + (def.lengthM + lengthM) / 2, lateralM: 0, speedMps: 0, lengthM };
      const r = await drive(road({ lengthM: 1500 }), 'atlas-v16', { cars: [car], seconds: 25 });
      expect(r).toMatchObject({ impacts: 0, recovers: 0 }); expect(r.closestM).toBeGreaterThan(.1); expect(r.progressM).toBeGreaterThan(300);
    }
    // The whole road shut: it waits with room to steer out once it opens.
    const wall: Car[] = [-7, -4.5, -2, 0, 2, 4.5, 7].map((lateralM, i) => ({ id: `w${i}`, fromM: 500, lateralM, speedMps: 0 }));
    const shut = await drive(road({ lengthM: 1500 }), 'atlas-v16', { cars: wall, startMps: 30, seconds: 25 });
    expect(shut).toMatchObject({ impacts: 0, recovers: 0 }); expect(shut.progressM).toBeLessThan(500 - 4.6 - 12);
  }, 60000);
  it('plans about thirty times a second', () => { expect(120 / DRIVE.planTicks).toBeGreaterThanOrEqual(24); expect(new FlatOutDriver()).toBeDefined(); });
});
