/**
 * What a drive looks like, apart from what it is: the scenery, the season and the time of day that are drawn, all of which
 * can be changed in the middle of a drive. Nothing here reaches the physics, traffic, weather, race clock or fuel: the season,
 * the weather with its grip and `worldUtcMs` go on underneath as they were.
 *
 * For whatever draws the drive: `isChristmas`, `drawnSeason`, `drawnWeather` and `skyUtcMs` (the one time of day to light the scene by).
 */
import { climateAt, SNOW_BELOW_C } from './regional-weather';
import type { CampaignState, Season, TimeOfDayMode, WeatherState } from './types';

/** Scenery chosen for the drive as it stands: what was picked in the pause menu, else what it began with. */
export function isChristmas(drive: Pick<CampaignState, 'scenery' | 'sceneryNow'>): boolean {
  return (drive.sceneryNow ?? drive.scenery) === 'christmas';
}
/** Christmas on or off from here. The season stays, so its look comes back when Christmas is turned off. */
export function setScenery(drive: CampaignState, scenery: 'season' | 'christmas'): void {
  if ((drive.scenery ?? 'season') === scenery) delete drive.sceneryNow; else drive.sceneryNow = scenery;
}
type Look = Pick<CampaignState, 'season' | 'scenery' | 'sceneryNow' | 'seasonNow'>;
/** The season that is drawn: Christmas is always a winter, else the one picked in the pause menu, else the drive's own. */
export function drawnSeason(drive: Look): Season { return isChristmas(drive) ? 'winter' : drive.seasonNow ?? drive.season; }
/** Another season from here. Picking the one the drive began in takes the choice back. */
export function setSeason(drive: CampaignState, season: Season): void {
  if (drive.season === season) delete drive.seasonNow; else drive.seasonNow = season;
}
/** What comes down here in a season, by the place's usual temperature. Worked out once a kilometre: it is asked for several times a frame. */
const falls = new Map<string, 'rain' | 'snow'>();
function fallAt(season: Season, progressM: number): 'rain' | 'snow' {
  const km = Math.floor(progressM / 1000), key = `${season}:${km}`; let kind = falls.get(key);
  if (!kind) falls.set(key, kind = climateAt(km * 1000, season).temperatureC < SNOW_BELOW_C ? 'snow' : 'rain');
  return kind;
}
/**
 * The weather as it is drawn, heard and named: over lying snow, rain falls as snow, and in a season picked during the drive
 * what comes down is what that season brings here. Its grip stays that of the weather underneath.
 */
export function drawnWeather(drive: Look & Pick<CampaignState, 'weather' | 'progressM'>): Readonly<WeatherState> {
  const weather = drive.weather; if (weather.kind !== 'rain' && weather.kind !== 'snow') return weather;
  const kind = isChristmas(drive) ? 'snow' : drive.seasonNow ? fallAt(drive.seasonNow, drive.progressM) : weather.kind;
  // Snow leaves the road dry underneath; drawn as rain, it is as wet as that rain would have made it.
  return kind === weather.kind ? weather : { ...weather, kind, ...(kind === 'rain' ? { wetness: Math.max(weather.wetness, weather.intensity) } : {}) };
}

/** A whole day and night in the day and night cycle. */
export const DAY_CYCLE_S = 40 * 60;
const DAY_S = 86400, DAY_MS = DAY_S * 1000;
/** Solar time where a held sun stands: high enough to light both sides of a valley, and the middle of the night. */
const HELD_SOLAR_HOUR = { day: 11, night: .5 } as const;
/** Middle of the route, which is 8 degrees wide (half an hour of sun). */
const ROUTE_LON_DEG = -119.5;
function heldUtcMs(mode: 'day' | 'night', startUtcMs: number): number {
  return Math.floor(startUtcMs / DAY_MS) * DAY_MS + (HELD_SOLAR_HOUR[mode] - ROUTE_LON_DEG / 15) * 3600000;
}
/** The time the sun and sky are drawn for, in UTC. Drives without a choice follow their own clock, as every drive did before. */
export function skyUtcMs(drive: Pick<CampaignState, 'worldUtcMs' | 'elapsedS' | 'timeOfDay'>): number {
  const sky = drive.timeOfDay; if (!sky) return drive.worldUtcMs;
  return sky.mode === 'cycle' ? sky.utcMs + (drive.elapsedS - sky.atS) * 1000 * DAY_S / DAY_CYCLE_S : sky.utcMs;
}
/** Holds day or night, or lets the sun move on from where it stands now. */
export function setTimeOfDay(drive: CampaignState, mode: TimeOfDayMode): void {
  if (drive.timeOfDay?.mode === mode) return;
  drive.timeOfDay = { mode, utcMs: mode === 'cycle' ? skyUtcMs(drive) : heldUtcMs(mode, drive.startUtcMs), atS: drive.elapsedS };
}
