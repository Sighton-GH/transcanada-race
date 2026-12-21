/**
 * Shared pieces of the OpenStreetMap roadside pipeline (docs/OSM-ROADSIDE.md):
 * the config file, the packaged route, a local metric projection and route-space geometry.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const DEFAULT_CONFIG = 'tools/osm/hope-highway-1-roadside.json';
export const CONFIG_SCHEMA = 'tcr-osm-roadside-config/1';
export const RAW_SCHEMA = 'tcr-osm-raw/1';
export const ASSET_SCHEMA = 'tcr-osm-roadside/1';

export function loadJson(path) { return JSON.parse(readFileSync(resolve(ROOT, path), 'utf8')); }

const M_PER_DEG_LAT = 111_132.954;
/** Metres per degree of longitude and latitude near a latitude (spherical approximation, fine at 1 km). */
export function metresPerDegree(lat) {
  return { lon: (Math.PI / 180) * 6_378_137 * Math.cos(lat * Math.PI / 180), lat: M_PER_DEG_LAT - 559.822 * Math.cos(2 * lat * Math.PI / 180) };
}

/**
 * Route stations every `stepM` metres: position, east-north heading and the right-hand normal,
 * as lon/lat plus local metres per degree. Heading follows the game's convention
 * (atan2(dEast, dNorth)); right is east when travelling north.
 */
export class RouteLine {
  constructor(route) {
    this.points = route.points;
    this.length = route.points.at(-1).chainage;
    this.id = route.id;
  }
  /** Lon/lat, width and heading at a chainage. */
  at(chainage) {
    const pts = this.points, s = Math.max(0, Math.min(chainage, this.length));
    let lo = 0, hi = pts.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid].chainage <= s) lo = mid; else hi = mid; }
    const a = pts[lo], b = pts[hi], t = (s - a.chainage) / Math.max(1e-9, b.chainage - a.chainage);
    const lat = a.lat + (b.lat - a.lat) * t, lon = a.lon + (b.lon - a.lon) * t, k = metresPerDegree(lat);
    const de = (b.lon - a.lon) * k.lon, dn = (b.lat - a.lat) * k.lat, heading = Math.atan2(de, dn);
    return { chainage: s, lat, lon, width: a.width + (b.width - a.width) * t, structure: a.structure ?? 'road', heading, k };
  }
  /** Lon/lat of a point `lateralM` to the right (negative: left) of the centreline at `chainage`. */
  offset(chainage, lateralM) {
    const p = this.at(chainage);
    const east = Math.cos(p.heading) * lateralM, north = -Math.sin(p.heading) * lateralM;
    return { lon: p.lon + east / p.k.lon, lat: p.lat + north / p.k.lat };
  }
  /** Lon/lat polyline of the centreline from..to, one vertex every stepM. */
  polyline(fromM, toM, stepM) {
    const out = [];
    for (let s = fromM; s < toM; s += stepM) out.push(this.at(s));
    out.push(this.at(toM));
    return out;
  }
}

/**
 * A coarse index of route segments for projecting lon/lat points to (chainage, lateral).
 * Works in a single equirectangular plane per query (about 1 m error over 2 km).
 */
