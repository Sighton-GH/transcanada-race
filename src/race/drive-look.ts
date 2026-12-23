/**
 * What a drive looks like, apart from what it is: the scenery and the time of day that are drawn, both of which can be
 * changed in the middle of a drive. Nothing here reaches the physics, traffic, weather, race clock or fuel: the season,
 * the weather with its grip and `worldUtcMs` go on underneath as they were.
 *
 * For whatever draws the drive: `isChristmas`, `drawnWeather` and `skyUtcMs` (the one time of day to light the scene by).
 */
import type { CampaignState, TimeOfDayMode, WeatherState } from './types';

/** Scenery chosen for the drive as it stands: what was picked in the pause menu, else what it began with. */
export function isChristmas(drive: Pick<CampaignState, 'scenery' | 'sceneryNow'>): boolean {
  return (drive.sceneryNow ?? drive.scenery) === 'christmas';
}
/** Christmas on or off from here. The season stays, so its look comes back when Christmas is turned off. */
export function setScenery(drive: CampaignState, scenery: 'season' | 'christmas'): void {
  if ((drive.scenery ?? 'season') === scenery) delete drive.sceneryNow; else drive.sceneryNow = scenery;
}
/** The weather as it is drawn, heard and named: over lying snow, rain falls as snow. Its grip stays that of the rain. */
export function drawnWeather(drive: Pick<CampaignState, 'scenery' | 'sceneryNow' | 'weather'>): Readonly<WeatherState> {
  return drive.weather.kind === 'rain' && isChristmas(drive) ? { ...drive.weather, kind: 'snow' } : drive.weather;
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
