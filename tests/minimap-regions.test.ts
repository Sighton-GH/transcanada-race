import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { manitobaMunicipality } from '../scripts/minimap.mjs';
import { RACE_LEGS, RACE_SECTIONS, raceFinish } from '../src/race/legs';
import { HIGHWAY_1_MAP, HIGHWAY_1_MAP_ATTRIBUTION, HIGHWAY_1_MAP_REGIONS, HIGHWAY_1_OVERVIEW } from '../src/ui/generated/highway-1-map';
import { Minimap, type MinimapCanvas, type MinimapZoom } from '../src/ui/minimap';
import { loadMinimapData, MinimapData, PlaceTracker, type MapAssetDescriptor } from '../src/ui/minimap-data';
import { MapRegions, regionAt } from '../src/ui/minimap-regions';

const worlds = new Map((JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8')).legs as { id: string; world: string }[]).map(leg => [leg.id, leg.world]));
interface RoadPoint { lon: number; lat: number; chainage: number }
/** The whole race road, a point every 60 m or so. */
const road: RoadPoint[] = [];
RACE_SECTIONS.forEach((section, i) => {
  const world = worlds.get(section.leg.id)!, manifest = JSON.parse(readFileSync(`${world}/route-manifest.json`, 'utf8')), end = RACE_SECTIONS[i + 1]?.startM ?? Infinity; let last = -Infinity;
  for (const p of JSON.parse(readFileSync(`${world}/${manifest.route.url.slice('/world/'.length)}`, 'utf8')).points as RoadPoint[]) {
    const chainage = section.offsetM + p.chainage; if (chainage >= end || chainage - last < 60) continue; last = chainage;
    road.push({ lon: p.lon, lat: p.lat, chainage });
  }
});
const parsed = new Map<string, MinimapData>();
const read = (map: MapAssetDescriptor) => parsed.get(map.url) ?? parsed.set(map.url, new MinimapData(JSON.parse(readFileSync('public' + map.url, 'utf8')))).get(map.url)!;
const pointAt = (m: number) => { let lo = 0, hi = road.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (road[mid]!.chainage < m) lo = mid + 1; else hi = mid; } return road[lo]!; };
const REGIONS = HIGHWAY_1_MAP_REGIONS;

/** A canvas that counts what is drawn and keeps the text. */
function fakeCanvas() {
  const text: string[] = [], count = { strokes: 0, points: 0 };
  const ctx = new Proxy({ measureText: (s: string) => ({ width: s.length * 5 }), fillText: (s: string) => { text.push(s); }, stroke: (path?: { n: number }) => { count.strokes++; count.points += path?.n ?? 0; } } as Record<string, unknown>, {
    get: (target, key) => key in target ? target[key as string] : () => undefined, set: () => true,
  });
  const canvas: MinimapCanvas = { width: 380, height: 380, getContext: () => ctx as unknown as CanvasRenderingContext2D };
  const path = () => { const p = { n: 0, moveTo() { p.n++; }, lineTo() { p.n++; }, closePath() {} }; return p as unknown as Path2D; };
  return { canvas, text, path, count };
}

describe('corner map regions', () => {
  it('load through the page\'s own loader', async () => {
    // Read straight from disk, the files looked fine while the loader refused every one of them: they are not under /world/.
    const served = (async (url: string) => new Response(new Uint8Array(readFileSync('public' + url)))) as typeof fetch;
    for (const map of [...REGIONS.map(r => r.map), HIGHWAY_1_OVERVIEW]) expect((await loadMinimapData(map, served)).places.length, map.url).toBe(map.counts.places);
    await expect(loadMinimapData({ ...HIGHWAY_1_OVERVIEW, url: '/map/../world/route-manifest.json' }, served)).rejects.toThrow(/descriptor/);
    await expect(loadMinimapData({ ...HIGHWAY_1_OVERVIEW, url: HIGHWAY_1_OVERVIEW.url.replace('/map/', '/world/') }, served)).rejects.toThrow(/descriptor/);
  });
  it('cover the whole race road, one region at a time from west to east, in files under 2 MiB', () => {
    expect(REGIONS[0]!.map).toBe(HIGHWAY_1_MAP);
    for (const map of [...REGIONS.map(r => r.map), HIGHWAY_1_OVERVIEW]) { expect(map.bytes, map.url).toBeLessThan(2 * 1024 * 1024); expect(readFileSync('public' + map.url).length).toBe(map.bytes); }
    let region = 0;
    for (const p of road) {
      const at = regionAt(REGIONS, p.lon); expect(at === region || at === region + 1, `km ${p.chainage / 1000}`).toBe(true); region = at;
      const data = read(REGIONS[at]!.map), x = data.plane.x(p.lon), y = data.plane.y(p.lat);
      // Off the edge of a region's plane nothing would be drawn: half a plane is at most some 700 km.
      if (Math.abs(x) > 700_000 || Math.abs(y) > 400_000) throw new Error(`km ${p.chainage / 1000} is outside its region`);
    }
    expect(region).toBe(REGIONS.length - 1);
  }, 120_000);

  it('name the highway and the checkpoints of every section, and the cities', () => {
    for (const section of RACE_SECTIONS) {
      const mid = pointAt((section.startM + section.endM) / 2), data = read(REGIONS[regionAt(REGIONS, mid.lon)]!.map);
      let near = Infinity; const x = data.plane.x(mid.lon), y = data.plane.y(mid.lat);
      for (const cell of data.cells.values()) for (const roads of cell.byClass) for (const r of roads) for (let i = 0; i < r.xy.length; i += 2) near = Math.min(near, Math.hypot(r.xy[i]! - x, r.xy[i + 1]! - y));
      // Straight stretches keep points only at their ends.
      expect(near, section.leg.id).toBeLessThan(20_000);
    }
    const names = REGIONS.map(r => { const data = read(r.map); return new Set([...data.places.map(p => p.name), ...data.areas.map(a => a.name)]); });
    for (const leg of RACE_LEGS.slice(7)) for (const place of (leg.places as readonly { name: string; offsetM?: number; chainageM: number }[])) {
      if (place.offsetM === undefined) continue; // structures on the road, not places on a map
      const section = RACE_SECTIONS.find(s => s.leg === leg)!, at = regionAt(REGIONS, pointAt(section.offsetM + place.chainageM).lon);
      const plain = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').toLowerCase();
      expect([...names[at]!].some(name => plain(name) === plain(place.name)), `${leg.id}: ${place.name}`).toBe(true);
    }
    for (const [name, lon] of [['Calgary', -114.1], ['Medicine Hat', -110.7], ['Regina', -104.6], ['Brandon', -99.95], ['Winnipeg', -97.1], ['Thunder Bay', -89.2], ['North Bay', -79.5], ['Ottawa', -75.7], ['Montréal', -73.6], ['Québec', -71.2], ['Fredericton', -66.6], ['Moncton', -64.8]] as const) expect(names[regionAt(REGIONS, lon)]!.has(name), name).toBe(true);
    // Former cities at their successor's address are not on it.
    for (const old of ['Fort William', 'The Lakehead', 'Pierrefonds', 'Eastview', 'Sainte-Rosalie']) expect(names.some(set => set.has(old)), old).toBe(false);
  }, 120_000);

  it('announce the municipalities of Manitoba, whose boundaries are in the data, in road order', () => {
    const at = REGIONS.findIndex(r => r.map.url.includes('manitoba')), data = read(REGIONS[at]!.map), tracker = new PlaceTracker(), seen: string[] = []; let t = 0;
    for (const p of road) if (regionAt(REGIONS, p.lon) === at) { t += 2.2; const area = tracker.update(data, data.plane.x(p.lon), data.plane.y(p.lat), t); if (area) seen.push(area.name); }
    const order = ['Virden', 'Portage la Prairie', 'Headingley', 'Winnipeg', 'Springfield', 'Taché', 'Reynolds'];
    expect(seen.filter((name, i) => order.includes(name) && seen.indexOf(name) === i)).toEqual(order);
    expect(manitobaMunicipality('RM OF ST. FRANCOIS XAVIER')).toEqual({ official: 'Rural Municipality of St. François Xavier', name: 'St. François Xavier', kind: 'Rural Municipality' });
    expect(manitobaMunicipality('CITY OF PORTAGE LA PRAIRIE')).toEqual({ official: 'City of Portage la Prairie', name: 'Portage la Prairie', kind: 'City' });
    expect(manitobaMunicipality('PRAIRIE VIEW MUNICIPALITY').name).toBe('Prairie View');
  });

  it('are loaded near the car only, ahead of it, and let go behind it', async () => {
    const asked: string[] = [], regions = new MapRegions(REGIONS, map => { asked.push(map.url); return Promise.resolve(read(map)); });
    let most = 0, previous: MinimapData | null = null; const shown: MinimapData[] = [];
    for (let i = 0; i < road.length; i += 40) {
      const p = road[i]!, data = regions.at(p.lon, i); await Promise.resolve();
      if (i > 40) expect(data, `km ${p.chainage / 1000}`).not.toBeNull();
      // Loaded before it was needed: the car's own region is on show as soon as the car is in it.
      if (i > 40) expect(data).toBe(read(REGIONS[regionAt(REGIONS, p.lon)]!.map));
      most = Math.max(most, regions.heldRegions.length); if (data && data !== previous) shown.push(previous = data);
    }
    expect(most).toBeLessThanOrEqual(2); expect(shown).toHaveLength(REGIONS.length); expect(asked).toEqual(REGIONS.map(r => r.map.url));
  });

  it('keep the last map on show while the next one is late, and ask again for one that failed', async () => {
    let fail = true; const asked: string[] = [];
    const regions = new MapRegions(REGIONS, map => { asked.push(map.url); return map === REGIONS[1]!.map && fail ? Promise.reject(new Error('offline')) : Promise.resolve(read(map)); });
    const flush = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };
    regions.at(-116, 0); await flush(); expect(regions.at(-116, 1)).toBe(read(REGIONS[0]!.map));
    regions.at(-115, 2); await flush(); expect(regions.at(-114, 1000)).toBe(read(REGIONS[0]!.map));
    expect(asked).toHaveLength(2);
    fail = false; regions.at(-114, 40_000); await flush();
    expect(asked).toHaveLength(3); expect(regions.at(-114, 40_001)).toBe(read(REGIONS[1]!.map));
  });

  it('credits every source it draws', () => {
    const all = HIGHWAY_1_MAP_ATTRIBUTION.join(' ');
    for (const map of [...REGIONS.map(r => r.map), HIGHWAY_1_OVERVIEW]) for (const line of map.attribution) expect(HIGHWAY_1_MAP_ATTRIBUTION).toContain(line);
    for (const source of ['British Columbia', 'Alberta', 'Saskatchewan', 'Manitoba', 'Ontario', 'Quebec', 'New Brunswick', 'Prince Edward Island', 'Canadian Geographical Names Database', 'OpenMB']) expect(all).toContain(source);
  });
});