export class RouteProjector {
  constructor(line, stepM = 20) {
    this.line = line;
    this.stations = line.polyline(0, line.length, stepM);
    this.cell = 0.01;
    this.grid = new Map();
    for (let i = 1; i < this.stations.length; i++) {
      const a = this.stations[i - 1], b = this.stations[i];
      const x0 = Math.floor(Math.min(a.lon, b.lon) / this.cell), x1 = Math.floor(Math.max(a.lon, b.lon) / this.cell);
      const y0 = Math.floor(Math.min(a.lat, b.lat) / this.cell), y1 = Math.floor(Math.max(a.lat, b.lat) / this.cell);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const key = `${x},${y}`; let list = this.grid.get(key); if (!list) this.grid.set(key, list = []); list.push(i);
      }
    }
  }
  /** Nearest centreline point to lon/lat within about 1 km, or null. */
  project(lon, lat) {
    const gx = Math.floor(lon / this.cell), gy = Math.floor(lat / this.cell), seen = new Set();
    let best = null;
    const k = metresPerDegree(lat);
    for (let x = gx - 1; x <= gx + 1; x++) for (let y = gy - 1; y <= gy + 1; y++) for (const i of this.grid.get(`${x},${y}`) ?? []) {
      if (seen.has(i)) continue; seen.add(i);
      const a = this.stations[i - 1], b = this.stations[i];
      const ax = (a.lon - lon) * k.lon, ay = (a.lat - lat) * k.lat, bx = (b.lon - lon) * k.lon, by = (b.lat - lat) * k.lat;
      const dx = bx - ax, dy = by - ay, d2 = dx * dx + dy * dy;
      const t = d2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / d2)) : 0;
      const qx = ax + dx * t, qy = ay + dy * t, distance = Math.hypot(qx, qy);
      if (!best || distance < best.distance) {
        // Lateral is positive to the right of travel: cross product of travel with (point - foot).
        const lateral = ((0 - qx) * dy - (0 - qy) * dx) / Math.sqrt(d2 || 1);
        best = { chainage: a.chainage + (b.chainage - a.chainage) * t, lateral, distance };
      }
    }
    return best;
  }
}

/** Ray-casting point-in-polygon over a set of segments (even-odd; holes and multipolygons work without ring assembly). */
export function insideSegments(lon, lat, segments) {
  let inside = false;
  for (let i = 0; i < segments.length; i += 4) {
    const x1 = segments[i], y1 = segments[i + 1], x2 = segments[i + 2], y2 = segments[i + 3];
    if ((y1 > lat) !== (y2 > lat) && lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

const GRS80 = { a: 6378137, f: 1 / 298.257222101 }, WGS84 = { a: 6378137, f: 1 / 298.257223563 };
const ARCSEC = Math.PI / 180 / 3600;
/**
 * PROJ's "NAD83(CSRS) to WGS 84 (2)" (EPSG:1946, stated accuracy 1 m), the operation the road
 * export uses: GRS80 geocentric, Helmert in the coordinate-frame convention
 * (x -0.991, y 1.9072, z 0.5129 m; rx -0.0257899075194932, ry -0.0096500989602704,
 * rz -0.0116599432323421 arc seconds; no scale), back to WGS 84. Horizontal only (height 0),
 * as PROJ's 2D pipeline. Matches pyproj to well under a millimetre (tests/osm-roadside.test.ts).
 */
export function nad83csrsToWgs84(lon, lat) {
  const toCart = (e, lonR, latR) => {
    const e2 = e.f * (2 - e.f), n = e.a / Math.sqrt(1 - e2 * Math.sin(latR) ** 2);
    return [n * Math.cos(latR) * Math.cos(lonR), n * Math.cos(latR) * Math.sin(lonR), n * (1 - e2) * Math.sin(latR)];
  };
  const [x, y, z] = toCart(GRS80, lon * Math.PI / 180, lat * Math.PI / 180);
  const rx = -0.0257899075194932 * ARCSEC, ry = -0.0096500989602704 * ARCSEC, rz = -0.0116599432323421 * ARCSEC;
  const X = -0.991 + x + rz * y - ry * z, Y = 1.9072 - rz * x + y + rx * z, Z = 0.5129 + ry * x - rx * y + z;
  // Inverse geocentric on WGS 84 (Bowring's iteration, converged).
  const e2 = WGS84.f * (2 - WGS84.f), p = Math.hypot(X, Y);
  let phi = Math.atan2(Z, p * (1 - e2));
  for (let i = 0; i < 6; i++) {
    const n = WGS84.a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2), h = p / Math.cos(phi) - n;
    phi = Math.atan2(Z, p * (1 - e2 * n / (n + h)));
  }
  return { lon: Math.atan2(Y, X) * 180 / Math.PI, lat: phi * 180 / Math.PI };
}
