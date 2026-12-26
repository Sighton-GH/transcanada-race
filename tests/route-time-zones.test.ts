import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RACE_LEGS } from '../src/race/legs';
import { BC_PERMANENT_PACIFIC_FROM_UTC_MS, ROUTE_TIME_ZONES, localClock, offsetMinutesAt, platformOffsetMinutes, timeZoneAt } from '../src/world/time-zones';

const HORSESHOE_BAY_LON = -123.272, HOPE_LON = -121.446;

describe('route time zones (D12, G13)', () => {
  it('keeps the whole Horseshoe Bay to Hope route on British Columbia Pacific time', () => {
    for (const lon of [HORSESHOE_BAY_LON, -122.5, HOPE_LON]) expect(timeZoneAt(lon).id).toBe('bc-pacific');
    expect(timeZoneAt(Number.NaN).id).toBe('bc-pacific');
  });

  it('applies the 2026 permanent UTC-7 Pacific time even where the browser database is older', () => {
    const winter = Date.UTC(2026, 11, 15, 18); // the game's winter start
    expect(localClock(winter, HORSESHOE_BAY_LON)).toMatchObject({ text: '11:00', label: 'PT', offsetMinutes: -420 });
    const summer = Date.UTC(2026, 6, 15, 18);
    expect(localClock(summer, HOPE_LON).text).toBe('11:00');
  });

  it('uses the platform daylight-saving rules before the 2026 law', () => {
    const pacific = timeZoneAt(HOPE_LON);
    expect(offsetMinutesAt(pacific, Date.UTC(2025, 11, 15, 18))).toBe(-480);
    expect(offsetMinutesAt(pacific, Date.UTC(2025, 6, 15, 18))).toBe(-420);
    expect(offsetMinutesAt(pacific, BC_PERMANENT_PACIFIC_FROM_UTC_MS - 1)).toBe(-480);
    expect(offsetMinutesAt(pacific, BC_PERMANENT_PACIFIC_FROM_UTC_MS)).toBe(-420);
  });

  it('reads platform offsets for the modelled zones further east', () => {
    expect(platformOffsetMinutes('America/Regina', Date.UTC(2026, 6, 1, 12))).toBe(-360);
    expect(platformOffsetMinutes('America/Regina', Date.UTC(2026, 0, 1, 12))).toBe(-360);
    expect(localClock(Date.UTC(2026, 0, 1, 12), -114.07).label).toBe('MT'); // Calgary
    expect(localClock(Date.UTC(2026, 0, 1, 12), -63.13).label).toBe('AT'); // Charlottetown
  });

  it('changes the clock at the provincial borders the road crosses', () => {
    // The race's own places, by the province their section runs through.
    const spec = JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8')) as { legs: { id: string; places: { name: string; geo?: { lon: number } }[] }[] };
    const labels = new Map<string, Set<string>>(); let checked = 0;
    for (const { id, places } of spec.legs) for (const { name, geo } of places) {
      if (!geo) continue;
      const region = RACE_LEGS.find(leg => leg.id === id)!.region, label = timeZoneAt(geo.lon).label;
      const province = /british columbia/i.test(region) ? 'BC' : /alberta/i.test(region) ? 'AB' : /saskatchewan/i.test(region) ? 'SK' : /manitoba/i.test(region) ? 'MB' : /ontario/i.test(region) ? 'ON' : /quebec/i.test(region) ? 'QC' : /new brunswick/i.test(region) ? 'NB' : 'Rockies';
      (labels.get(province) ?? labels.set(province, new Set()).get(province)!).add(label); checked++;
      if (/^(Kenora|Keewatin|Vermilion Bay|Wabigoon|English River)$/.test(name)) expect(label, name).toBe('CT');
      if (/^(Savanne|Raith|Kakabeka Falls|Nipigon|Mattawa)$/.test(name)) expect(label, name).toBe('ET');
    }
    expect(checked).toBeGreaterThan(150);
    expect([...labels.get('AB')!]).toEqual(['MT']); expect([...labels.get('SK')!]).toEqual(['CT']); expect([...labels.get('MB')!]).toEqual(['CT']);
    expect([...labels.get('ON')!]).toEqual(['CT', 'ET']); expect([...labels.get('QC')!]).toEqual(['ET']); expect([...labels.get('NB')!]).toEqual(['AT']);
    // Saskatchewan does not change its clocks, so in summer it keeps Alberta's time and in winter Manitoba's.
    const july = Date.UTC(2026, 6, 15, 18), january = Date.UTC(2027, 0, 15, 18), at = (lon: number, utc: number) => localClock(utc, lon).offsetMinutes;
    expect(at(-109, july)).toBe(at(-111, july)); expect(at(-109, january)).toBe(at(-101, january)); expect(at(-101, july) - at(-109, july)).toBe(60);
  });

  it('keeps the table ordered, labelled and honest about what is sourced', () => {
    for (let i = 1; i < ROUTE_TIME_ZONES.length; i++) expect(ROUTE_TIME_ZONES[i]!.fromLonDeg).toBeGreaterThan(ROUTE_TIME_ZONES[i - 1]!.fromLonDeg);
    for (const zone of ROUTE_TIME_ZONES) {
      expect(['PT', 'MT', 'CT', 'ET', 'AT']).toContain(zone.label);
      expect(zone.note.length).toBeGreaterThan(20);
      expect(() => new Intl.DateTimeFormat('en-US', { timeZone: zone.iana })).not.toThrow();
    }
    expect(ROUTE_TIME_ZONES.filter(zone => zone.status === 'sourced').map(zone => zone.id)).toEqual(['bc-pacific']);
  });
});
