import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAX_JOIN_ASIDE_M, MAX_JOIN_GAP_M, MAX_JOIN_STEP_M, joinChainage, legsAreCurrent, resolveLegs, worldRoute } from '../scripts/race-legs.mjs';
import { stationsAreCurrent } from '../scripts/fuel-stations.mjs';
import { plausibleProgressStep } from '../src/ai/physical-agents';
import { FuelStop } from '../src/app/fuel-stop';
import { raceMetadata, twoWayLanes } from '../src/app/race-route';
import { createCampaign, stepCampaign, drainCheckpointEvents, type RouteMetadata } from '../src/race';
import { CHAPTERS } from '../src/race/story';
import { FIRST_LEG_ID, RACE_FRAME_ORIGIN, RACE_LEGS, RACE_SECTIONS, legById, legWorldFetch, nextLeg, raceFinish, raceHud, racePlaces, raceSectionAt, raceSections } from '../src/race/legs';
import { DIVIDED_FREEWAY_LANES } from '../src/ai/traffic';
import { createVehicleState } from '../src/vehicles';
import { twoWayLaneCentres, twoWayLayout, undividedSection } from '../src/world/carriageway';
import { stationAt, stationHint, stationsForRoute, stationSection, stationStopOffsetM } from '../src/world/fuel-stations';
import { MAX_SECTION_JOIN_STEP_M, WorldRoute, type RoutePackage } from '../src/world/route';

const LEG = 'hope-cache-creek';
/** The first seven sections, Horseshoe Bay to Banff; the rest of the country follows. */
const TO_BANFF = ['hope', LEG, 'cache-creek-kamloops', 'kamloops-salmon-arm', 'salmon-arm-revelstoke', 'revelstoke-golden', 'golden-banff'];
/** The leg list with only its first sections (resolving all of them reads every package). */
function firstLegs(count: number) {
  const spec = JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8')); spec.legs = spec.legs.slice(0, count); spec.legs.at(-1).next = undefined;
  return spec;
}
const ROUTE_FILE = 'assets/geodata/hwy1-hope-cache-creek/world/route-7a93ebd7e113db98.json';

