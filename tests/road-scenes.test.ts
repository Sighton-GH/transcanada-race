import {VergePlanner} from '../src/ai/verge';
import {crossSection} from '../src/world/carriageway';
import { besideQueue, clearLane, openCarriageway, shoulderLine, shoulderWeight } from '../src/ai/scene-line';
/** Roadworks and crash scenes: where they are, what stands there and how drivers take them (D42, D37, G09, G17, G25). */
import { beforeAll, describe, expect, it } from 'vitest';
import { CLOSURE_DRIVING, LaneClosures, type ClosureRoadUser } from '../src/ai/lane-closures';
import { RoadSceneSolids } from '../src/app/road-scene-solids';
import { carriagewayLayout, twoWayLaneCentres } from '../src/world/carriageway';
import { stationsForRoute } from '../src/world/fuel-stations';
import { JUNCTION_SPANS } from '../src/world/junction-spans';
import { loadRaceWorld } from '../src/world/race-world';
import { itemPose, sceneLayout, solidHalfM, type SceneItem } from '../src/world/road-scene-layout';
import { linkPavementAt } from '../src/world/road-links';
import { adoptScenePlan, closedRange, closureShare, newScenePlan, REAL_WORKS, roadScenes, roadSpot, SCENE_RULES, validScenePlan, type RoadScene } from '../src/world/road-scenes';
import type { WorldRoute } from '../src/world/route';
import { raceWorldFetch } from './support/race-world-fetch';

const SEEDS = [1, 85860390, 0xfffffff0, 20261223, 77, 4242, 99999];
let route: WorldRoute, plans: (readonly RoadScene[])[];
beforeAll(async () => { route = (await loadRaceWorld(raceWorldFetch())).route; plans = SEEDS.map(seed => roadScenes(route, newScenePlan(seed)).slice()); }, 120_000);
const corners = (item: SceneItem): [number, number][] => {
  const [w, , l] = solidHalfM(item.model)!, c = Math.cos(item.turnRad), s = Math.sin(item.turnRad); return ([[-w, -l], [w, -l], [w, l], [-w, l]] as const).map(([x, z]) => [item.lateralM + x * c + z * s, item.s - x * s + z * c]);
};

describe('where the scenes are', () => {
  it('follows from the seed alone and differs between drives', () => {
    expect(roadScenes(route, newScenePlan(SEEDS[1]!))).toEqual(plans[1]);
    const places = plans.map(list => list.filter(s => !s.project).map(s => Math.round(s.closedFromM / 100)).join());
    expect(new Set(places).size).toBe(SEEDS.length);
  });
  it('has both kinds all along the highway, not too many, and the real works in every drive', () => {
    for (const list of plans) {
      expect(list.length).toBeGreaterThan(38); expect(list.length).toBeLessThan(65);
      for (const kind of ['construction', 'accident'] as const) expect(list.filter(s => s.kind === kind).length).toBeGreaterThan(12);
      expect(list.filter(s => s.project).map(s => s.id).sort()).toEqual(REAL_WORKS.map(w => `works-${w.id}`).sort());
      for (const works of REAL_WORKS) { const s = list.find(item => item.id === `works-${works.id}`)!; expect(s.closedFromM).toBeGreaterThanOrEqual(works.fromM); expect(s.closedToM).toBeLessThanOrEqual(works.toM + 500); }
      list.slice(1).forEach((s, i) => expect(s.closedFromM - list[i]!.endM).toBeGreaterThan(SCENE_RULES.apartM * .8));
      expect(list[0]!.kind).toBe('accident'); expect(list[0]!.closedFromM).toBeLessThan(15_000);
    }
  });
  it('keeps clear of junctions, fuel stops, bridges, tunnels, joins and changes of width', () => {
    for (const s of plans.flat()) {
      for (let at = s.taperFromM - 50; at <= s.endM + 50; at += 10) { const p = route.sample(at); expect(p.structure ?? 'none', `${s.id} ${at}`).not.toMatch(/bridge|tunnel/); expect(Math.abs(p.width - route.sample(s.closedFromM).width)).toBeLessThan(.61); }
      if (s.side === 'right') for (const [a, b] of JUNCTION_SPANS) expect(a > s.endM || b < s.taperFromM, `${s.id} at a junction`).toBe(true);
      for (const station of stationsForRoute(route.id)) expect(Math.abs(station.chainageM - s.closedFromM)).toBeGreaterThan(300);
    }
  });
  it('always leaves a whole lane open that is really one of the road', () => {
    for (const s of plans.flat()) for (let at = s.taperFromM + 1; at < s.endM; at += 9) {
      const range = closedRange(s, at)!, width = route.sample(at).width, lanes = route.twoWayAt(at) ? [...twoWayLaneCentres(width).ours, ...twoWayLaneCentres(width).theirs] : carriagewayLayout(width).laneCentresM;
      expect(Math.min(...lanes.map(m => Math.abs(m - s.openLaneM)))).toBeLessThan(.05);
      // 2.7 m clear: wider than anything in traffic.
      expect(range[0] >= s.openLaneM + 1.35 || range[1] <= s.openLaneM - 1.35, `${s.id} ${at} ${range} ${s.openLaneM}`).toBe(true);
    }
  });
});