describe('corner map across the country', () => {
  const finishM = raceFinish().chainageM;
  function drawn(m: number, zoom: MinimapZoom) {
    const p = pointAt(m), fake = fakeCanvas(), map = new Minimap(fake.canvas, { path: fake.path });
    map.setData(read(REGIONS[regionAt(REGIONS, p.lon)]!.map)); map.setRoute(road, finishM); map.setOverview(read(HIGHWAY_1_OVERVIEW));
    map.draw({ lon: p.lon, lat: p.lat, heading: 1, speedMps: 30, progressM: m, markers: [], zoom, dt: 0 }, 2, map.areaAt(p.lon, p.lat));
    return fake;
  }
  it('names the cities beside the road from Calgary to Moncton', () => {
    for (const [m, name] of [[1_062_000, 'CALGARY'], [1_579_000, 'SWIFT CURRENT'], [2_400_000, 'WINNIPEG'], [3_084_000, 'THUNDER BAY'], [4_196_000, 'NORTH BAY'], [4_550_000, 'OTTAWA'], [4_730_000, 'MONTRÉAL'], [5_727_000, 'MONCTON']] as const) expect(drawn(m, 'area').text, name).toContain(name);
  }, 60_000);
  it('shows the whole route wherever the car is, in a bounded number of strokes', () => {
    for (const m of [1000, 2_400_000, 4_735_000, 5_840_000]) {
      const stage = drawn(m, 'stage');
      expect(stage.text).toEqual(expect.arrayContaining(['VANCOUVER', 'WINNIPEG', 'MONTRÉAL', 'MONCTON', '1000 km']));
      expect(stage.count.points).toBeLessThan(12_000);
    }
  }, 60_000);
  it('draws the same amount near the car however long the road is', () => {
    const strokes = [31_000, 1_840_000, 3_825_000, 5_170_000, 5_835_000].map(m => drawn(m, 'near').count);
    for (const count of strokes) { expect(count.strokes).toBeLessThan(200); expect(count.points).toBeLessThan(60_000); }
    // The road itself is as fine as it was when it ended at Banff: a point at least every 240 m or so.
    const { canvas, path } = fakeCanvas(), map = new Minimap(canvas, { path }); map.setRoute(road, finishM);
    const route = (map as unknown as { region: { route: { chainage: Float64Array } } }).region.route.chainage;
    let widest = 0; for (let i = 1; i < route.length; i++) widest = Math.max(widest, route[i]! - route[i - 1]!);
    expect(widest).toBeLessThan(600); expect(route.length).toBeLessThan(30_000);
  }, 60_000);
});
