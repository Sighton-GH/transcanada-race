/** Traffic lanes of the sections beyond Banff (src/ai/section-lanes.ts) and the vehicles that keep to them. */
import { afterEach, describe, expect, it } from 'vitest';
import { PhysicalAgentCoordinator, type PhysicalAgentContext } from '../src/ai/physical-agents';
import { beyondBanff, borderLane, fastestTrafficMps, passingLaneOpen, PASSING_ENDS_M, sectionLaneCentres, sectionLaneOffset, sectionLanes, sectionOtherLimits, sectionOwnSide, trafficLaneAt } from '../src/ai/section-lanes';
import { desiredTrafficSpeedMps, isDividedLaneGraph, stepTraffic, createTraffic, trySpawnTraffic } from '../src/ai/traffic';
import { WorldActorManager } from '../src/ai/world-actors';
import { autopilotLanes } from '../src/ai/autopilot';
import { PhysicsWorld } from '../src/app/physics-world';
import { raceMetadata, withTrafficLanes } from '../src/app/race-route';
import { RACE_SECTIONS } from '../src/race/legs';
import { createCampaign, stepCampaign } from '../src/race/campaign';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT, VEHICLES } from '../src/vehicles';
import { carriagewayLayout, openingSection, twoWayLaneCentres, undividedSection } from '../src/world/carriageway';
import { oppositeAt } from '../src/world/medians';
import { sectionRoute } from './support/section-route';

const lanes = sectionLanes(100), [slow, passing, theirSlow, theirPassing] = lanes as [typeof lanes[0], typeof lanes[0], typeof lanes[0], typeof lanes[0]];

describe('the lane graph beyond Banff', () => {
  it('numbers the same lane the same on every section and takes its speeds from the section', () => {
    expect(lanes.map(l => [l.id, l.direction, l.carriageway])).toEqual([[0, 1, undefined], [1, 1, undefined], [2, -1, 'opposite'], [3, -1, 'opposite']]);
    expect(isDividedLaneGraph(lanes)).toBe(true);
    expect(slow.speedLimitMps * 3.6).toBeCloseTo(90); expect(passing.speedLimitMps * 3.6).toBeCloseTo(110);
    expect(fastestTrafficMps(100 / 3.6)).toBeCloseTo(desiredTrafficSpeedMps('sedan', passing.speedLimitMps, 1));
  });
  it('is used by every section past Banff and by none before it', () => {
    for (const section of RACE_SECTIONS) {
      const metadata = raceMetadata({ id: 'x', hash: 'x', lengthM: 1, availableLengthM: 1, complete: false }, section.startM + 10), graph = metadata.trafficLanes!;
      if (beyondBanff(section.leg.id)) { expect(graph, section.leg.id).toEqual(sectionLanes(section.leg.roadSpeedKmh)); expect(metadata.roadSpeedAt!(section.startM + 10)! * 3.6).toBeCloseTo(section.leg.roadSpeedKmh); }
      else { expect(graph.some(l => l.id === 3 && l.direction === -1 && section.leg.road === 'two-way'), section.leg.id).toBe(false); expect(metadata.roadSpeedAt!(section.startM + 10)).toBeUndefined(); }
    }
    expect(RACE_SECTIONS.filter(s => beyondBanff(s.leg.id)).length).toBe(RACE_SECTIONS.length - 7);
  });
});