describe('plans that are saved', () => {
  it('puts nothing near a drive that was saved before there were scenes', () => {
    const plan = adoptScenePlan(77, 300_000.4), list = roadScenes(route, plan); expect(validScenePlan(plan)).toBe(true); expect(list.length).toBeGreaterThan(5);
    for (const s of list) expect(s.signsFromM).toBeGreaterThanOrEqual(302_400);
  });
  it('refuses what is not a plan', () => {
    for (const bad of [null, 3, [], {}, { version: 2, seed: 1, fromM: 0 }, { version: 1, seed: -1, fromM: 0 }, { version: 1, seed: 1.5, fromM: 0 }, { version: 1, seed: 1, fromM: NaN }, { version: 1, seed: 1, fromM: -4 }, { version: 1, seed: 2 ** 40, fromM: 0 }]) expect(validScenePlan(bad)).toBe(false);
    expect(roadScenes(route, undefined)).toEqual([]);
  });
});

describe('what stands there', () => {
  it('keeps everything heavy out of the open lane and off each other', () => {
    for (const s of plans.flat()) {
      const solids = sceneLayout(route, s).items.filter(item => solidHalfM(item.model)); if (s.lanesClosed) expect(solids.length).toBeGreaterThan(3);
      for (const item of solids) for (const [x] of corners(item)) expect(Math.abs(x - s.openLaneM), `${s.id} ${s.look} ${item.model.kind}`).toBeGreaterThan(1.4);
      for (let i = 0; i < solids.length; i++) for (let j = i + 1; j < solids.length; j++) {
        const a = solids[i]!, b = solids[j]!; if (a.model.kind === 'barrier' || b.model.kind === 'barrier' || Math.abs(a.s - b.s) > 13 || a.model.kind === 'paver' || b.model.kind === 'paver') continue; // The truck tips into the paver.
        expect(overlapM(corners(a), corners(b)), `${s.id} ${s.look}: ${a.model.kind} in ${b.model.kind}`).toBeLessThan(.45);
      }
    }
  });
  it('signs a closure in order, and the oncoming traffic too where they share a lane', () => {
    for (const s of plans.flat()) {
      if (!s.lanesClosed || [0, .25, .5, .75, 1].some(k => route.sample(s.signsFromM + (s.taperFromM - s.signsFromM) * k).structure === 'tunnel')) continue; // No signs inside a tunnel.
      const signs = sceneLayout(route, s).items.filter(i => i.model.kind === 'sign' && Math.abs(i.turnRad) < 1).sort((a, b) => a.s - b.s).map(i => i.model.kind === 'sign' ? i.model.face : '');
      expect(signs[0]).toBe(s.kind === 'construction' ? 'works-ahead' : 'crash-ahead'); expect(signs[1]).toBe(`max-${s.postedKmh}`);
      const signals = sceneLayout(route, s).items.filter(i => i.model.kind === 'signal'); expect(signals).toHaveLength(s.shared ? 2 : 0);
    }
  });
  it('puts no sign in the lane of a ramp that lies on the shoulder', () => {
    const inTheWay: string[] = []; let beside = 0;
    for (const list of plans) for (const scene of list) for (const item of sceneLayout(route, scene).items) {
      if (item.model.kind !== 'sign' || item.s < scene.signsFromM) continue;
      const { route: part, offsetM } = route.sectionAt(item.s), at = item.s - offsetM, p = part.sample(at), lies = (d: number) => linkPavementAt(part, p.x + Math.cos(p.heading) * d, p.z - Math.sin(p.heading) * d, at).some(hit => hit.lane && Math.abs(hit.y - p.y) < 1.5);
      if (item.lateralM > 0 && lies(p.width / 2 + 2)) beside++;
      if (lies(item.lateralM)) inTheWay.push(`${scene.id} at ${item.s.toFixed(0)}`);
    }
    expect(beside).toBeGreaterThan(10); expect(inTheWay).toEqual([]);
  });
  it('stands on the road, upright to it', () => {
    for (const s of plans[1]!) for (const item of sceneLayout(route, s).items.slice(0, 40)) {
      const pose = itemPose(route, item), spot = roadSpot(route, item.s, item.lateralM); expect(Math.hypot(pose.x - spot.x, pose.y - spot.y, pose.z - spot.z)).toBeLessThan(.12);
      const dot = pose.up[0] * pose.forward[0] + pose.up[1] * pose.forward[1] + pose.up[2] * pose.forward[2]; expect(Math.abs(dot)).toBeLessThan(1e-6); expect(pose.up[1]).toBeGreaterThan(.99);
    }
  });
  it('is solid near the player only, and gone with the plan', () => {
    const bodies = new Set<number>(); let next = 0; const physics = { addFixture: () => { bodies.add(next); return { handle: next++, setCollisionGroups: () => undefined } as never; }, removeFixture: (c: { handle: number }) => { bodies.delete(c.handle); } };
    const solids = new RoadSceneSolids(physics as never, route), plan = newScenePlan(SEEDS[1]!), s = plans[1]![4]!;
    solids.update(plan, s.closedFromM - 5000); expect(bodies.size).toBe(0); solids.update(plan, s.closedFromM - 800); expect(bodies.size).toBeGreaterThan(5); expect(solids.count).toBe(bodies.size);
    solids.update(plan, s.closedFromM + 6000); expect([...bodies].length).toBeLessThan(200); solids.update(undefined, s.closedFromM); expect(bodies.size).toBe(0);
  });
});
/** How deep two convex shapes are in each other, 0 when apart. */
function overlapM(a: [number, number][], b: [number, number][]): number {
  let least = Infinity;
  for (const shape of [a, b]) for (let i = 0; i < shape.length; i++) {
    const [x0, y0] = shape[i]!, [x1, y1] = shape[(i + 1) % shape.length]!, l = Math.hypot(x1 - x0, y1 - y0), nx = (y1 - y0) / l, ny = (x0 - x1) / l, span = (s: [number, number][]) => { const d = s.map(([x, y]) => x * nx + y * ny); return [Math.min(...d), Math.max(...d)] as const; }, p = span(a), q = span(b);
    least = Math.min(least, p[1] - q[0], q[1] - p[0]);
  }
  return Math.max(0, least);
}

