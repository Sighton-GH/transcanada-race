/**
 * How busy the road is (07-TRAFFIC, G09): vehicles per kilometre in each direction, by place and hour. Shaped like the
 * Trans-Canada (busy across the Lower Mainland and near the larger towns, thin in the canyon and the mountains, quiet at
 * night) and scaled down to what the physics can carry; engineering estimates, not counts.
 */
import { racePlaces, RACE_SECTIONS, type RaceSection } from '../race/legs';
import { clamp } from '../race/random';

/** Vehicles per km each way in the middle of the day. */
const METRO = 4.2, VALLEY = 3.4, OPEN_ROAD = 1.2, TOWN = 3.2;
/** The Fraser Valley freeway is at its busiest up to about Langley and eases towards Hope. */
const METRO_END_M = 70_000;
/** Towns that fill the highway round them, by what their checkpoint is called. */
const LARGER_TOWNS = /kamloops|salmon arm|revelstoke|golden|canmore|banff|sicamous|chase|cache creek|hope/i, TOWN_REACH_M = 9000;
let towns: { sections: readonly RaceSection[]; at: number[] } | null = null;

export function trafficPerKm(progressM: number, sections: readonly RaceSection[] = RACE_SECTIONS): number {
  if (towns?.sections !== sections) towns = { sections, at: racePlaces(sections).filter(place => LARGER_TOWNS.test(place.name)).map(place => place.startM) };
  const section = sections.find(s => progressM < s.endM) ?? sections.at(-1);
  const base = section?.leg.road === 'divided' ? progressM < METRO_END_M ? METRO : VALLEY : OPEN_ROAD;
  const near = towns.at.reduce((best, at) => Math.max(best, 1 - Math.abs(at - progressM) / TOWN_REACH_M), 0);
  return Math.max(base, base + (TOWN - base) * near);
}
/** Share of the midday traffic on the road at an hour of the day (0 to 24): two rush hours, a quiet night. */
const HOURS: readonly (readonly [number, number])[] = [[0, .3], [4, .22], [6, .6], [7.5, 1.15], [10, 1], [14, 1], [16.5, 1.25], [19, .85], [21, .6], [24, .3]];
export function hourShare(hour: number): number {
  const h = ((hour % 24) + 24) % 24, i = HOURS.findIndex(([at]) => at > h), [a, b] = [HOURS[i - 1]!, HOURS[i]!];
  return a[1] + (b[1] - a[1]) * clamp((h - a[0]) / (b[0] - a[0]), 0, 1);
}
/** How much of the traffic a device is given: fewer cars to simulate and draw on a phone or a processor with few cores. */
export function deviceTrafficScale(device: { mobile: boolean; cores?: number }): number {
  if (device.mobile) return .6;
  const cores = device.cores ?? 8; return cores <= 4 ? .75 : cores < 12 ? 1 : 1.2;
}