describe('lanes on the road', () => {
  for (const [widthM, gapM] of [[9, 1.1], [9, 12], [9, 70], [12.6, 4], [16.2, 30]] as const) it(`keeps every lane on pavement and apart from the other direction all along a road ${widthM} m wide with a ${gapM} m median`, () => {
    const route = sectionRoute({ id: `test-lanes-${widthM}-${gapM}`, widthM, gaps: [[2200, gapM], [4400, gapM]] });
    let before: number[] | null = null;
    for (let s = 0; s <= route.length; s += 5) {
      const { ours, theirs } = sectionLaneCentres(route, s), share = route.dividedShare(s), two = route.undividedAt(s);
      const own = two ? undividedSection(widthM) : openingSection(widthM, share), other = two ? null : oppositeAt(route, s, widthM), line = sectionOwnSide(route, s).leftM;
      for (const centre of ours) { expect(centre - 1.3, `ours at ${s}`).toBeGreaterThan(Math.max(own.pavedLeftM, line - .05)); expect(centre + 1.3, `ours at ${s}`).toBeLessThan(own.pavedRightM); }
      for (const centre of theirs) {
        expect(centre + 1.3, `theirs at ${s}`).toBeLessThan(other && !other.joined ? other.pavedInnerM : line + .05);
        expect(centre - 1.3, `theirs at ${s}`).toBeGreaterThan(other ? other.pavedOuterM : own.pavedLeftM);
        const [low, high] = sectionOtherLimits(route, s, 1.9); expect(centre, `limits at ${s}`).toBeGreaterThanOrEqual(low - 1e-6); expect(centre).toBeLessThanOrEqual(high + 1e-6);
      }
      // No lane jumps sideways: at most a metre in ten.
      const all = [ours[0]!, ours.at(-1)!, theirs[0]!, theirs.at(-1)!];
      if (before) all.forEach((v, n) => expect(Math.abs(v - before![n]!), `lane ${n} at ${s}`).toBeLessThan(gapM > 40 ? 1.3 : .75));
      before = all;
    }
    expect(sectionLaneCentres(route, 100)).toEqual({ ours: twoWayLaneCentres(widthM).ours, theirs: twoWayLaneCentres(widthM).theirs });
    const middle = sectionLaneCentres(route, 3300), full = carriagewayLayout(widthM).laneCentresM, mirror = oppositeAt(route, 3300, widthM).centreM;
    expect(middle.ours).toEqual(full); middle.theirs.forEach((c, n) => expect(c).toBeCloseTo(mirror - full[n]!, 9));
  });
  it('opens a passing lane only where there is room for it, and closes it in good time', () => {
    const route = sectionRoute({ id: 'test-passing' });
    expect(passingLaneOpen(route, 1000, 1)).toBe(false); expect(passingLaneOpen(route, 1000, -1)).toBe(false);
    expect(passingLaneOpen(route, 3000, 1)).toBe(true); expect(passingLaneOpen(route, 3500, -1)).toBe(true);
    // Eastbound it ends at 4400 m, westbound at 2200 m.
    expect(passingLaneOpen(route, 4400 - PASSING_ENDS_M + 60, 1)).toBe(false); expect(passingLaneOpen(route, 4400 - PASSING_ENDS_M + 60, -1)).toBe(true);
    expect(passingLaneOpen(route, 2200 + PASSING_ENDS_M - 60, -1)).toBe(false); expect(passingLaneOpen(route, 2200 + PASSING_ENDS_M - 60, 1)).toBe(true);
  });
  it('gives new traffic the lane the road has there', () => {
    const route = sectionRoute({ id: 'test-spawns' }), at = (lane: typeof slow, s: number) => trafficLaneAt(route, lanes, lane, s, 100 / 3.6);
    expect(at(passing, 3000)).toBe(passing); expect(at(theirPassing, 3500)).toBe(theirPassing);
    expect(at(passing, 1000)).toMatchObject({ id: 0, speedLimitMps: 100 / 3.6 }); expect(at(theirPassing, 1000)).toMatchObject({ id: 2, direction: -1, speedLimitMps: 100 / 3.6 });
    expect(at(slow, 3000)).toBe(slow); expect(at(theirSlow, 3000)).toBe(theirSlow);
    // The oncoming lane of the old two-way sections does not go on past Banff.
    expect(trafficLaneAt(route, lanes, { id: 1, direction: -1, speedLimitMps: 25, widthM: 3.6 }, 1000)).toBeNull();
    expect(borderLane(route, 1000, 3, -1, 25)).toMatchObject({ id: 3, direction: -1 }); expect(borderLane(route, 1000, 1, -1, 25)).toBeUndefined();
  });
  it('leads the autopilot along the same lanes', () => {
    const route = sectionRoute({ id: 'test-autopilot' });
    for (const s of [2300, 2360, 3000, 4350]) expect(autopilotLanes(route, s, true)).toEqual(sectionLaneCentres(route, s).ours.map(offsetM => ({ offsetM, oncoming: false })));
    // On a two-way stretch it may also overtake in the oncoming lane, as on the older two-way sections.
    const two = sectionLaneCentres(route, 500); expect(autopilotLanes(route, 500, true)).toEqual([{ offsetM: two.ours[0], oncoming: false }, { offsetM: two.theirs.at(-1), oncoming: true }]);
    expect(sectionLaneOffset(route, theirPassing, 500)).toBe(sectionLaneOffset(route, theirSlow, 500));
  });
  it('keeps the traffic model spawning on roads of both kinds', () => {
    const route = sectionRoute({ id: 'test-traffic' }), traffic = createTraffic(3, { density: 1 });
    for (let n = 0; n < 120 * 60; n++) stepTraffic(traffic, VEHICLE_FIXED_DT, { playerProgressM: 2000, routeLengthM: route.length, availableLengthM: route.length, lanes, laneAt: (lane, s) => trafficLaneAt(route, lanes, lane, s, 100 / 3.6) });
    expect(traffic.serial).toBeGreaterThan(4);
    for (const agent of traffic.agents) expect(lanes.some(l => l.id === agent.lane && l.direction === agent.direction)).toBe(true);
  });
});