describe('how drivers take them', () => {
  const closuresFor = (seed: number) => new LaneClosures(route).follow(newScenePlan(seed));
  it('gives every driver a speed they can brake down to, and full pace again after it', () => {
    const c = closuresFor(SEEDS[1]!);
    for (const s of c.scenes) for (const driver of ['civilian', 'police', 'rival', 'autopilot'] as const) {
      const at = (m: number) => c.limitMps(m, 1, driver), inside = at((s.closedFromM + s.closedToM) / 2); expect(inside).toBeLessThan(80); expect(inside).toBeGreaterThan(12); expect(at(s.endM + 1)).toBeGreaterThan(inside);
      for (let m = s.taperFromM - 900; m < s.taperFromM; m += 30) { const v = at(m), next = at(m + 30); if (Number.isFinite(v)) expect((v * v - next * next) / 60).toBeLessThan(CLOSURE_DRIVING.brakeMps2[driver] + .01); }
    }
    const divided = c.scenes.find(s => s.lanesClosed && !route.twoWayAt(s.closedFromM))!; expect(c.limitMps(divided.closedFromM, -1, 'civilian')).toBe(Infinity);
  });
  it('has a racer fall in behind a slow car it would only reach where the lanes have narrowed', () => {
    const c = closuresFor(SEEDS[1]!), s = c.scenes.find(item => item.lanesClosed > 0 && !item.shared)!;
    const car = (progressM: number, direction: 1 | -1 = 1) => [{ id: 'car', progressM, speedMps: 20, direction }], ask = (at: number, others: ReturnType<typeof car>) => c.queueMps(at, 60, 'racer', others, 'rival');
    expect(ask(s.taperFromM - 380, car(s.taperFromM - 170))).toBeLessThan(50); // Meets it among the cones.
    expect(ask(s.taperFromM - 14, car(s.taperFromM))).toBeCloseTo(20); // Right behind: its speed.
    expect(ask(s.taperFromM - 500, car(s.taperFromM - 450))).toBe(Infinity); // Long past it by then.
    expect(ask(s.taperFromM - 14, car(s.taperFromM, -1))).toBe(Infinity); expect(ask(s.taperFromM + 10, car(s.taperFromM))).toBe(Infinity);
    expect(c.queueMps(s.taperFromM - 14, 60, 'car', car(s.taperFromM), 'rival')).toBe(Infinity);
  });
  it('shuts the closed part, and what stands beside the open lane, to everyone', () => {
    const c = closuresFor(SEEDS[1]!);
    for (const s of c.scenes) {
      if (!s.lanesClosed) continue; const strips = c.obstacles(s.closedFromM).filter(o => o.id.startsWith(`${s.id}-`)); expect(strips.length).toBeGreaterThan(4);
      for (const o of strips) expect(Math.abs(o.laneOffsetM - s.openLaneM) - o.widthM / 2, `${s.id}`).toBeGreaterThan(1.3);
      const mid = (s.closedFromM + s.closedToM) / 2; expect(c.occupies(mid, (s.lineM + s.outerM) / 2)).toBe(true); expect(c.occupies(mid, s.openLaneM, 1.9)).toBe(false);
      expect(c.shut(s.closedFromM - 200).length).toBeGreaterThan(4); expect(c.shut(s.closedFromM - 2000).length).toBe(0);
    }
  });
  it('sends a driver in the lane that ends into the open one, and leaves the others where they are', () => {
    for (const seed of SEEDS) { const c = closuresFor(seed); for (const s of c.scenes) if (s.lanesClosed && !s.shared) { const shutLane = (s.lineM + s.outerM) / 2; expect(c.openLaneM(s.closedFromM, shutLane)).toBe(s.openLaneM); expect(c.openLaneM(s.closedFromM, s.openLaneM)).toBe(s.openLaneM); } }
  });
  it('tells a driver who stands among the cones where to leave for, and when', () => {
    const c = closuresFor(SEEDS[1]!);
    for (const s of c.scenes) {
      if (!s.lanesClosed) continue;
      const me = { id: 'me', progressM: (s.closedFromM + s.closedToM) / 2, laneOffsetM: (s.lineM + s.outerM) / 2, widthM: 1.9, lengthM: 4.5, speedMps: 0, direction: 1 as const };
      expect(c.leave(me, [me, ...c.obstacles(me.progressM)])).toEqual({ laneM: s.openLaneM, free: true });
      expect(c.leave(me, [{ ...me, id: 'coming', laneOffsetM: s.openLaneM, progressM: me.progressM - 60, speedMps: 40 }])!.free).toBe(false); expect(c.leave(me, [{ ...me, id: 'past', laneOffsetM: s.openLaneM, progressM: me.progressM + 30, speedMps: 40 }])!.free).toBe(true);
      // Spun round at the edge of the first cones: a strip still holds it, so it is let out as well.
      const held = c.obstacles(s.taperFromM).find(o => o.id.startsWith(`${s.id}-`) && o.progressM > s.taperFromM && o.progressM < s.closedFromM && Math.abs(o.laneOffsetM - s.outerM) < 3)!, side = Math.sign(s.lineM - s.outerM);
      expect(c.leave({ ...me, progressM: held.progressM, laneOffsetM: held.laneOffsetM + side * (held.widthM / 2 + .5) }, [])?.laneM, s.id).toBe(s.openLaneM);
      expect(c.leave({ ...me, laneOffsetM: s.openLaneM }, [])).toBeUndefined(); expect(c.leave({ ...me, speedMps: 40 }, [])).toBeUndefined(); expect(c.leave({ ...me, progressM: s.endM + 60 }, [])).toBeUndefined();
    }
  });
  it('gives the lane to the side that is in it, not to the side that is only on its way in', () => {
    const c = closuresFor(SEEDS[1]!), s = c.scenes.find(item => item.shared)!;
    const body = (progressM: number, direction: 1 | -1, speedMps: number): ClosureRoadUser => ({ progressM, speedMps, laneOffsetM: direction > 0 ? twoWayLaneCentres(route.sample(s.closedFromM).width).ours[0]! : s.openLaneM, direction, racing: false });
    // A body in the one open lane and a car of ours committed past its line: the body side has the green.
    c.updateTurns([body(s.closedFromM + 20, -1, 25), body(s.taperFromM - CLOSURE_DRIVING.ownWaitM + 5, 1, 6)], s.closedFromM, .1);
    expect(c.signals(s)).toEqual({ ours: false, theirs: true });
    // With the stretch empty again the light serves the player.
    c.updateTurns([body(s.taperFromM - CLOSURE_DRIVING.ownWaitM + 5, 1, 6)], s.closedFromM, .2);
    expect(c.signals(s).ours).toBe(true);
  });
  it('makes a racer wait for the light like anybody else', () => {
    const c = closuresFor(SEEDS[1]!), s = c.scenes.find(item => item.shared)!, own = twoWayLaneCentres(route.sample(s.closedFromM).width).ours[0]!;
    c.updateTurns([{ progressM: s.closedFromM + 20, speedMps: 25, laneOffsetM: s.openLaneM, direction: -1, racing: false }], s.closedFromM, .1);
    // The lateral matters: our own lane centre, not the open lane's, or the stop adds its roll-back allowance.
    expect(c.stopM(s.taperFromM - CLOSURE_DRIVING.ownWaitM - 20, 1, 6, own, true)).toBe(s.taperFromM - CLOSURE_DRIVING.ownWaitM);
  });
  it('lets nobody in behind a car still clearing the lane once our racer waits at its line', () => {
    const c = closuresFor(SEEDS[1]!), s = c.scenes.find(item => item.shared)!, own = twoWayLaneCentres(route.sample(s.closedFromM).width).ours[0]!;
    const theirs = (progressM: number): ClosureRoadUser => ({ progressM, speedMps: 25, laneOffsetM: s.openLaneM, direction: -1, racing: false });
    const waiting: ClosureRoadUser = { progressM: s.taperFromM - CLOSURE_DRIVING.ownWaitM - 3, speedMps: 0, laneOffsetM: own, direction: 1, racing: true };
    // A car is still in the stretch and our racer has stopped at its line: the light is red for both, so no car follows it in.
    c.updateTurns([theirs(s.closedFromM + 20), waiting], s.closedFromM, .1);
    expect(c.signals(s)).toEqual({ ours: false, theirs: false });
    // Once it has cleared, the racer has the lane.
    c.updateTurns([waiting], s.closedFromM, .2);
    expect(c.signals(s)).toEqual({ ours: true, theirs: false });
  });
  it('gives the lane back to a racer standing at its line once the stretch is empty', () => {
    const c = closuresFor(SEEDS[1]!), s = c.scenes.find(item => item.shared)!, own = twoWayLaneCentres(route.sample(s.closedFromM).width).ours[0]!;
    const theirs = (progressM: number): ClosureRoadUser => ({ progressM, speedMps: 25, laneOffsetM: s.openLaneM, direction: -1, racing: false }), theirLine = s.endM + CLOSURE_DRIVING.oncomingWaitM + 2;
    const waiting: ClosureRoadUser = { progressM: s.taperFromM - CLOSURE_DRIVING.ownWaitM - 3, speedMps: 0, laneOffsetM: own, direction: 1, racing: true };
    // The turn has gone to the oncoming side while our racer was still far back.
    c.updateTurns([theirs(theirLine)], s.closedFromM, .1);
    expect(c.signals(s)).toEqual({ ours: false, theirs: true });
    // The racer stops at its line; the next oncoming car is already at its own line, so the lane never sits empty for a whole turn.
    c.updateTurns([theirs(theirLine), waiting], s.closedFromM, .2);
    expect(c.signals(s)).toEqual({ ours: true, theirs: false });
  });
  it('lets one direction at a time through a shared lane, racers first', () => {
    const c = closuresFor(SEEDS[1]!), s = c.scenes.find(item => item.shared)!; let t = 0;
    const own = twoWayLaneCentres(route.sample(s.closedFromM).width).ours[0]!, step = (users: ClosureRoadUser[]) => { t += .1; c.updateTurns(users, s.closedFromM, t); return c.signals(s); };
    const theirs = (progressM: number, laneOffsetM = s.openLaneM): ClosureRoadUser => ({ progressM, speedMps: 0, laneOffsetM, direction: -1, racing: false }), racer = (progressM: number): ClosureRoadUser => ({ progressM, speedMps: 60, laneOffsetM: own, direction: 1, racing: true }), car = (progressM: number): ClosureRoadUser => ({ progressM, speedMps: 0, laneOffsetM: own, direction: 1, racing: false });
    const theirLine = s.endM + CLOSURE_DRIVING.oncomingWaitM + 2;
    expect(step([]).ours).toBe(true);
    expect(step([theirs(theirLine)])).toEqual({ ours: false, theirs: true }); expect(c.stopM(s.endM + CLOSURE_DRIVING.oncomingWaitM + 40, -1, 5, s.openLaneM)).toBeUndefined();
    // Somebody is inside: a racer waits at the line, and the car already in the lane gets the green to clear it. Racer
    // priority is over who enters next, not over who is already in there, and the car clears long before the racer arrives.
    const both = step([theirs(s.closedFromM + 20), theirs(theirLine), racer(s.taperFromM - 400)]); expect(both).toEqual({ ours: false, theirs: true });
    // While it is in there the next oncoming car is let in behind it, and our racer waits at the line.
    expect(c.stopM(s.taperFromM - 300, 1, 20, own, true)).toBe(s.taperFromM - CLOSURE_DRIVING.ownWaitM); expect(c.stopM(theirLine + 40, -1, 5, s.openLaneM)).toBeUndefined(); expect(c.sharedLaneM(s.taperFromM - 60, own, true)).toBeUndefined();
    // With the lane clear the racer takes it, and the oncoming cars are held at their line again.
    expect(step([theirs(theirLine), racer(s.taperFromM - 400)])).toEqual({ ours: true, theirs: false }); expect(c.stopM(theirLine + 40, -1, 5, s.openLaneM)).toBe(s.endM + CLOSURE_DRIVING.oncomingWaitM);
    // A racer that was passing somebody in the oncoming lane, with somebody coming: it waits at the line and steers back to
    // its own lane. With the lane clear it goes through the open lane like anybody else, which is what that lane is for.
    step([theirs(s.closedFromM + 20), racer(s.taperFromM - 90)]);
    expect(c.stopM(s.taperFromM - 90, 1, 15, s.openLaneM, true)).toBe(s.taperFromM - CLOSURE_DRIVING.ownWaitM); expect(c.sharedLaneM(s.taperFromM - 60, s.openLaneM, true)).toBeUndefined();
    step([theirs(theirLine), racer(s.taperFromM - 90)]);
    expect(c.stopM(s.taperFromM - 90, 1, 15, s.openLaneM, true)).toBeUndefined();
    // A car that has left the stretch no longer holds our side: it is not in the lane, so the racer goes.
    expect(step([theirs(s.taperFromM - 60), racer(s.taperFromM - 400)]).ours).toBe(true);
    // Rolled a little over the line, it still waits; well past it, it drives on.
    expect(c.stopM(s.endM + CLOSURE_DRIVING.oncomingWaitM - 3, -1, .5, s.openLaneM)).toBe(s.endM + CLOSURE_DRIVING.oncomingWaitM); expect(c.stopM(s.endM + CLOSURE_DRIVING.oncomingWaitM - 20, -1, .5, s.openLaneM)).toBeUndefined();
    // Clear: the racer goes through the open lane, and nothing holds it.
    expect(step([theirs(theirLine), racer(s.taperFromM - 400)])).toEqual({ ours: true, theirs: false }); expect(c.sharedLaneM(s.taperFromM - 60, own, true)).toBe(s.openLaneM); expect(c.stopM(s.taperFromM - 300, 1, 20, own, true)).toBeUndefined();
    // Ordinary traffic takes turns: nobody waits for more than a turn and the time to clear.
    let waited = 0, longest = 0; for (let i = 0; i < 1200; i++) { const go = step([theirs(theirLine), car(s.taperFromM - CLOSURE_DRIVING.ownWaitM - 3)]); expect(go.ours && go.theirs).toBe(false); waited = go.ours ? 0 : waited + .1; longest = Math.max(longest, waited); } expect(longest).toBeGreaterThan(10); expect(longest).toBeLessThan(CLOSURE_DRIVING.turnS + 2);
  });
  it('follows a new plan and forgets the old one', () => {
    const c = closuresFor(1), first = c.scenes; c.follow(newScenePlan(1)); expect(c.scenes).toBe(first); c.follow(newScenePlan(2)); expect(c.scenes).not.toEqual(first); c.follow(undefined); expect(c.scenes).toHaveLength(0); expect(c.obstacles(50_000)).toHaveLength(0);
  });
  it('closes the lane gradually and opens it again', () => { const s = plans[1]!.find(item => item.lanesClosed)!; expect(closureShare(s, s.taperFromM)).toBe(0); expect(closureShare(s, (s.taperFromM + s.closedFromM) / 2)).toBeCloseTo(.5); expect(closureShare(s, s.closedFromM + 1)).toBe(1); expect(closureShare(s, s.endM)).toBe(0); });
});

