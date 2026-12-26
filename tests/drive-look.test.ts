import { describe, expect, it } from 'vitest';
import { createWeather, stepWeather } from '../src/race/weather';
import { skyCover } from '../src/race/drive-look';
import { DAY_CYCLE_S, ReplayRecorder, createCampaign, drawnSeason, drawnWeather, importReplay, isChristmas, sampleReplay, setScenery, setSeason, setTimeOfDay, skyUtcMs, stepCampaign, weatherGrip } from '../src/race';
import type { CampaignOptions, CampaignState, ReplayFrame, RouteMetadata } from '../src/race';
import { sceneryLook } from '../src/render/scenery-look';
import { solarDirection } from '../src/render/solar';
import { decodeSave, encodeSave, validateSnapshot } from '../src/storage/save';
import type { GameSnapshot } from '../src/storage/save';
import { VEHICLES, createVehicleState } from '../src/vehicles';

// D13/D37, G12/G13/G17/G29: scenery and time of day that are changed in the middle of a drive.
const carId = VEHICLES[0]!.id, HOUR = 3600000;
const drive = (options: Partial<CampaignOptions> = {}) => createCampaign({ carId, vehicleIds: VEHICLES.map(v => v.id), seed: 25, startUtcMs: Date.UTC(2026, 6, 15, 18), ...options });
const route: RouteMetadata = { id: 'look-fixture', hash: 'fixture', lengthM: 200_000, availableLengthM: 200_000, complete: true };
const step = (state: CampaignState, steps: number) => { for (let i = 0; i < steps; i++) stepCampaign(state, .1, { progressM: state.progressM + 4, speedMps: 40, distanceDeltaM: 4 }, route); };
/** Everything but the look. */
const underneath = ({ scenery, sceneryNow, seasonNow, timeOfDay, ...rest }: CampaignState) => { void scenery; void sceneryNow; void seasonNow; void timeOfDay; return structuredClone(rest); };
const sunUp = (utcMs: number, lon = -119.5) => solarDirection(utcMs, 50.5, lon).y;
const snapshot = (campaign: CampaignState): GameSnapshot => ({ schemaVersion: 1, releaseId: 'look-fixture', datasetId: campaign.datasetId ?? 'synthetic', routeHash: campaign.routeHash ?? 'synthetic', campaign, vehicle: createVehicleState(carId), globalPosition: { lat: 49.37, lon: -123.27, height: 5 }, settingsRef: 'settings-v1' });

describe('scenery changed during a drive', () => {
  it.each(['spring', 'summer', 'autumn', 'winter'] as const)('puts Christmas over a drive in %s, and gives its own look back', season => {
    const state = drive({ season }), begun = structuredClone(state);
    setScenery(state, 'christmas'); expect(isChristmas(state)).toBe(true); expect(sceneryLook(state)).toBe('christmas'); expect(state.season).toBe(season);
    setScenery(state, 'season'); expect(sceneryLook(state)).toBe(season); expect(state).toEqual(begun);
  });
  it('takes Christmas off a drive that began with it, which is a winter drive, and puts it back', () => {
    const state = drive({ scenery: 'christmas', season: 'summer' }), begun = structuredClone(state);
    setScenery(state, 'season'); expect(sceneryLook(state)).toBe('winter'); expect(isChristmas(state)).toBe(false);
    setScenery(state, 'christmas'); expect(state).toEqual(begun);
  });
  it.each(['rain', 'snow'] as const)('changes nothing underneath in %s weather: race, fuel, clock, weather and grip go on alike', kind => {
    const season = kind === 'snow' ? 'winter' : 'autumn', switched = drive({ season, initialWeather: kind }), plain = drive({ season, initialWeather: kind });
    // Both ways, and past the first change of the seeded weather at 300 s.
    for (const look of ['christmas', 'season', 'christmas'] as const) { setScenery(switched, look); setTimeOfDay(switched, look === 'season' ? 'night' : 'cycle'); step(switched, 1050); step(plain, 1050); expect(underneath(switched)).toEqual(underneath(plain)); expect(weatherGrip(switched.weather)).toBe(weatherGrip(plain.weather)); }
  });
  it('draws rain as snow while Christmas is on, and as rain again after', () => {
    const state = drive({ season: 'autumn', initialWeather: 'rain' }), rain = structuredClone(state.weather);
    expect(drawnWeather(state)).toBe(state.weather);
    setScenery(state, 'christmas'); expect(drawnWeather(state)).toEqual({ ...rain, kind: 'snow' }); expect(state.weather).toEqual(rain);
    setScenery(state, 'season'); expect(drawnWeather(state).kind).toBe('rain');
    const snow = drive({ season: 'winter', initialWeather: 'snow' }); setScenery(snow, 'christmas'); expect(drawnWeather(snow)).toBe(snow.weather);
  });
});

