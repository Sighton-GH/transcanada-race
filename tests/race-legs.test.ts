import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { legsAreCurrent, resolveLegs } from '../scripts/race-legs.mjs';
import { stationsAreCurrent } from '../scripts/fuel-stations.mjs';
import { plausibleProgressStep } from '../src/ai/physical-agents';
import { FuelStop } from '../src/app/fuel-stop';
import { raceMetadata, twoWayLanes } from '../src/app/race-route';
import { createCampaign, stepCampaign, drainCheckpointEvents, type RouteMetadata } from '../src/race';
import { CHAPTERS } from '../src/race/story';
import { FIRST_LEG_ID, RACE_FRAME_ORIGIN, RACE_LEGS, RACE_SECTIONS, legById, legWorldFetch, nextLeg, raceFinish, raceHud, racePlaces, nearestPlace, raceSectionAt, raceSections } from '../src/race/legs';
import { DIVIDED_FREEWAY_LANES } from '../src/ai/traffic';
import { createVehicleState } from '../src/vehicles';
import { twoWayLaneCentres, twoWayLayout, undividedSection } from '../src/world/carriageway';
import { stationAt, stationHint, stationsForRoute, stationSection, stationStopOffsetM } from '../src/world/fuel-stations';
import { WorldRoute, type RoutePackage } from '../src/world/route';

const LEG = 'hope-cache-creek';
const ROUTE_FILE = 'assets/geodata/hwy1-hope-cache-creek/world/route-7a93ebd7e113db98.json';

