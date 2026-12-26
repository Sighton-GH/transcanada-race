import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { run, municipalityName, simplify, encode, chain, labelPoint } from '../scripts/minimap.mjs';
import { MinimapData, PlaceTracker, areaKindLabel, insideRings } from '../src/ui/minimap-data';
import { Minimap, nearViewRadiusM, niceDistance, type MinimapCanvas } from '../src/ui/minimap';
import { HIGHWAY_1_MAP } from '../src/ui/generated/highway-1-map';

const data = new MinimapData(JSON.parse(readFileSync('public' + HIGHWAY_1_MAP.url, 'utf8')));
function legRoute(world: string): { lon: number; lat: number; chainage: number }[] {
  const manifest = JSON.parse(readFileSync(`${world}/route-manifest.json`, 'utf8'));
  return JSON.parse(readFileSync(`${world}/${manifest.route.url.slice('/world/'.length)}`, 'utf8')).points;
}
const at = (lon: number, lat: number) => data.areaAt(data.plane.x(lon), data.plane.y(lat));

describe('corner map data', () => {
  it('is built from the checked-in sources and is current', () => {
    expect(() => run('check')).not.toThrow();
    // The file of the road to Banff is the one it was first packaged with.
    expect(HIGHWAY_1_MAP.sha256).toBe('8188bf425ae2a02d661f4339c7fb449c72c9d380c4ee486a74e1ff14a9c50ce6');
    expect(HIGHWAY_1_MAP.url).toMatch(/^\/map\/highway-1-map-[0-9a-f]{16}\.json$/);
    expect(HIGHWAY_1_MAP.bytes).toBeLessThan(2 * 1024 * 1024);
    expect(HIGHWAY_1_MAP.attribution.join(' ')).toMatch(/National Road Network/);
  }, 60_000);

  it('names the municipality around a point from its official boundary', () => {
    expect(at(-122.97, 49.247)?.name).toBe('Burnaby');
    expect(at(-122.31, 49.05)?.official).toBe('City of Abbotsford');
    expect(at(-121.44, 49.38)?.name).toBe('Hope');
    expect(at(-114.07, 51.05)?.name).toBe('Calgary');
    // Fraser Canyon between Yale and Boston Bar: no municipality.
    expect(at(-121.43, 49.75)).toBeNull();
    const langley = data.areas.filter(a => a.name === 'Langley').map(a => a.kind).sort();
    expect(langley).toEqual(['City', 'Township']);
  });

  it('announces each municipality along Highway 1 to Hope once, in road order', () => {
    const tracker = new PlaceTracker(), seen: string[] = [];
    // About 100 km/h: one sample every 28 m, one per second of race time.
    const points = legRoute('assets/geodata/hope-drive/world');
    let next = 0, t = 0;
    for (const p of points) {
      if (p.chainage < next) continue; next = p.chainage + 28; t += 1;
      const area = tracker.update(data, data.plane.x(p.lon), data.plane.y(p.lat), t);
      if (area) seen.push(area.name);
    }
    const order = ['Vancouver', 'Burnaby', 'Coquitlam', 'Surrey', 'Langley', 'Abbotsford', 'Chilliwack', 'Hope'];
    expect(seen.filter(n => order.includes(n))).toEqual(order);
    expect(seen).not.toContain('West Vancouver'); // the start is the first fix, not an entry
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.filter(n => n === 'North Vancouver')).toHaveLength(1); // City and District interleave
  });

  it('waits for the car to settle, ignores jumps and does not repeat a recent sign', () => {
    const burnaby = [data.plane.x(-122.97), data.plane.y(49.247)] as const, vancouver = [data.plane.x(-123.03), data.plane.y(49.26)] as const;
    expect(at(-123.03, 49.26)?.name).toBe('Vancouver');
    const tracker = new PlaceTracker(1, 120, 10_000);
    expect(tracker.update(data, ...vancouver, 0)).toBeNull();
    expect(tracker.update(data, ...burnaby, 0.5)).toBeNull();
    expect(tracker.update(data, ...burnaby, 1.0)).toBeNull();
    expect(tracker.update(data, ...burnaby, 1.6)?.name).toBe('Burnaby');
    // Back and forth across the boundary within two minutes: no second Burnaby sign.
    tracker.update(data, ...vancouver, 2); tracker.update(data, ...vancouver, 4);
    tracker.update(data, ...burnaby, 5); expect(tracker.update(data, ...burnaby, 7)).toBeNull();
    // A jump (restored checkpoint) only sets the place.
    const jumpy = new PlaceTracker();
    jumpy.update(data, ...vancouver, 0);
    expect(jumpy.update(data, data.plane.x(-122.31), data.plane.y(49.05), 1)).toBeNull();
    expect(jumpy.current?.name).toBe('Abbotsford');
  });

  it('names municipality kinds the way their signs do', () => {
    expect(municipalityName('The Corporation of the Township of Langley')).toEqual({ name: 'Langley', kind: 'Township' });
    expect(municipalityName('District Municipality of West Vancouver')).toEqual({ name: 'West Vancouver', kind: 'District Municipality' });
    expect(municipalityName('Bowen Island Municipality')).toEqual({ name: 'Bowen Island', kind: 'Municipality' });
    expect(municipalityName('Sun Peaks Mountain Resort Municipality')).toEqual({ name: 'Sun Peaks', kind: 'Mountain Resort Municipality' });
    expect(areaKindLabel({ kind: 'District Municipality' })).toBe('District');
  });

  it('simplifies, encodes and joins lines without losing their ends', () => {
    const line = [[-123, 49], [-122.99999, 49.000001], [-122.99, 49]] as [number, number][];
    expect(simplify(line, 5)).toEqual([line[0], line[2]]);
    expect(encode([[-123, 49], [-122.99, 49.01]])).toEqual([-12300000, 4900000, 1000, 1000]);
    const joined = chain([[[0, 0], [0.001, 0]], [[0.002, 0], [0.001, 0]], [[0.002, 0], [0.003, 0]]] as [number, number][][]);
    expect(joined).toHaveLength(1); expect(joined[0]).toHaveLength(4);
    const ring = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]] as [number, number][];
    const [lx, ly] = labelPoint([ring]);
    expect(insideRings([Float32Array.from(ring.flat())], lx, ly)).toBe(true);
  });
});

