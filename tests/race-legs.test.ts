import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { legsAreCurrent, resolveLegs } from '../scripts/race-legs.mjs';
import { stationsAreCurrent } from '../scripts/fuel-stations.mjs';
import { plausibleProgressStep } from '../src/ai/physical-agents';
import { FuelStop } from '../src/app/fuel-stop';
import { HopePreviewFinish } from '../src/app/hope-preview-finish';
import { LEG_CARRY_KEY, RaceLegSession, stageTimes, twoWayLanes } from '../src/app/race-leg';
import { createCampaign, stepCampaign, drainCheckpointEvents, type RouteMetadata } from '../src/race';
import { CHAPTERS } from '../src/race/story';
import {
  FIRST_LEG_ID, RACE_LEGS, cumulativeTimeS, finishChainage, legById, legCheckpoints, legHud, legWorldFetch, nextLeg, overallStandings,
  stageNumber, validateLegCarry, type LegCarry,
} from '../src/race/legs';
import { createVehicleState, getVehicleDefinition, VEHICLES } from '../src/vehicles';
import { twoWayLaneCentres, twoWayLayout, undividedSection } from '../src/world/carriageway';
import { stationAt, stationHint, stationsForRoute, stationSection, stationStopOffsetM } from '../src/world/fuel-stations';
import { WorldRoute, type RoutePackage } from '../src/world/route';

const LEG = 'hope-cache-creek';
const ROUTE_FILE = 'assets/geodata/hwy1-hope-cache-creek/world/route-7a93ebd7e113db98.json';