describe('G08/G14/G19 the race as one stage along Highway 1', () => {
  it('builds the leg list from its data file, chained from Horseshoe Bay to Borden-Carleton', { timeout: 60_000 }, () => {
    expect(legsAreCurrent()).toEqual({ ok: true, errors: [] });
    expect(FIRST_LEG_ID).toBe('hope');
    const hope = legById('hope')!, canyon = legById(LEG)!;
    expect(nextLeg(hope)).toBe(canyon);
    expect(RACE_SECTIONS.map(s => s.leg.id).slice(0, 7)).toEqual(TO_BANFF);
    // Every leg is on the race, in the order each names the next, each starting in the place the one before it ends.
    expect(RACE_SECTIONS.map(s => s.leg)).toEqual(RACE_LEGS);
    for (let i = 1; i < RACE_LEGS.length; i++) { expect(nextLeg(RACE_LEGS[i - 1]!)).toBe(RACE_LEGS[i]); expect(RACE_LEGS[i]!.from).toBe(RACE_LEGS[i - 1]!.to); }
    expect(RACE_LEGS.at(-1)).toMatchObject({ id: 'aulac-borden-carleton', to: 'Borden-Carleton' });
    expect(hope.servedAt).toBe('/world/');
    expect(canyon).toMatchObject({ routeId: 'hwy1-hope-cache-creek-dev-v1', servedAt: '/world/legs/hope-cache-creek/', from: 'Hope', to: 'Cache Creek', road: 'two-way', heading: 'north' });
    // Each later leg starts where the one before it is scored (the Hope line at Douglas Street).
    expect(canyon.nationalChainageOffsetM).toBeCloseTo(171274.7337128037, 6);
    for (const leg of RACE_LEGS) if (leg.chapter) expect(CHAPTERS.some(c => c.id === leg.chapter)).toBe(true);
    expect(RACE_FRAME_ORIGIN).toMatchObject({ lat: 50.3, lon: -119.45 });
  });

  it('joins the sections end to end, each ending where the next one starts on its road', () => {
    const [hope, canyon, thompson] = RACE_SECTIONS, last = RACE_SECTIONS.at(-1)!;
    expect(hope).toMatchObject({ startM: 0, offsetM: 0 });
    expect(hope!.endM).toBe(canyon!.startM); expect(canyon!.endM).toBe(thompson!.startM);
    // Hope's package runs 90 m on past the Douglas Street line onto Water Avenue; the race takes the canyon road there.
    expect(hope!.leg.lengthM - hope!.endM).toBeCloseTo(90, 0);
    for (let i = 1; i < RACE_SECTIONS.length; i++) expect(RACE_SECTIONS[i - 1]!.endM).toBe(RACE_SECTIONS[i]!.startM);
    // National chainage to Kamloops; beyond, each section starts on the last point of the one
    // before it, and the packages' own lengths drift from national chainage by up to about 20 m.
    expect(canyon!.offsetM).toBe(canyon!.leg.nationalChainageOffsetM); expect(thompson!.offsetM).toBe(thompson!.leg.nationalChainageOffsetM);
    for (const section of RACE_SECTIONS.slice(4)) {
      const at = RACE_SECTIONS.indexOf(section), before = RACE_SECTIONS[at - 1]!;
      expect(Math.abs(section.startM - (before.offsetM + before.leg.lengthM))).toBeLessThan(1.5);
      // Beyond Banff the national figures have gaps and overlaps of their own (up to 1.2 km); the race adds up its sections.
      if (at < 7) expect(Math.abs(section.offsetM - section.leg.nationalChainageOffsetM)).toBeLessThan(25);
    }
    expect(last.endM).toBeCloseTo(last.offsetM + last.leg.lengthM, 3);
    expect(RACE_SECTIONS[6]!.endM / 1000).toBeCloseTo(943.9, 0); expect(last.endM / 1000).toBeCloseTo(5845, 0);
    expect(raceSectionAt(171_274).leg.id).toBe('hope'); expect(raceSectionAt(171_275).leg.id).toBe(LEG); expect(raceSectionAt(440_000).leg.id).toBe('cache-creek-kamloops'); expect(raceSectionAt(900_000).leg.id).toBe('golden-banff');
    expect(() => raceSections([{ ...hope!.leg, next: 'hope' }])).toThrow(/loop/);
  });

  it('runs the race to Borden-Carleton with every place on the way, the old stage ends included, as checkpoints', () => {
    const places = racePlaces(), finish = raceFinish();
    expect(places.map(p => p.name).slice(0, 27)).toEqual(['Hope', 'Yale', 'Boston Bar', 'Lytton', 'Spences Bridge', 'Cache Creek', 'Walhachin', 'Savona', 'Kamloops',
      'Monte Creek', 'Pritchard', 'Chase', 'Sorrento', 'Salmon Arm', 'Salmon Arm east', 'Sicamous', 'Eagle Pass', 'Revelstoke', 'Revelstoke east',
      'Rogers Pass', 'Golden', 'Golden east', 'Field', 'Kicking Horse Pass', 'Lake Louise', 'Castle Junction', 'Banff']);
    // Each section's end is a checkpoint on the way to the next one.
    for (const { leg } of RACE_SECTIONS.slice(0, -1)) expect(places.some(p => p.name === (leg.finish.kind === 'line' ? leg.finish.name : leg.to)), leg.id).toBe(true);
    for (let i = 1; i < places.length; i++) expect(places[i]!.startM).toBeGreaterThan(places[i - 1]!.startM + 1000);
    expect(places[0]!.startM).toBe(RACE_SECTIONS[1]!.startM);
    expect(places[1]!.startM / 1000).toBeCloseTo(171.3 + 23.4, 0);
    expect(finish).toMatchObject({ name: 'Borden-Carleton', legId: 'aulac-borden-carleton' });
    expect(finish.chainageM).toBeLessThan(RACE_SECTIONS.at(-1)!.endM - 150); expect(finish.chainageM).toBeGreaterThan(RACE_SECTIONS.at(-1)!.endM - 1500); expect(finish.chainageM / 1000).toBeCloseTo(5843.6, 1);
    // The line at Banff Avenue, exit 69, that the race used to end at.
    expect(places[26]!.startM / 1000).toBeCloseTo(806.29 + 137.37, 1);
    const meta = raceMetadata({ id: 'x', hash: 'h', lengthM: 1, availableLengthM: 1, complete: false }, 100);
    expect(meta).toMatchObject({ region: 'Coastal British Columbia', trafficLanes: DIVIDED_FREEWAY_LANES, chapters: RACE_SECTIONS.filter(s => s.leg.chapter).map(s => ({ id: s.leg.chapter, startM: s.startM + 1 })) });
    expect(meta.chapters![0]).toEqual({ id: 'canyon-run', startM: RACE_SECTIONS[1]!.startM + 1 });
    expect(meta.placeCheckpoints).toHaveLength(places.length);
    const canyon = raceMetadata({ id: 'x', hash: 'h', lengthM: 1, availableLengthM: 1, complete: false }, 200_000);
    expect(canyon).toMatchObject({ region: 'Interior British Columbia', trafficLanes: twoWayLanes(legById(LEG)!) });
    expect(canyon.roadSpeedMps).toBeCloseTo(25, 6);
  });

  it('places the canyon checkpoints at real places in road order, before a Cache Creek line with run-out', () => {
    const leg = legById(LEG)!, finish = leg.finish.kind === 'line' ? leg.finish.chainageM : 0;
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

  it('continues to Kamloops: Walhachin and Savona checkpoints, a line at Columbia Street, fuel at Savona and Kamloops', () => {
    const canyon = legById(LEG)!, thompson = legById('cache-creek-kamloops')!;
    expect(nextLeg(canyon)).toBe(thompson);
    expect(nextLeg(thompson)?.id).toBe('kamloops-salmon-arm');
    expect(nextLeg(legById('golden-banff')!)?.id).toBe('banff-kananaskis'); expect(nextLeg(RACE_LEGS.at(-1)!)).toBeUndefined();
    expect(thompson).toMatchObject({ routeId: 'hwy1-cache-creek-kamloops-dev-v1', servedAt: '/world/legs/cache-creek-kamloops/', from: 'Cache Creek', to: 'Kamloops', road: 'two-way' });
    // It starts where the Hope to Cache Creek leg's package ends (the knot past the Highway 97 junction).
    expect(thompson.nationalChainageOffsetM).toBeCloseTo(canyon.nationalChainageOffsetM + canyon.lengthM, 0);
    expect(thompson.places.map(p => p.name)).toEqual(['Walhachin', 'Savona']);
    const [walhachin, savona] = thompson.places;
    // Walhachin's centre lies across the Thompson, about a kilometre from the highway; Savona is beside it.
    expect(walhachin!.chainageM / 1000).toBeCloseTo(25.2, 0); expect(walhachin!.offsetM).toBeGreaterThan(800); expect(walhachin!.offsetM).toBeLessThan(1500);
    expect(savona!.chainageM / 1000).toBeCloseTo(37.9, 0); expect(savona!.offsetM).toBeLessThan(200);
    const finish = thompson.finish.kind === 'line' ? thompson.finish.chainageM : 0;
    expect(thompson.finish).toMatchObject({ kind: 'line', name: 'Kamloops', status: 'checked' });
    expect(finish / 1000).toBeCloseTo(79.3, 0);
    expect(thompson.lengthM - finish).toBeGreaterThan(150);
    expect(stationsForRoute(thompson.routeId).map(s => s.place)).toEqual(['Savona', 'Kamloops']);
    const world = 'assets/geodata/hwy1-cache-creek-kamloops/world', manifest = JSON.parse(readFileSync(`${world}/route-manifest.json`, 'utf8')) as { route: { url: string } };
    const route = new WorldRoute(JSON.parse(readFileSync(`${world}/${manifest.route.url.replace(/^\/world\//, '')}`, 'utf8')) as RoutePackage);
    // The line is on the divided Kamloops freeway, with room to stop before the package ends.
    expect(route.undividedAt(finish)).toBe(false);
  });

  it('refuses a leg list with a broken chain, an unknown survey item or a finish without run-out', () => {
    const spec = firstLegs(3);
    const broken = structuredClone(spec); broken.legs[0].next = 'kamloops';
    expect(resolveLegs(broken).errors.join('\n')).toMatch(/next must name another leg/);
    const unknown = structuredClone(spec); unknown.legs[1].places[2].survey.name = 'Nowhere junction';
    expect(resolveLegs(unknown).errors.join('\n')).toMatch(/does not name a junctions entry/);
    const far = structuredClone(spec); far.frameOrigin = { ...far.frameOrigin, lat: 45 };
    expect(resolveLegs(far).errors.join('\n')).toMatch(/from frameOrigin/);
    const gap = structuredClone(spec); gap.legs[1].next = undefined; gap.legs = gap.legs.slice(0, 2); gap.legs[1].next = undefined;
    expect(resolveLegs(gap).errors).toEqual([]);
    const tight = structuredClone(spec); tight.legs[1].finish = { ...tight.legs[1].finish, survey: undefined, geo: { lat: 50.8164, lon: -121.3234 } };
    const errors = resolveLegs(tight).errors.join('\n');
    expect(errors).toMatch(/run-out|from the leg/);
  });

  it('refuses a leg that does not start on the road before it, or that the road before it does not reach', () => {
    // What the script lets through, the game takes: the same step at a join, and no gap (raceSections).
    expect(MAX_JOIN_STEP_M).toBe(MAX_SECTION_JOIN_STEP_M);
    expect(() => raceSections([RACE_LEGS[0]!, { ...RACE_LEGS[1]!, joinOffsetM: RACE_LEGS[0]!.lengthM + MAX_JOIN_GAP_M + .005 }])).toThrow(/does not reach/);
    expect(() => raceSections([RACE_LEGS[0]!, { ...RACE_LEGS[1]!, next: undefined, joinOffsetM: RACE_LEGS[0]!.lengthM + MAX_JOIN_GAP_M - .005 }])).not.toThrow();
    // The national chainage is kept where it agrees with the road, but never past the end of the road before.
    expect(joinChainage(1000, 1001.5, 1090)).toBe(1001.5); expect(joinChainage(1000, 1003, 1090)).toBe(1000);
    expect(joinChainage(1000, 1001.5, 1000)).toBe(1000); expect(joinChainage(1000, 998.5, 1000)).toBe(998.5);

    const spec = firstLegs(3), whole = resolveLegs(spec);
    expect(whole.errors).toEqual([]);
    interface Point { lat: number; lon: number; chainage: number }
    /** The errors with the second leg's road changed. */
    const having = (change: (points: Point[]) => Point[]) => resolveLegs(spec, leg => {
      const world = worldRoute(leg.world); return leg.id === LEG ? { ...world, route: { ...world.route, points: change(world.route.points) } } : world;
    }).errors.join('\n');
    // Its last points left out: the next leg starts past its end.
    const points = worldRoute(spec.legs[1].world).route.points as Point[], end = points.at(-1)!.chainage, cut = (shortM: number) => (list: Point[]) => {
      const kept = list.filter(p => p.chainage < end - shortM), a = kept.at(-1)!, b = list[kept.length]!, t = (end - shortM - a.chainage) / (b.chainage - a.chainage);
      return [...kept, { ...a, lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t, chainage: end - shortM }];
    };
    expect(having(cut(30))).toMatch(/legs\[2\].*the leg before it does not reach its start \((29|30)\.\d m short; at most 8 m\)/);
    expect(having(cut(3))).not.toMatch(/legs\[2\]/);
    // Moved to the side by more than a join can be bent.
    const aside = (metres: number) => (list: Point[]) => list.map(p => ({ ...p, lat: p.lat + metres / 111_200 }));
    expect(having(aside(40))).toMatch(new RegExp(`legs\\[2\\] does not start on the road of the leg before it \\(\\d+ m off; at most ${MAX_JOIN_ASIDE_M} m\\)`));
  });

  it('serves a later leg from its own folder without touching other requests', async () => {
    const seen: string[] = [];
    const inner = (async (input: RequestInfo | URL) => { seen.push(String(input)); return new Response('{}'); }) as typeof fetch;
    const leg = legWorldFetch(legById(LEG)!, inner);
    await leg('/world/route-manifest.json'); await leg('/world/stream-pilot/tile-ab.bin'); await leg('/assets/x.js');
    expect(seen).toEqual(['/world/legs/hope-cache-creek/route-manifest.json', '/world/legs/hope-cache-creek/stream-pilot/tile-ab.bin', '/assets/x.js']);
    expect(legWorldFetch(legById('hope')!, inner)).toBe(inner);
  });

  it('shows the place passed, the next checkpoint (a 10 km mark or a place) and the finish on the HUD', () => {
    const hopeM = RACE_SECTIONS[1]!.startM;
    expect(raceHud(200)).toMatchObject({ place: 'Horseshoe Bay', checkpoint: 'NEXT · HOPE 171.1 KM' });
    expect(raceHud(200, false, RACE_SECTIONS, 10_000)).toMatchObject({ checkpoint: 'NEXT · KM 10 9.8 KM' });
    expect(raceHud(hopeM + 200)).toMatchObject({ place: 'Hope', checkpoint: 'NEXT · YALE 23.2 KM' });
    expect(raceHud(hopeM + 70_000)).toMatchObject({ eyebrow: 'FRASER CANYON', place: 'Boston Bar', objective: expect.stringContaining('to Lytton') });
    const finish = raceFinish().chainageM;
    expect(raceHud(finish - 1_000).checkpoint).toBe('FINISH · BORDEN-CARLETON 1.0 KM');
    expect(raceHud(finish + 10).checkpoint).toBe('FINISH · BORDEN-CARLETON');
  });

  it('records each place once, between the 10 km checkpoints, as validated progress passes it', () => {
    const places = racePlaces().map(p => ({ id: p.id, name: p.name, startM: p.startM }));
    const state = createCampaign({ carId: 'atlas-v16', mode: 'free-drive' });
    const route: RouteMetadata = { id: 'race', hash: 'h', lengthM: RACE_SECTIONS.at(-1)!.endM, availableLengthM: RACE_SECTIONS.at(-1)!.endM, complete: false, placeCheckpoints: places };
    const yale = places[1]!.startM;
    state.progressM = state.validatedProgressM = yale - 30;
    const ids: string[] = [];
    for (let i = 0; i < 120 * 4; i++) {
      stepCampaign(state, 1 / 120, { progressM: state.progressM + 30 / 120, speedMps: 30, onRoad: true }, route);
      ids.push(...drainCheckpointEvents(state).map(e => `${e.kind}:${e.id}`));
    }
    // The 10 km checkpoints overdue at the jump in this test are caught up in order, then Yale, once.
    expect(ids).toEqual([...Array.from({ length: 19 }, (_, i) => `interval:km-${(i + 1) * 10}`), 'place:place-yale']);
    expect(state.checkpointM).toBe(yale);
    expect(state.nextCheckpointM).toBe(200_000);
    expect(() => stepCampaign(state, 1 / 120, { progressM: state.progressM, speedMps: 0 }, { ...route, placeCheckpoints: [places[2]!, places[1]!] })).toThrow(/ordered/);
  });

  it('stops at the canyon fuel communities on the shoulder of the two-way road', () => {
    for (const id of ['hope-cache-creek', 'cache-creek-kamloops', 'kamloops-salmon-arm', 'salmon-arm-revelstoke', 'revelstoke-golden', 'golden-banff'])
      expect(stationsAreCurrent(`tools/fuel/hwy1-${id}-stations.json`)).toEqual({ ok: true, errors: [] });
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
    const fuel = new FuelStop(stations, m => m > 0), position = { chainage: stations[0]!.chainageM, lateral: stop, sample };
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
  it('keeps actors\' progress through sharp vertices', () => {
    const route = new WorldRoute(JSON.parse(readFileSync(ROUTE_FILE, 'utf8')) as RoutePackage);
    // A straight stretch keeps the strict step; the 45 degree vertex past the Cache Creek line allows the projection's jump.
    expect(plausibleProgressStep(route, 300, 5.5, 20)).toBeCloseTo(Math.max(.5, 20 / 120 * 1.75 + .25), 1);
    expect(plausibleProgressStep(route, 192_318, 3.7, 10)).toBeGreaterThan(3);
  });
});