const owned: PhysicsWorld[] = [];
afterEach(() => { owned.splice(0).forEach(world => world.dispose()); });
const flat = { positions: new Float32Array([-1000, 0, -1000, 1000, 0, -1000, -1000, 0, 7000, 1000, 0, 7000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };

describe('real vehicles where the road opens and closes', () => {
  for (const [name, player] of [['two-way to divided', 2000], ['divided to two-way', 4600]] as const) it(`${name}: stay in their lanes, without jumps, collisions or stops`, { timeout: 60_000 }, async () => {
    const route = sectionRoute({ id: `test-drive-${player}` }), sample = route.sample(player), vehicle = createVehicleState('atlas-v16', { x: sample.x + 25, y: sample.y + .51, z: sample.z });
    const campaign = createCampaign({ carId: vehicle.definitionId, vehicleIds: VEHICLES.map(car => car.id), seed: 5, mode: 'free-drive' }); campaign.progressM = campaign.validatedProgressM = player; campaign.traffic.density = 0;
    for (const rival of campaign.rivals) rival.releaseS = 1e6;
    const physics = await PhysicsWorld.create(flat, null, vehicle); owned.push(physics);
    const coordinator = new PhysicalAgentCoordinator(physics, route), manager = new WorldActorManager(coordinator, route, { terrainHeightAt: () => 0 });
    const metadata = withTrafficLanes({ id: route.id, hash: 'x', lengthM: route.length, availableLengthM: route.length, complete: false, progressIsContinuous: true, roadSpeedMps: 100 / 3.6, trafficLanes: lanes }, route);
    const context: PhysicalAgentContext = { playerProgressM: player, elapsedS: 0, routeMetadata: metadata, environment: { grip: 1 } };
    const environment = { playerProgressM: player, routeLengthM: route.length, availableLengthM: route.length, lanes };
    for (const [lane, offsets] of [[0, [-900, -1010, -1130]], [1, [-960]], [2, [900, 1010, 1130]], [3, [960]]] as const) for (const offset of offsets) { const at = trafficLaneAt(route, lanes, lanes[lane]!, player + offset, 100 / 3.6); if (at) trySpawnTraffic(campaign.traffic, at, player + offset, environment); }
    expect(campaign.traffic.agents.length).toBeGreaterThanOrEqual(6);
    const last = new Map<string, { lateral: number; z: number }>(), crossed = new Set<number>(); let checked = 0, opening = 0;
    for (let tick = 0; tick < 120 * 60; tick++) {
      context.playerProgressM = campaign.progressM; context.elapsedS = campaign.elapsedS;
      manager.beforePhysics(campaign, context); coordinator.prepare(campaign.rivals, context); physics.step({ throttle: 0, brake: 1, steer: 0 }); coordinator.finish(campaign.rivals, context); manager.afterPhysics(campaign, context, VEHICLE_FIXED_DT);
      stepCampaign(campaign, VEHICLE_FIXED_DT, { progressM: player, speedMps: 0, distanceDeltaM: 0, onRoad: false, nearbyPursuers: 0, raceIncident: false }, { ...metadata, physicalRivalIds: coordinator.physicalRivalIds, managedTrafficIds: manager.managedTrafficIds });
      if (tick % 6) continue;
      for (const actor of campaign.worldActors!.ground) {
        const state = coordinator.states.get(actor.id) ?? actor.vehicle, p = route.project(state.position.x, state.position.z, actor.progressM, 200), s = p.chainage, half = getVehicleDefinition(state.definitionId).widthM / 2, where = `${actor.id} lane ${actor.lane} at ${s.toFixed(0)}`;
        if (s < 40 || s > route.length - 40) continue;
        if (actor.direction > 0) { const own = sectionOwnSide(route, s); expect(p.lateral - half, where).toBeGreaterThan(own.leftM - .1); expect(p.lateral + half, where).toBeLessThan(own.pavedRightM + .1); }
        else { const [low, high] = sectionOtherLimits(route, s, 2 * half); expect(p.lateral, where).toBeGreaterThan(low - .4); expect(p.lateral, where).toBeLessThan(high + .2); }
        expect(actor.status, where).not.toBe('disabled'); expect(state.damage.structure, where).toBe(0); expect(state.speedMps, where).toBeGreaterThan(8);
        const before = last.get(actor.id);
        if (before) { expect(Math.abs(p.lateral - before.lateral), where).toBeLessThan(.16); expect(Math.abs(state.position.z - before.z), where).toBeLessThan(state.speedMps * .05 * 1.3 + .5); }
        last.set(actor.id, { lateral: p.lateral, z: state.position.z }); checked++;
        const share = route.undividedAt(s) ? 0 : route.dividedShare(s); if (share > 0 && share < 1) { opening++; crossed.add(actor.direction); }
        // Nobody is left in a passing lane where the road has one lane each way.
        if (route.undividedAt(s)) expect(Math.abs(p.lateral), where).toBeLessThan(2.6);
      }
    }
    expect(checked).toBeGreaterThan(2000); expect(opening).toBeGreaterThan(100); expect(crossed).toEqual(new Set([1, -1]));
  });
});