describe('G08/G14/G19 race stages along Highway 1', () => {
  it('builds the leg list from its data file, chained from Hope to Cache Creek', () => {
    expect(legsAreCurrent()).toEqual({ ok: true, errors: [] });
    expect(FIRST_LEG_ID).toBe('hope');
    const hope = legById('hope')!, canyon = legById(LEG)!;
    expect(nextLeg(hope)).toBe(canyon);
    expect(stageNumber(canyon)).toBe(2);
    expect(hope.servedAt).toBe('/world/');
    expect(canyon).toMatchObject({ routeId: 'hwy1-hope-cache-creek-dev-v1', servedAt: '/world/legs/hope-cache-creek/', from: 'Hope', to: 'Cache Creek', road: 'two-way', heading: 'north' });
    // Each later leg starts where the one before it is scored (the Hope line at Douglas Street).
    expect(canyon.nationalChainageOffsetM).toBeCloseTo(171274.7337128037, 6);
    for (const leg of RACE_LEGS) if (leg.chapter) expect(CHAPTERS.some(c => c.id === leg.chapter)).toBe(true);
  });

  it('places the canyon checkpoints at real places in road order, before a Cache Creek line with run-out', () => {
    const leg = legById(LEG)!, finish = finishChainage(leg)!;
    expect(leg.places.map(p => p.name)).toEqual(['Yale', 'Boston Bar', 'Lytton', 'Spences Bridge']);
    const km = leg.places.map(p => p.chainageM / 1000);
    // Road distances from Hope (Douglas Street), within a kilometre of the corridor survey.
    expect(km[0]).toBeCloseTo(23.4, 0); expect(km[1]).toBeCloseTo(64.1, 0); expect(km[2]).toBeCloseTo(107.4, 0); expect(km[3]).toBeCloseTo(143.1, 0);
    for (let i = 1; i < km.length; i++) expect(km[i]!).toBeGreaterThan(km[i - 1]!);
    expect(finish / 1000).toBeCloseTo(192.3, 0);
    expect(leg.lengthM - finish).toBeGreaterThan(150);
    expect(leg.finish).toMatchObject({ kind: 'line', name: 'Cache Creek', status: 'checked' });
    for (const place of leg.places) { expect(place.offsetM).toBeLessThan(1500); expect(place.evidence).toBeTruthy(); }
  });

  it('continues to Kamloops: Walhachin and Savona checkpoints, a line at Columbia Street, no fuel stops', () => {
    const canyon = legById(LEG)!, thompson = legById('cache-creek-kamloops')!;
    expect(nextLeg(canyon)).toBe(thompson);
    expect(nextLeg(thompson)).toBeUndefined();
    expect(stageNumber(thompson)).toBe(3);
    expect(thompson).toMatchObject({ routeId: 'hwy1-cache-creek-kamloops-dev-v1', servedAt: '/world/legs/cache-creek-kamloops/', from: 'Cache Creek', to: 'Kamloops', road: 'two-way' });
    // It starts where the Hope to Cache Creek leg's package ends (the knot past the Highway 97 junction).
    expect(thompson.nationalChainageOffsetM).toBeCloseTo(canyon.nationalChainageOffsetM + canyon.lengthM, 0);
    expect(thompson.places.map(p => p.name)).toEqual(['Walhachin', 'Savona']);
    const [walhachin, savona] = thompson.places;
    // Walhachin's centre lies across the Thompson, about a kilometre from the highway; Savona is beside it.
    expect(walhachin!.chainageM / 1000).toBeCloseTo(25.2, 0); expect(walhachin!.offsetM).toBeGreaterThan(800); expect(walhachin!.offsetM).toBeLessThan(1500);
    expect(savona!.chainageM / 1000).toBeCloseTo(37.9, 0); expect(savona!.offsetM).toBeLessThan(200);
    const finish = finishChainage(thompson)!;
    expect(thompson.finish).toMatchObject({ kind: 'line', name: 'Kamloops', status: 'checked' });
    expect(finish / 1000).toBeCloseTo(79.3, 0);
    expect(thompson.lengthM - finish).toBeGreaterThan(150);
    expect(stationsForRoute(thompson.routeId)).toEqual([]);
    const stage = RaceLegSession.fromLocation('?leg=cache-creek-kamloops', null);
    expect(stage.storeName()).toBe('transcanada-race-leg-cache-creek-kamloops-saves');
    expect(stage.routeMetadata({ id: thompson.routeId, hash: 'h', lengthM: thompson.lengthM, availableLengthM: thompson.lengthM, complete: false }).placeCheckpoints).toHaveLength(2);
    const world = 'assets/geodata/hwy1-cache-creek-kamloops/world', manifest = JSON.parse(readFileSync(`${world}/route-manifest.json`, 'utf8')) as { route: { url: string } };
    const route = new WorldRoute(JSON.parse(readFileSync(`${world}/${manifest.route.url.replace(/^\/world\//, '')}`, 'utf8')) as RoutePackage);
    // The line is on the divided Kamloops freeway, with room to stop before the package ends.
    expect(route.undividedAt(finish)).toBe(false);
    expect(HopePreviewFinish.forLeg(route, thompson)!.line).toBe(finish);
  });

  it('refuses a leg list with a broken chain, an unknown survey item or a finish without run-out', () => {
    const spec = JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8'));
    const broken = structuredClone(spec); broken.legs[0].next = 'kamloops';
    expect(resolveLegs(broken).errors.join('\n')).toMatch(/next must name another leg/);
    const unknown = structuredClone(spec); unknown.legs[1].places[2].survey.name = 'Nowhere junction';
    expect(resolveLegs(unknown).errors.join('\n')).toMatch(/does not name a junctions entry/);
    const tight = structuredClone(spec); tight.legs[1].finish = { ...tight.legs[1].finish, survey: undefined, geo: { lat: 50.8164, lon: -121.3234 } };
    const errors = resolveLegs(tight).errors.join('\n');
    expect(errors).toMatch(/run-out|from the leg/);
  });

  it('serves a later leg from its own folder without touching other requests', async () => {
    const seen: string[] = [];
    const inner = (async (input: RequestInfo | URL) => { seen.push(String(input)); return new Response('{}'); }) as typeof fetch;
    const leg = legWorldFetch(legById(LEG)!, inner);
    await leg('/world/route-manifest.json'); await leg('/world/stream-pilot/tile-ab.bin'); await leg('/assets/x.js');
    expect(seen).toEqual(['/world/legs/hope-cache-creek/route-manifest.json', '/world/legs/hope-cache-creek/stream-pilot/tile-ab.bin', '/assets/x.js']);
    expect(legWorldFetch(legById('hope')!, inner)).toBe(inner);
  });

  it('shows the place passed, the next checkpoint and the finish on the HUD', () => {
    const leg = legById(LEG)!;
    expect(legHud(leg, 200)).toMatchObject({ place: 'Hope', checkpoint: 'NEXT · YALE 23.2 KM' });
    expect(legHud(leg, 70_000)).toMatchObject({ eyebrow: 'FRASER CANYON', place: 'Boston Bar', objective: expect.stringContaining('to Lytton') });
    expect(legHud(leg, 150_000).checkpoint).toMatch(/^FINISH · CACHE CREEK 42\.3 KM$/);
    expect(legHud(leg, finishChainage(leg)! + 10).checkpoint).toBe('FINISH · CACHE CREEK');
  });

  it('records each place once as a checkpoint as validated progress passes it', () => {
    const leg = legById(LEG)!, places = legCheckpoints(leg);
    const state = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', canonicalChainageOffsetM: leg.nationalChainageOffsetM });
    const route: RouteMetadata = { id: leg.routeId, hash: 'h', lengthM: leg.lengthM, availableLengthM: leg.lengthM, complete: false, canonicalChainageOffsetM: leg.nationalChainageOffsetM, placeCheckpoints: places };
    const yale = places[0]!.startM;
    state.progressM = state.validatedProgressM = yale - 30;
    const ids: string[] = [];
    for (let i = 0; i < 120 * 4; i++) {
      stepCampaign(state, 1 / 120, { progressM: state.progressM + 30 / 120, speedMps: 30, onRoad: true }, route);
      ids.push(...drainCheckpointEvents(state).map(e => `${e.kind}:${e.id}`));
    }
    // The overdue 175 km interval (3.7 km into the stage) is caught up first, then Yale, once.
    expect(ids).toEqual(['interval:km-175', 'place:place-yale']);
    expect(state.checkpointM).toBe(yale);
    expect(() => stepCampaign(state, 1 / 120, { progressM: state.progressM, speedMps: 0 }, { ...route, placeCheckpoints: [places[1]!, places[0]!] })).toThrow(/ordered/);
  });

  it('scores the Cache Creek line with the same rules as Hope, requiring every checkpoint before it', () => {
    const leg = legById(LEG)!, route = new WorldRoute(JSON.parse(readFileSync(ROUTE_FILE, 'utf8')) as RoutePackage);
    const finish = HopePreviewFinish.forLeg(route, leg)!;
    expect(finish.line).toBe(finishChainage(leg));
    expect(HopePreviewFinish.forLeg(route, legById('hope')!)).toBeNull();
    const state = createCampaign({ carId: 'atlas-v16', mode: 'campaign', vehicleIds: VEHICLES.map(v => v.id), canonicalChainageOffsetM: leg.nationalChainageOffsetM });
    const vehicle = createVehicleState(getVehicleDefinition('atlas-v16'), { x: 0, y: 0, z: 0 });
    const at = (m: number) => route.project(route.sample(m).x, route.sample(m).z, m, 10);
    // Reaching the line without the interval checkpoints is an interruption, not a finish.
    state.progressM = state.validatedProgressM = finish.line + .5; vehicle.speedMps = 10;
    finish.afterStep(state, vehicle, at(finish.line - .5), at(finish.line + .5), new Set());
    expect(state.status).toBe('restart-required');
    expect(state.story.objective).toMatch(/Cache Creek finish/);
  });

  it('carries the car, the clock and stage times on to the next leg, and sums the race time', () => {
    const hope = RaceLegSession.fromLocation('', null);
    expect(hope.isFirst).toBe(true); expect(hope.next?.id).toBe(LEG); expect(hope.storeName()).toBeNull();
    const state = createCampaign({ carId: 'atlas-v16', mode: 'campaign', vehicleIds: VEHICLES.map(v => v.id), seed: 7, startUtcMs: Date.UTC(2026, 6, 15, 18) });
    state.elapsedS = 6000; state.worldUtcMs = state.startUtcMs + 6000e3; state.status = 'finished'; state.finishTimeS = 5990; state.finishRank = 3;
    state.rivals[0]!.finishTimeS = 5800; state.rivals[0]!.status = 'finished';
    state.rivals[1]!.status = 'racing'; state.rivals[1]!.progressM = 160_000; state.rivals[1]!.releaseS = 4;
    state.rivals[2]!.status = 'failed';
    const { times, estimated } = stageTimes(state, 171_274.7);
    expect(times.player).toBe(5990); expect(times[state.rivals[0]!.id]).toBe(5800); expect(times[state.rivals[2]!.id]).toBeNull();
    expect(estimated).toContain(state.rivals[1]!.id); expect(times[state.rivals[1]!.id]!).toBeGreaterThan(6000);
    const carry = hope.carryToNext(state, 171_274.7, 'balanced', 'clear')!;
    expect(carry).toMatchObject({ toLegId: LEG, carId: 'atlas-v16', seed: 7, startUtcMs: state.worldUtcMs });
    expect(carry.results).toHaveLength(1);
    const storage = { getItem: (key: string) => key === LEG_CARRY_KEY ? JSON.stringify(carry) : null };
    const canyon = RaceLegSession.fromLocation('?leg=hope-cache-creek', storage);
    expect(canyon.leg.id).toBe(LEG); expect(canyon.carry?.startUtcMs).toBe(state.worldUtcMs);
    expect(canyon.storeName()).toBe('transcanada-race-leg-hope-cache-creek-saves');
    expect(canyon.carriedOptions({ carId: 'other', season: 'winter' })).toMatchObject({ carId: 'atlas-v16', seed: 7, season: 'summer', startUtcMs: state.worldUtcMs });
    const meta = canyon.routeMetadata({ id: 'x', hash: 'h', lengthM: 1, availableLengthM: 1, complete: false });
    expect(meta).toMatchObject({ region: 'Interior British Columbia', chapters: [{ id: 'canyon-run', startM: 1 }], trafficLanes: twoWayLanes(canyon.leg) });
    expect(meta.placeCheckpoints).toHaveLength(4);
    // A stage opened on its own, or an unknown stage, carries nothing.
    expect(RaceLegSession.fromLocation('?leg=hope', storage).carry).toBeNull();
    const unknown = RaceLegSession.fromLocation('?leg=nowhere', storage);
    expect(unknown.isFirst).toBe(true); expect(unknown.unknownLeg).toBe(true);
    expect(RaceLegSession.urlFor(canyon.leg, 'https://example.test/?diagnostics#x')).toBe('/?diagnostics=&leg=hope-cache-creek');
    expect(RaceLegSession.urlFor(hope.leg, 'https://example.test/?leg=hope-cache-creek')).toBe('/');
    // Race time and overall place across the stages.
    state.finishTimeS = 7000;
    const second = canyon.result(state, 192_000)!;
    expect(cumulativeTimeS(canyon.results, second.timeS)).toBe(12990);
    expect(canyon.overallText(state, 192_000)).toMatch(/^Race time over 2 stages 3:36:30\.00 • Overall \d+\/16 \(stage 1 3\/16, stage 2 3\/16\)/);
  });

  it('refuses a malformed carry-over and ranks racers who missed a stage last', () => {
    const good: LegCarry = { schemaVersion: 1, toLegId: LEG, carId: 'atlas-v16', mode: 'campaign', seed: 1, season: 'summer', difficulty: 'balanced', weather: 'clear', startUtcMs: 0,
      results: [{ legId: 'hope', timeS: 10, rank: 1, field: 2, times: { player: 10, a: 12 } }] };
    expect(validateLegCarry(good)).toEqual(good);
    expect(() => validateLegCarry({ ...good, toLegId: 'calgary' })).toThrow();
    expect(() => validateLegCarry({ ...good, results: [{ ...good.results[0]!, times: { player: 9 } }] })).toThrow();
    expect(overallStandings(good.results, { player: 20, a: 17, b: 1 })).toEqual([{ id: 'a', timeS: 29 }, { id: 'player', timeS: 30 }, { id: 'b', timeS: null }]);
  });

  it('stops at the canyon fuel communities on the shoulder of the two-way road', () => {
    expect(stationsAreCurrent('tools/fuel/hwy1-hope-cache-creek-stations.json')).toEqual({ ok: true, errors: [] });
    const stations = stationsForRoute('hwy1-hope-cache-creek-dev-v1');
    expect(stations.map(s => s.place)).toEqual(['Boston Bar', 'Lytton', 'Spences Bridge']);
    const sample = { width: 9 }, section = stationSection(true), stop = stationStopOffsetM(sample, 1.95, section), c = undividedSection(9);
    // On the paved shoulder, right of the travel lane, inside the paved edge.
    expect(stop - 1.95 / 2).toBeGreaterThan(twoWayLayout(9).rightEdgeM - .6);
    expect(stop + 1.95 / 2).toBeLessThanOrEqual(c.pavedRightM);
    expect(stationAt(stations, stations[0]!.chainageM, sample, stop, 'fuel', section)).toBe(stations[0]);
    expect(stationAt(stations, stations[0]!.chainageM, sample, -1.85, 'fuel', section)).toBeNull();
    expect(stationHint(stations, stations[0]!.chainageM - 5000, 'fuel')).toBe('FUEL 5.0 KM · BOSTON BAR');
    const car = createVehicleState('atlas-v16', { x: 0, y: 0, z: 0 }); car.fuelL = 5;
    const fuel = new FuelStop(stations, true), position = { chainage: stations[0]!.chainageM, lateral: stop, sample };
    let message: string | null = null;
    for (let i = 0; i < 240 && !message; i++) message = fuel.update(car, position, 1 / 120);
    expect(message).toBe('Filling up at Boston Bar. Stay stopped until it is full.');
  });

  it('keeps each direction on its own side of the centre line, passing lanes included', () => {
    for (const width of [9, 12.6, 16.2]) {
      const t = twoWayLaneCentres(width);
      for (const c of t.ours) expect(c - t.laneWidthM / 2).toBeGreaterThanOrEqual(t.centreLineM - 1e-9);
      for (const c of t.theirs) expect(c + t.laneWidthM / 2).toBeLessThanOrEqual(t.centreLineM + 1e-9);
      expect(t.ours.length + t.theirs.length).toBe(twoWayLayout(width).lanes);
    }
    expect(twoWayLaneCentres(12.6).ours).toHaveLength(2);
  });
  it('lines a later stage up in from the start of its road, and keeps actors\' progress through sharp vertices', () => {
    const leg = legById(LEG)!, stage = RaceLegSession.fromLocation('?leg=hope-cache-creek', null);
    expect(legById('hope')!.gridM).toBe(0);
    expect(leg.gridM).toBeGreaterThanOrEqual(8);
    const state = createCampaign({ carId: 'atlas-v16', mode: 'campaign', vehicleIds: VEHICLES.map(v => v.id), canonicalChainageOffsetM: leg.nationalChainageOffsetM });
    stage.placeOnGrid(state);
    expect(state.progressM).toBe(leg.gridM); expect(state.validatedProgressM).toBe(leg.gridM);
    expect(state.rivals.every(r => r.progressM === leg.gridM)).toBe(true);
    const route = new WorldRoute(JSON.parse(readFileSync(ROUTE_FILE, 'utf8')) as RoutePackage);
    // A straight stretch keeps the strict step; the 45 degree vertex past the Cache Creek line allows the projection's jump.
    expect(plausibleProgressStep(route, 300, 5.5, 20)).toBeCloseTo(Math.max(.5, 20 / 120 * 1.75 + .25), 1);
    expect(plausibleProgressStep(route, 192_318, 3.7, 10)).toBeGreaterThan(3);
  });
});
