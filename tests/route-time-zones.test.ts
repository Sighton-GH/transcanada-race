import { describe, expect, it, vi } from 'vitest';
import { BC_PERMANENT_PACIFIC_FROM_UTC_MS, ROUTE_TIME_ZONES, RouteClockCache, localClock, offsetMinutesAt, platformOffsetMinutes, timeZoneAt } from '../src/world/time-zones';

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

  it('keeps Golden on UTC-6 after the cancelled November 2026 clock change', () => {
    const golden = -116.966;
    expect(timeZoneAt(golden).id).toBe('bc-southeast-mountain');
    expect(localClock(Date.UTC(2026, 0, 15, 18), golden)).toMatchObject({ text: '11:00', offsetMinutes: -420 });
    expect(localClock(Date.UTC(2026, 10, 1, 7, 59), golden).text).toBe('01:59');
    expect(localClock(Date.UTC(2026, 10, 1, 8), golden)).toMatchObject({ text: '02:00', offsetMinutes: -360 });
    // A pre-change device's time zone database still reports UTC-7 in winter.
    const oldDatabase = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockReturnValue([
      { type: 'year', value: '2027' }, { type: 'month', value: '1' }, { type: 'day', value: '15' },
      { type: 'hour', value: '11' }, { type: 'minute', value: '00' }, { type: 'second', value: '00' },
    ]);
    try {
      expect(localClock(Date.UTC(2027, 0, 15, 18), golden)).toMatchObject({ text: '12:00', offsetMinutes: -360 });
      expect(oldDatabase).not.toHaveBeenCalled();
    } finally { oldDatabase.mockRestore(); }
    // Glacier National Park remains in the existing Pacific time band.
    expect(localClock(Date.UTC(2027, 0, 15, 18), -117.5)).toMatchObject({ text: '11:00', offsetMinutes: -420 });
  });
  it('shows official Alberta Time after the November 2026 transition on old devices', () => {
    const calgary = -114.07;
    expect(localClock(Date.UTC(2026, 0, 15, 18), calgary)).toMatchObject({ text: '11:00', label: 'MT', offsetMinutes: -420 });
    expect(localClock(Date.UTC(2026, 10, 1, 7, 59), calgary)).toMatchObject({ text: '01:59', label: 'MT' });
    const oldDatabase = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockReturnValue([
      { type: 'year', value: '2027' }, { type: 'month', value: '1' }, { type: 'day', value: '15' },
      { type: 'hour', value: '11' }, { type: 'minute', value: '00' }, { type: 'second', value: '00' },
    ]);
    try {
      expect(localClock(Date.UTC(2027, 0, 15, 18), calgary)).toMatchObject({ text: '12:00', label: 'ABT', offsetMinutes: -360 });
      expect(oldDatabase).not.toHaveBeenCalled();
    } finally { oldDatabase.mockRestore(); }
    expect(localClock(Date.UTC(2026, 10, 1, 8), calgary)).toMatchObject({ text: '02:00', label: 'ABT', offsetMinutes: -360 });
    expect(localClock(Date.UTC(2027, 6, 15, 18), calgary)).toMatchObject({ text: '12:00', label: 'ABT', offsetMinutes: -360 });
  });
  it('reads platform offsets for the modelled zones further east', () => {
    expect(platformOffsetMinutes('America/Regina', Date.UTC(2026, 6, 1, 12))).toBe(-360);
    expect(platformOffsetMinutes('America/Regina', Date.UTC(2026, 0, 1, 12))).toBe(-360);
    expect(localClock(Date.UTC(2026, 0, 1, 12), -114.07).label).toBe('MT'); // Calgary
    expect(localClock(Date.UTC(2026, 0, 1, 12), -63.13).label).toBe('AT'); // Charlottetown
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


it('refreshes the cockpit clock across a time-zone border within the same UTC minute', () => {
  const cache = new RouteClockCache(), at = Date.UTC(2027, 0, 15, 18);
  const west = cache.read(at, -117.5);
  expect(west.text).toBe('11:00');
  expect(cache.read(at + 1000, -117.4)).toBe(west);
  const east = cache.read(at + 2000, -116.966);
  expect(east.text).toBe('12:00');
  expect(cache.read(at + 3000, -116.95)).toBe(east);
  expect(cache.read(at + 4000, -117.5).text).toBe('11:00');
  expect(cache.read(at - 60000, -116.966).text).toBe('11:59');
});