describe('corner map drawing', () => {
  /** A 2D context that accepts every call, recording the text drawn. */
  function fakeCanvas() {
    const text: string[] = [];
    const ctx = new Proxy({ measureText: (s: string) => ({ width: s.length * 5 }), fillText: (s: string) => { text.push(s); } } as Record<string, unknown>, {
      get: (target, key) => key in target ? target[key as string] : () => undefined, set: () => true,
    });
    const canvas: MinimapCanvas = { width: 380, height: 380, getContext: () => ctx as unknown as CanvasRenderingContext2D };
    const path = () => ({ moveTo() {}, lineTo() {}, closePath() {} }) as unknown as Path2D;
    return { canvas, text, path };
  }
  it('draws every zoom with the towns, the scale and the car even without map data', () => {
    const route = legRoute('assets/geodata/hope-drive/world');
    for (const zoom of ['near', 'area', 'stage'] as const) {
      const { canvas, text, path } = fakeCanvas(), map = new Minimap(canvas, { path });
      map.setData(data); map.setRoute(route, 171_274);
      const p = route.find(q => q.chainage >= 31_000)!;
      map.draw({ lon: p.lon, lat: p.lat, heading: 0.5, speedMps: 30, progressM: 31_000, markers: [{ lon: p.lon, lat: p.lat + 0.01, kind: 'police' }], zoom, dt: 0 }, 2, map.areaAt(p.lon, p.lat));
      expect(text).toContain('BURNABY');
      expect(text.some(t => / (m|km)$/.test(t))).toBe(true);
    }
    const bare = fakeCanvas(), map = new Minimap(bare.canvas, { path: bare.path });
    map.setRoute(route, null);
    expect(() => map.draw({ lon: route[0]!.lon, lat: route[0]!.lat, heading: 0, speedMps: 0, progressM: 0, markers: [], zoom: 'near', dt: 0 })).not.toThrow();
  });
  it('zooms out with speed and labels the scale in round distances', () => {
    expect(nearViewRadiusM(0)).toBeLessThan(nearViewRadiusM(50));
    expect(nearViewRadiusM(200)).toBe(4500);
    expect([niceDistance(730), niceDistance(1999), niceDistance(5400)]).toEqual([500, 1000, 5000]);
  });
});