describe('season changed during a drive', () => {
  it.each(['spring', 'summer', 'autumn', 'winter'] as const)('draws %s from here and changes nothing underneath', season => {
    const switched = drive({ season: 'summer', weatherModel: 'regional' }), plain = structuredClone(switched);
    setSeason(switched, season); expect(sceneryLook(switched)).toBe(season); expect(drawnSeason(switched)).toBe(season); expect(switched.season).toBe('summer');
    step(switched, 3500); step(plain, 3500); expect(underneath(switched)).toEqual(underneath(plain)); expect(weatherGrip(switched.weather)).toBe(weatherGrip(plain.weather));
    setSeason(switched, 'summer'); expect('seasonNow' in switched).toBe(false); expect(sceneryLook(switched)).toBe('summer');
  });
  it('is a winter while Christmas is on, and the picked season again after', () => {
    const state = drive({ scenery: 'christmas' }); setScenery(state, 'season'); setSeason(state, 'summer'); setScenery(state, 'christmas');
    expect(sceneryLook(state)).toBe('christmas'); expect(drawnSeason(state)).toBe('winter'); setScenery(state, 'season'); expect(sceneryLook(state)).toBe('summer');
  });
  it('lets fall what the season brings to the place: no snow in summer, snow in the Rockies and rain on the coast in winter', () => {
    const snow = drive({ season: 'winter', initialWeather: 'snow' }); snow.weather.intensity = .6;
    for (const season of ['spring', 'summer', 'autumn'] as const) for (const at of [5_000, 300_000, 930_000]) { setSeason(snow, season); snow.progressM = at; expect(drawnWeather(snow), `${season} ${at}`).toMatchObject({ kind: 'rain', wetness: .6 }); }
    expect(snow.weather).toMatchObject({ kind: 'snow', wetness: 0 }); setSeason(snow, 'winter'); expect(drawnWeather(snow)).toBe(snow.weather);
    const rain = drive({ season: 'summer', initialWeather: 'rain' }); setSeason(rain, 'winter'); rain.progressM = 5_000; expect(drawnWeather(rain).kind).toBe('rain'); rain.progressM = 900_000; expect(drawnWeather(rain).kind).toBe('snow');
    setScenery(rain, 'christmas'); rain.progressM = 5_000; expect(drawnWeather(rain).kind).toBe('snow');
    for (const kind of ['clear', 'fog'] as const) { const dry = drive({ season: 'winter', initialWeather: kind }); setSeason(dry, 'summer'); expect(drawnWeather(dry)).toBe(dry.weather); }
    // A drive that chose snow in summer on New drive keeps what it asked for.
    const asked = drive({ season: 'summer', initialWeather: 'snow' }); expect(drawnWeather(asked)).toBe(asked.weather);
  });
  it('is kept in the save, and a broken one is refused', async () => {
    const state = drive({ season: 'summer' }); setSeason(state, 'autumn'); expect(sceneryLook((await decodeSave(await encodeSave(snapshot(state)))).campaign)).toBe('autumn');
    expect(() => validateSnapshot(snapshot({ ...drive(), seasonNow: 'monsoon' as 'summer' }))).toThrow(/season/);
  });
});

