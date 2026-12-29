import type { Atlas, Design, Station, XY } from './types.ts';
import { unproject } from './projection.ts';
import { clamp, dist, index } from './geometry.ts';
export function projection(m: Atlas, d: Design) {
  const mid = d.stations[Math.floor(d.stations.length / 2)], f = m.meta.frame;
  const origin = { lat: m.meta.choices?.sunLatitude ?? f.sunLatitude ?? 15, lon: 0 };
  if (f.lat != null && f.lon != null) {
    origin.lat = f.lat;
    origin.lon = f.lon;
  }
  return ([x, y]: XY, height = 0) => unproject(x - (f.lon == null ? mid.e : 0), y - (f.lat == null ? mid.n : 0), origin, height);
}
export function legs(m: Atlas, d: Design, root: string) {
  const geo = projection(m, d), rows = d.stations, parts: Station[][] = [];
  const count = Math.ceil((rows.length - 1) / 16000);
  for (let i = 0; i < count; i++)
    parts.push(rows.slice(Math.floor(i * (rows.length - 1) / count), Math.floor((i + 1) * (rows.length - 1) / count) + 1));
  const mid = rows[Math.floor(rows.length / 2)], title = m.meta.title ?? m.meta.id ?? 'Road';
  const places = m.features.filter(f => f.layer === 'places' && f.p.name);
  const near = index(places, f => [f.path[0]], 1000);
  const closest = new Map<string, {
    i: number;
    s: number;
    distance: number;
    name: string;
  }>();
  for (const [i, a] of parts.entries())
    for (const q of a) {
      const p: XY = [q.e, q.n];
      for (const f of near([p], 2500)) {
        const distance = dist(p, f.path[0]);
        if (distance < 2500 && distance < (closest.get(f.id)?.distance ?? Infinity))
          closest.set(f.id, { i, s: q.s, distance, name: f.p.name });
      }
    }
  const spec = {
    schema: 'tcr-race-legs/1', checked: m.meta.made ?? '2026-12', note: 'Modelled from map', licences: m.meta.licences ?? ['Original map'],
    frameOrigin: { ...geo([mid.e, mid.n]), note: 'Road midpoint' }, survey: root + '/survey.json',
    generator: {
      inventory: root + '/inventory.json', routeId: 'map-joined', mainRefs: [String(d.roadId)], mainClasses: ['primary'], regions: ['valley'], regionEndsKm: [] as number[], roads: root + '/roads.json.gz', extract: root + '/land.json', mappedCells: root + '/cells.json.gz', waterLevels: root + '/water.json'
    },
    legs: parts.map((a, i) => {
      const id = 'part-' + (i + 1), end = a.at(-1)!, finish = a.slice().reverse().find(q => q.s <= end.s - 160) ?? a[0], dx = end.e - a[0].e, dy = end.n - a[0].n;
      const along = [...closest.values()].filter(p => p.i === i).sort((u, v) => u.s - v.s);
      const from = along.find(p => p.s < a[0].s + 1000)?.name ?? m.meta.build[0].fromName ?? 'Point ' + i;
      const to = along.find(p => p.s > finish.s - 1000)?.name ?? m.meta.build[0].toName ?? 'Point ' + (i + 1);
      const markers = along.filter(p => p.s > a[0].s + 1010 && p.s < finish.s - 1010).filter((p, j, list) => !j || p.s - list[j - 1].s > 25);
      const checkpoints = markers.map(({ name, s }, j) => {
        const q = a.find(v => v.s === s)!;
        return {
          id: 'place-' + i + '-' + j, name, area: title, status: 'modelled', evidence: 'Nearest approach to mapped place', geo: geo([q.e, q.n], q.z)
        };
      });
      return {
        id, routeId: 'mapped-' + id, title, from, to, region: title, world: root + '/' + id + '/world', servedAt: i ? '/world/legs/' + id + '/' : '/world/',
        heading: Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 'east' : 'west' : dy > 0 ? 'north' : 'south', road: 'two-way', roadSpeedKmh: clamp(a[0].speedKmh, 50, 120), gridM: 12, places: checkpoints,
        next: i + 1 < count ? 'part-' + (i + 2) : undefined, finish: {
          kind: 'line', name: to, detail: 'End of section', status: 'modelled', evidence: 'Map run-out', geo: geo([finish.e, finish.n], finish.z)
        }
      };
    })
  };
  return { spec, parts, geo };
}
export type Plan = ReturnType<typeof legs>;
