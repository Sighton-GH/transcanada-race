/* global structuredClone */
/**
 * The road as the game lays it. The packages keep their first line and their stations; the mapped line is laid over
 * them when a package loads (easeCorridor in src/world/route.ts). A script that places something on the map beside the
 * road has to work with that line, or it lands beside the old one, up to 186 m along and 286 m across from it.
 */
import { alignments } from '../../src/world/generated/alignments.ts';
import { canyon } from '../../src/world/generated/canyon.ts';
import { RouteLine, RouteProjector } from '../osm/roadside-common.mjs';
import { build } from 'esbuild';

// The first leg is smoothed before its line moves, and moves in height too: by the game's own code.
const bundled = await build({ entryPoints: ['src/world/route.ts'], bundle: true, write: false, format: 'esm', platform: 'node', target: 'node24' });
const { prepareHopeCorridor } = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
const HOPE_ROUTE = 'nrn-bc-hope-offline-v1';

const CANYON_ROUTE = 'hwy1-golden-banff-dev-v1';

/** A package's route with the mapped line in place of its own, at the same stations. The route given is left alone. */
export function correctedRoute(route) {
  if (route.id === HOPE_ROUTE) { const moved = globalThis.structuredClone(route); prepareHopeCorridor(moved); return moved; }
  const points = route.points.map(p => ({ ...p }));
  if (route.id === CANYON_ROUTE) for (let i = 1; i < canyon.length - 1; i++) {
    const [lat, lon, , , , bridge] = canyon[i];
    Object.assign(points[i], { lat: lat / 1e7, lon: lon / 1e7, structure: bridge ? 'bridge' : 'road' });
  }
  for (const patch of alignments[route.id] ?? []) patch.rows.forEach(([lat, lon, , structure], i) => {
    const p = points[patch.first + i];
    p.lat += lat / 1e7; p.lon += lon / 1e7; p.structure = structure === 1 ? 'bridge' : structure === 2 ? 'tunnel' : 'road';
  });
  return { ...route, points };
}

/** Where a place that was found by its station on the package's own line lies on the mapped line. */
export function restation(route) {
  // From Vancouver to Hope every station stays beside its old place, and the exits were measured on the moved line.
  if (route.id === HOPE_ROUTE) return station => station;
  const changed = [...(alignments[route.id] ?? []).map(p => [p.from, p.to]), ...(route.id === CANYON_ROUTE ? [[0, route.points[canyon.length - 1].chainage]] : [])];
  const old = new RouteLine(route), line = new RouteProjector(new RouteLine(correctedRoute(route)), 10);
  return station => {
    if (!changed.some(([from, to]) => station > from && station < to)) return station;
    const at = old.at(station), hit = line.project(at.lon, at.lat);
    if (!hit || Math.abs(hit.chainage - station) > 400) throw new Error(`No place on the mapped line for station ${station} of ${route.id}`);
    return hit.chainage;
  };
}