describe('the sky and what falls out of it', () => {
  /** Two hours of the race's own weather, minute by second, as it is drawn. */
  const hours = (season: 'summer' | 'winter' | 'autumn', scenery: 'season' | 'christmas', seed: number) => {
    const state = drive({ season }), out: { cover: number; kind: string; falls: number }[] = []; let weather = createWeather(seed, season); if (scenery === 'christmas') setScenery(state, 'christmas');
    for (let s = 0; s < 7200; s++) { stepWeather(weather, 1, s, season, 'coast'); weather = { ...weather }; const drawn = drawnWeather({ ...state, weather }); out.push({ cover: skyCover(weather), kind: drawn.kind, falls: drawn.kind === 'rain' || drawn.kind === 'snow' ? drawn.intensity : 0 }); }
    return out;
  };
  it('rains and snows only under a closed sky, in every season and at Christmas', () => {
    let wet = 0; for (const season of ['summer', 'autumn', 'winter'] as const) for (const scenery of ['season', 'christmas'] as const) for (const seed of [3, 8, 21]) for (const { cover, falls, kind } of hours(season, scenery, seed)) { if (falls > 0) { wet++; expect(cover).toBeGreaterThan(.45); } if (scenery === 'christmas') expect(kind).not.toBe('rain'); }
    expect(wet).toBeGreaterThan(5000);
  });
  it('closes and opens by degrees: no step from one second to the next that could be seen', () => {
    for (const seed of [3, 8, 21]) { const drawn = hours('winter', 'season', seed); for (let i = 1; i < drawn.length; i++) { expect(Math.abs(drawn[i]!.cover - drawn[i - 1]!.cover)).toBeLessThan(.04); expect(Math.abs(drawn[i]!.falls - drawn[i - 1]!.falls)).toBeLessThan(.02); } }
  });
  it('is open in clear weather and closed in the weather a drive can begin with', () => {
    expect(skyCover(createWeather(1, 'winter', 'clear'))).toBe(0); for (const kind of ['rain', 'snow', 'fog'] as const) expect(skyCover(createWeather(1, 'winter', kind))).toBeGreaterThan(.7);
  });
});

describe('time of day', () => {
  it('follows the drive\'s own clock where nothing was chosen, as in every older save', () => {
    const state = drive(); step(state, 50); expect('timeOfDay' in state).toBe(false); expect(skyUtcMs(state)).toBe(state.worldUtcMs);
    // Why a cycle was needed: three hours on, a drive that began at eleven is still in full daylight.
    expect(sunUp(state.startUtcMs + 3 * HOUR)).toBeGreaterThan(.8);
  });
  it.each([['summer', Date.UTC(2026, 6, 15, 18)], ['Christmas', Date.UTC(2026, 11, 24, 20)], ['spring', Date.UTC(2026, 3, 15, 18)]] as const)('goes through one day and one night in 40 minutes, in %s', (_, startUtcMs) => {
    const state = drive({ startUtcMs, timeOfDay: 'cycle' }); expect(skyUtcMs(state)).toBe(startUtcMs); expect(DAY_CYCLE_S).toBe(2400);
    const lit = Array.from({ length: 241 }, (_, i) => sunUp(skyUtcMs({ ...state, elapsedS: i * 10 })) > 0);
    expect(lit[0]).toBe(true); expect(lit[240]).toBe(true); expect(lit.filter((up, i) => i > 0 && up !== lit[i - 1])).toEqual([false, true]);
    expect(skyUtcMs({ ...state, elapsedS: DAY_CYCLE_S })).toBe(startUtcMs + 24 * HOUR);
  });
  it.each([0, 3, 6, 9, 11])('holds day in daylight and night in the dark in month %i, from one end of the road to the other', month => {
    for (const hour of [0, 7.9, 8, 18, 23.9]) for (const lon of [-123.3, -115.5]) {
      const state = drive({ startUtcMs: Date.UTC(2026, month, 15) + hour * HOUR, timeOfDay: 'day' }), day = skyUtcMs(state);
      expect(sunUp(day, lon)).toBeGreaterThan(.2); setTimeOfDay(state, 'night'); expect(sunUp(skyUtcMs(state), lon)).toBeLessThan(-.2);
      step(state, 20); const night = skyUtcMs(state); step(state, 20); expect(skyUtcMs(state)).toBe(night); expect(Math.abs(night - state.startUtcMs)).toBeLessThan(24 * HOUR);
    }
  });
  it('lets the sun move on from where it stands when the cycle is turned on', () => {
    const state = drive({ timeOfDay: 'night' }); step(state, 600); const night = skyUtcMs(state);
    setTimeOfDay(state, 'cycle'); expect(skyUtcMs(state)).toBe(night); step(state, 100); expect(skyUtcMs(state) - night).toBeCloseTo(10 * 36 * 1000, 0);
    // Choosing it again does not start it over.
    const before = structuredClone(state.timeOfDay); setTimeOfDay(state, 'cycle'); expect(state.timeOfDay).toEqual(before);
    const own = drive(); step(own, 100); setTimeOfDay(own, 'cycle'); expect(skyUtcMs(own)).toBe(own.worldUtcMs);
  });
});

