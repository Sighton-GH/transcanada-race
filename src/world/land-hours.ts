import { offsetMinutesAt, timeZoneAt } from './time-zones';

/** Deterministic occupancy estimates. Sun elevation still controls visible glow. */
export function roomShare(utcMs: number, longitude: number): number {
  const local = utcMs + offsetMinutesAt(timeZoneAt(longitude), utcMs) * 60000;
  const hour = (((local / 3600000) % 24) + 24) % 24;
  const hourly = [
    0.23, 0.15, 0.09, 0.07, 0.07, 0.12, 0.25, 0.42, 0.35, 0.29, 0.25, 0.23, 0.25, 0.22, 0.23, 0.28, 0.37, 0.48, 0.56, 0.63,
    0.68, 0.62, 0.51, 0.38,
  ];
  const h = Math.floor(hour);
  return hourly[h]! + (hourly[(h + 1) % 24]! - hourly[h]!) * (hour - h);
}