it('uses a paved shoulder opposite a closure only on an uninterrupted divided stretch',()=>{
  let usable=0;
  for(const plan of plans)for(const scene of plan){
    const m=scene.taperFromM;
    const line=shoulderLine(route,[scene],m,2);
    if(!line)continue;
    usable++;
    for(const blocked of [m-299,line.endM+299]){
      const interrupted=Object.create(route) as typeof route;
      interrupted.undividedAt=at=>Math.abs(at-blocked)<5||route.undividedAt(at);
      expect(shoulderLine(interrupted,[{...scene}],m,2)).toBeUndefined();
    }
    expect(scene.side).toBe('left');expect(scene.shared).toBe(false);
    expect(shoulderWeight(line,m-330)).toBe(0);
    expect(shoulderWeight(line,m-300)).toBe(0);
    expect(shoulderWeight(line,line.endM+300)).toBe(0);
    expect(shoulderWeight(line,m)).toBe(1);
    expect(shoulderWeight(line,line.endM+330)).toBe(0);
    expect(shoulderLine(route,[scene],m,4)).toBeUndefined();
  }
  expect(usable).toBeGreaterThan(0);
});

it('plans past the paved edge only after checking continuous ground through both transitions',()=>{
 const planner=new VergePlanner();
 const scene=plans.flat().find(s=>new VergePlanner().choose(route,[s],s.taperFromM-500,2,()=>true))!;
 expect(scene).toBeDefined();
 const start=scene.taperFromM-500;
 const result=planner.choose(route,[scene],start,2,()=>true)!;
 expect(result.vergeM).toBeGreaterThan(crossSection(route.sample(scene.taperFromM).width).pavedRightM+1);
 for(const at of [scene.taperFromM-100,scene.closedFromM,scene.endM+100]){
  expect(new VergePlanner().choose(route,[scene],start,2,m=>Math.abs(m-at)>3)).toBeUndefined();
 }
 expect(new VergePlanner().choose(route,[{...scene,shared:true}],start,2,()=>true)).toBeUndefined();
 expect(new VergePlanner().choose(route,[scene],scene.taperFromM,2,()=>true)).toBeUndefined();
});