describe('saves and replays of a drive whose look was changed', () => {
  it('keeps both choices in the save', async () => {
    const state = drive({ timeOfDay: 'cycle' }); step(state, 100); setScenery(state, 'christmas');
    const loaded = (await decodeSave(await encodeSave(snapshot(state)))).campaign; expect(loaded).toEqual(JSON.parse(JSON.stringify(state))); expect(sceneryLook(loaded)).toBe('christmas'); expect(skyUtcMs(loaded)).toBe(skyUtcMs(state));
  });
  it('loads saves from before the choices, and refuses broken ones', async () => {
    const old = (await decodeSave(await encodeSave(snapshot(drive({ season: 'autumn' }))))).campaign; expect(sceneryLook(old)).toBe('autumn'); expect(skyUtcMs(old)).toBe(old.worldUtcMs);
    expect(() => validateSnapshot(snapshot({ ...drive(), sceneryNow: 'easter' as 'christmas' }))).toThrow(/scenery/);
    for (const bad of [{ mode: 'dusk', utcMs: 0, atS: 0 }, { mode: 'day', utcMs: NaN, atS: 0 }, { mode: 'day', utcMs: 0, atS: -1 }, 'day', null]) expect(() => validateSnapshot(snapshot({ ...drive(), timeOfDay: bad as CampaignState['timeOfDay'] }))).toThrow(/time of day|numeric/);
  });
  it('plays back each switch where it happened', () => {
    const state = drive({ season: 'summer' }), recorder = new ReplayRecorder('world', 'hash', 10), shown: { timeS: number; christmas: boolean; sky: number }[] = [];
    const record = () => { step(state, 1); const frame: ReplayFrame = { timeS: state.elapsedS, worldUtcMs: state.worldUtcMs, progressM: state.progressM, season: state.season, weather: state.weather, events: [], vehicles: [], ...(isChristmas(state) ? { scenery: 'christmas' as const } : {}), ...(state.timeOfDay ? { skyUtcMs: skyUtcMs(state) } : {}) }; if (recorder.record(frame)) shown.push({ timeS: frame.timeS, christmas: isChristmas(state), sky: skyUtcMs(state) }); };
    for (const change of [() => undefined, () => setScenery(state, 'christmas'), () => setTimeOfDay(state, 'cycle'), () => setTimeOfDay(state, 'night'), () => setScenery(state, 'season')]) { change(); for (let i = 0; i < 20; i++) record(); }
    const replay = importReplay(recorder.export(), 'world', 'hash'); expect(shown.length).toBeGreaterThan(80);
    for (const at of shown) { const frame = sampleReplay(replay, at.timeS)!; expect(frame.scenery === 'christmas').toBe(at.christmas); expect(frame.skyUtcMs ?? frame.worldUtcMs).toBeCloseTo(at.sky, 0); }
    // Between frames a moving sun moves; a jump stays a jump.
    const moving = shown.findIndex((at, i) => i > 45 && i < 55 && shown[i + 1]!.sky > at.sky), a = shown[moving]!, b = shown[moving + 1]!; expect(sampleReplay(replay, (a.timeS + b.timeS) / 2)!.skyUtcMs).toBeCloseTo((a.sky + b.sky) / 2, 0);
    const jump = shown.findIndex((at, i) => i > 50 && Math.abs(shown[i + 1]!.sky - at.sky) > HOUR), c = shown[jump]!, d = shown[jump + 1]!; expect(sampleReplay(replay, (c.timeS + d.timeS) / 2)!.skyUtcMs).toBe(c.sky);
    expect(() => recorder.record({ ...sampleReplay(replay, 1e6)!, timeS: 1e6, skyUtcMs: NaN })).toThrow();
  });
});
