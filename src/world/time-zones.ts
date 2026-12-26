/**
 * Local civil time along the Trans-Canada route (D12, G13, 08-GRAPHICS time-zone labels).
 *
 * The HUD clock used to be fixed to `America/Vancouver` and the label "PT". That reads the
 * browser's own time-zone database, so a browser whose database predates British Columbia's
 * 2026 law shows winter times one hour early. This module keeps the rules as data, picks the
 * zone from the player's longitude, and applies an explicit fixed offset where the law is newer
 * than many browsers' databases.
 *
 * Provenance (docs/DATA-PROVENANCE.md, "Route time zones"):
 * - British Columbia Pacific time: the Province of British Columbia page "B.C.'s new time zone
 *   (Pacific time)" (read 12 December 2026) says clocks moved ahead on 8 March 2026 for the last
 *   time and Pacific time is now UTC-7 all year. Status `sourced`.
 * - Glacier National Park is on Pacific time (Parks Canada, Glacier "Hours of operation" page).
 *   Golden and the southeast of the province stay with Alberta (BC page above). Where exactly the
 *   line crosses Highway 1 between Glacier's east edge and Golden is not sourced: `modelled`.
 * - Everything east of the British Columbia boundary is `modelled`: which zone a province keeps is
 *   general knowledge of the IANA zones. The boundary longitudes of Saskatchewan, Manitoba and New
 *   Brunswick are where that province's National Road Network data begins on the highway; the
 *   Central/Eastern line inside Ontario has no source here.
 */
export type TimeZoneStatus = 'sourced' | 'modelled';

/** A law that fixes a zone's offset from a given instant, regardless of the browser's database. */
export interface FixedOffsetRule { readonly fromUtcMs: number; readonly offsetMinutes: number }

export interface RouteTimeZone {
  readonly id: string;
  /** The zone applies from this longitude eastward (degrees, negative west) to the next entry. */
  readonly fromLonDeg: number;
  /** IANA zone used for dates before any fixed rule, and for daylight-saving rules. */
  readonly iana: string;
  /** Generic label shown on the HUD (PT, MT, CT, ET, AT). */
  readonly label: string;
  readonly fixed?: FixedOffsetRule;
  readonly status: TimeZoneStatus;
  readonly note: string;
}

/** 8 March 2026, 02:00 PST = 10:00 UTC: the last British Columbia clock change. */
export const BC_PERMANENT_PACIFIC_FROM_UTC_MS = Date.UTC(2026, 2, 8, 10, 0, 0);

/** Ordered west to east. The first entry also covers anything west of it. */
export const ROUTE_TIME_ZONES: readonly RouteTimeZone[] = [
  { id: 'bc-pacific', fromLonDeg: -180, iana: 'America/Vancouver', label: 'PT', fixed: { fromUtcMs: BC_PERMANENT_PACIFIC_FROM_UTC_MS, offsetMinutes: -7 * 60 }, status: 'sourced',
    note: 'Province of British Columbia: permanent Pacific time at UTC-7 from 8 March 2026. Covers Horseshoe Bay to Hope and on through Glacier National Park.' },
  { id: 'bc-southeast-mountain', fromLonDeg: -117.25, iana: 'America/Edmonton', label: 'MT', status: 'modelled',
    note: 'Golden and the southeast of British Columbia keep Alberta time (BC page). The longitude where Highway 1 crosses the line, east of Glacier National Park, is modelled. Golden council voted in September 2026 for permanent time; not applied until sourced.' },
  { id: 'alberta-mountain', fromLonDeg: -116.29, iana: 'America/Edmonton', label: 'MT', status: 'modelled',
    note: 'Alberta, from the Kicking Horse Pass boundary. Modelled longitude.' },
  { id: 'saskatchewan-central', fromLonDeg: -110.0055, iana: 'America/Regina', label: 'CT', status: 'modelled',
    note: 'Saskatchewan keeps Central standard time all year. Its road network data begins at this longitude on Highway 1 (the boundary follows the 110th meridian as surveyed).' },
  { id: 'manitoba-central', fromLonDeg: -101.4473, iana: 'America/Winnipeg', label: 'CT', status: 'modelled',
    note: 'Manitoba and northwestern Ontario. The road network data of Saskatchewan ends and that of Manitoba begins at this longitude on Highway 1.' },
  { id: 'ontario-eastern', fromLonDeg: -90.6, iana: 'America/Toronto', label: 'ET', status: 'modelled',
    note: 'Eastern time from west of Upsala, which keeps it although the legal line is mostly the 90th meridian. Where the line crosses Highway 17, between English River and Upsala, is modelled and unchecked.' },
  { id: 'atlantic', fromLonDeg: -68.4845, iana: 'America/Moncton', label: 'AT', status: 'modelled',
    note: 'New Brunswick and Prince Edward Island. The road network data of New Brunswick begins at this longitude on the highway; Quebec, west of it, keeps Eastern time.' },
];

export function timeZoneAt(lonDeg: number): RouteTimeZone {
  if (!Number.isFinite(lonDeg)) return ROUTE_TIME_ZONES[0]!;
  let zone = ROUTE_TIME_ZONES[0]!;
  for (const candidate of ROUTE_TIME_ZONES) if (lonDeg >= candidate.fromLonDeg) zone = candidate;
  return zone;
}

const offsetFormatters = new Map<string, Intl.DateTimeFormat>();
/** Offset in minutes from the platform time-zone database (negative west of UTC). */
export function platformOffsetMinutes(iana: string, utcMs: number): number {
  let formatter = offsetFormatters.get(iana);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone: iana, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    offsetFormatters.set(iana, formatter);
  }
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(new Date(utcMs))) if (part.type !== 'literal') parts[part.type] = Number(part.value);
  const asUtc = Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour! % 24, parts.minute!, parts.second!);
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}

export function offsetMinutesAt(zone: RouteTimeZone, utcMs: number): number {
  if (zone.fixed && utcMs >= zone.fixed.fromUtcMs) return zone.fixed.offsetMinutes;
  return platformOffsetMinutes(zone.iana, utcMs);
}

export interface LocalClock { readonly text: string; readonly label: string; readonly offsetMinutes: number; readonly zone: RouteTimeZone }

/** 24-hour local time and zone label at a longitude, e.g. { text: '11:00', label: 'PT' }. */
export function localClock(utcMs: number, lonDeg: number): LocalClock {
  const zone = timeZoneAt(lonDeg), offsetMinutes = offsetMinutesAt(zone, utcMs);
  const local = new Date(utcMs + offsetMinutes * 60000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return { text: `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`, label: zone.label, offsetMinutes, zone };
}