describe('G08/G14/G19 the race as one stage along Highway 1', () => {
  it('builds the leg list from its data file, chained from Horseshoe Bay to Banff', () => {
    expect(legsAreCurrent()).toEqual({ ok: true, errors: [] });
    expect(FIRST_LEG_ID).toBe('hope');
    const hope = legById('hope')!, canyon = legById(LEG)!;
    expect(nextLeg(hope)).toBe(canyon);
    expect(RACE_SECTIONS.map(s => s.leg.id)).toEqual(['hope', LEG, 'cache-creek-kamloops', 'kamloops-salmon-arm', 'salmon-arm-revelstoke', 'revelstoke-golden', 'golden-banff']);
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
      const before = RACE_SECTIONS[RACE_SECTIONS.indexOf(section) - 1]!;
      expect(Math.abs(section.startM - (before.offsetM + before.leg.lengthM))).toBeLessThan(1.5);
      expect(Math.abs(section.offsetM - section.leg.nationalChainageOffsetM)).toBeLessThan(25);
    }
    expect(last.endM).toBeCloseTo(last.offsetM + last.leg.lengthM, 3);
    expect(last.endM / 1000).toBeCloseTo(943.9, 0);
    expect(raceSectionAt(171_274).leg.id).toBe('hope'); expect(raceSectionAt(171_275).leg.id).toBe(LEG); expect(raceSectionAt(440_000).leg.id).toBe('cache-creek-kamloops'); expect(raceSectionAt(900_000).leg.id).toBe('golden-banff');
    expect(() => raceSections([{ ...hope!.leg, next: 'hope' }])).toThrow(/loop/);
  });

  it('runs the race to Banff with every place on the way, the old stage ends included, as checkpoints', () => {
    const places = racePlaces(), finish = raceFinish();
    expect(places.map(p => p.name)).toEqual(['Hope', 'Yale', 'Boston Bar', 'Lytton', 'Spences Bridge', 'Cache Creek', 'Walhachin', 'Savona', 'Kamloops',
      'Monte Creek', 'Pritchard', 'Chase', 'Sorrento', 'Salmon Arm', 'Salmon Arm east', 'Sicamous', 'Eagle Pass', 'Revelstoke', 'Revelstoke east',
      'Rogers Pass', 'Golden', 'Golden east', 'Field', 'Kicking Horse Pass', 'Lake Louise', 'Castle Junction']);
    for (let i = 1; i < places.length; i++) expect(places[i]!.startM).toBeGreaterThan(places[i - 1]!.startM + 1000);
    expect(places[0]!.startM).toBe(RACE_SECTIONS[1]!.startM);
    expect(places[1]!.startM / 1000).toBeCloseTo(171.3 + 23.4, 0);
    expect(finish).toMatchObject({ name: 'Banff', detail: 'Banff Avenue, exit 69', legId: 'golden-banff' });
    expect(finish.chainageM / 1000).toBeCloseTo(806.29 + 137.37, 1);
    const meta = raceMetadata({ id: 'x', hash: 'h', lengthM: 1, availableLengthM: 1, complete: false }, 100);
    expect(meta).toMatchObject({ region: 'Coastal British Columbia', trafficLanes: DIVIDED_FREEWAY_LANES, chapters: [{ id: 'canyon-run', startM: RACE_SECTIONS[1]!.startM + 1 }] });
    expect(meta.placeCheckpoints).toHaveLength(26);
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
    expect(nextLeg(legById('golden-banff')!)).toBeUndefined();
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
    const spec = JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8'));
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

  it('serves a later leg from its own folder without touching other requests', async () => {
    const seen: string[] = [];
    const inner = (async (input: RequestInfo | URL) => { seen.push(String(input)); return new Response('{}'); }) as typeof fetch;
    const leg = legWorldFetch(legById(LEG)!, inner);
    await leg('/world/route-manifest.json'); await leg('/world/stream-pilot/tile-ab.bin'); await leg('/assets/x.js');
    expect(seen).toEqual(['/world/legs/hope-cache-creek/route-manifest.json', '/world/legs/hope-cache-creek/stream-pilot/tile-ab.bin', '/assets/x.js']);
    expect(legWorldFetch(legById('hope')!, inner)).toBe(inner);
  });

  it('drops the distance once the next place is at hand, so the card does not name the same town twice', () => {
    // The card headline already says the town; "0.0 km to Boston Bar" underneath it was noise.
    for (const town of racePlaces(RACE_SECTIONS).slice(1, 4)) {
      const hud = raceHud(town.startM - 20);
      expect(hud.place).toBe(town.name);
      expect(hud.target).toBeUndefined();
      expect(hud.objective).toBe(`Follow Highway 1 ${raceSectionAt(town.startM).leg.heading}`);
      expect(hud.objective).not.toMatch(/0\.0 km/);
    }
    expect(raceHud(raceFinish().chainageM - 20).target).toBeUndefined();
    // A hundred metres out the distance is still useful and stays.
    const ahead = racePlaces(RACE_SECTIONS)[1]!;
    expect(raceHud(ahead.startM - 100).target).toBe(`0.1 km to ${ahead.name}`);
  });

  it('names the town the car is nearest, so the place card agrees with the position message', () => {
    // Between two towns the card used to keep the one already passed (Yale at km 235), while the jump message and the
    // objective line named the one ahead (Boston Bar). Both now come from nearestPlace().
    for (const place of racePlaces(RACE_SECTIONS).slice(0, -1)) {
      const next = racePlaces(RACE_SECTIONS).find(other => other.startM > place.startM)!;
      const between = place.startM + (next.startM - place.startM) * .75;
      expect(raceHud(between).place, `at km ${Math.round(between / 1000)}`).toBe(nearestPlace(between, RACE_SECTIONS).name);
      expect(raceHud(between).place).not.toBe(place.name);
    }
  });
  it('shows the place passed, the next checkpoint (a 10 km mark or a place) and the finish on the HUD', () => {
    const hopeM = RACE_SECTIONS[1]!.startM;
    expect(raceHud(200)).toMatchObject({ place: 'Horseshoe Bay', checkpoint: 'NEXT · HOPE 171.1 KM' });
    expect(raceHud(200, false, RACE_SECTIONS, 10_000)).toMatchObject({ checkpoint: 'NEXT · KM 10 9.8 KM' });
    expect(raceHud(hopeM + 200)).toMatchObject({ place: 'Hope', checkpoint: 'NEXT · YALE 23.2 KM' });
    expect(raceHud(hopeM + 70_000)).toMatchObject({ eyebrow: 'FRASER CANYON', place: 'Boston Bar', objective: expect.stringContaining('to Lytton') });
    const finish = raceFinish().chainageM;
    expect(raceHud(finish - 5_000).checkpoint).toBe('FINISH · BANFF 5.0 KM');
    expect(raceHud(finish + 10).checkpoint).toBe('FINISH · BANFF');
  });

  it('records each place once, between the 10 km checkpoints, as validated progress passes it', () => {
    const places = racePlaces().map(p => ({ id: p.id, name: p.name, startM: p.startM }));
    const state = createCampaign({ carId: 'atlas-v16', mode: 'free-drive' });
    const route: RouteMetadata = { id: 'race', hash: 'h', lengthM: 944_000, availableLengthM: 944_000, complete: false, placeCheckpoints: places };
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
    expect(message).toBe('Filling up at Boston Bar: $20 a litre, about $1,900 to fill. Stay stopped until it is full.');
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