it('retains normal line speed only with open lanes and no queue',()=>{
  for(const plan of plans)for(const scene of plan){
    const m=scene.taperFromM-550;
    expect(openCarriageway([scene],m,[])).toBe(!scene.lanesClosed&&!scene.shared);
    expect(openCarriageway([scene],m,[{progressM:scene.endM+5,speedMps:0}])).toBe(false);
    expect(openCarriageway([scene],scene.endM,[])).toBe(false);
  }
});

it('plans ahead through admitted lanes only, without extending a lane past the works',()=>{
  for(const plan of plans)for(const s of plan){
    const at=s.taperFromM-500;
    expect(clearLane([s],at,()=>true)?.laneTargetM).toBe(s.lanesClosed?s.openLaneM:undefined);
    if(s.shared)expect(clearLane([s],at,()=>false)).toBeUndefined();
    expect(clearLane([s],s.endM,()=>true)).toBeUndefined();
  }
});

it('respects cars signalling into a verified outside path and queues in the running lane',()=>{
 const s=plans[0]![6]!,m=s.taperFromM-450;
 const edge=crossSection(route.sample(s.taperFromM).width).rightEdgeM;
 const car={progressM:s.taperFromM,laneOffsetM:edge-2,widthM:2};
 expect(besideQueue(route,s,m,[car])).toBe(true);
 expect(besideQueue(route,s,m,[{...car,movingToM:edge}])).toBe(false);
 expect(besideQueue(route,{...s,laneTargetM:s.openLaneM},m,[car])).toBe(false);
 expect(besideQueue(route,{...s,shared:true},m,[car])).toBe(false);
});
