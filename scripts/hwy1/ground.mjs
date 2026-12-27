// Heights of a world package's own ground: the 30 m terrain model (NRCan CanElevation MRDEM)
// as baked into its tiles, at real positions and independent of where the road is drawn.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { LocalFrame } from '../../src/world/geodesy.ts';

const CELL_M = 40;
/** Reads every tile's terrain into one frame. `at(lat, lon)` gives the ellipsoidal height, or undefined off the corridor. */
export function packageGround(world, origin) {
  const frame = new LocalFrame(origin), folder = join(world, 'stream-pilot');
  const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'));
  const cells = new Map(), faces = [];
  for (const tile of manifest.tiles) {
    const data = JSON.parse(gunzipSync(readFileSync(join(folder, tile.path.split('/').pop()))));
    const own = new LocalFrame(data.pilotMeshOrigin), { positions, indices } = data.pilotSurfaces.find(s => s.kind === 'terrain');
    const xyz = [];
    for (let i = 0; i < positions.length; i += 3) {
      const g = own.toGlobal({ x: positions[i], y: positions[i + 1], z: positions[i + 2] }), p = frame.toLocal({ ...g, height: origin.height });
      xyz.push([p.x, g.height, p.z]);
    }
    for (let i = 0; i < indices.length; i += 3) {
      const f = [xyz[indices[i]], xyz[indices[i + 1]], xyz[indices[i + 2]]], id = faces.push(f) - 1;
      const x = f.map(p => p[0] / CELL_M), z = f.map(p => p[2] / CELL_M);
      for (let u = Math.floor(Math.min(...x)); u <= Math.max(...x); u++) for (let v = Math.floor(Math.min(...z)); v <= Math.max(...z); v++) {
        const key = u * 1e6 + v; if (!cells.has(key)) cells.set(key, []); cells.get(key).push(id);
      }
    }
  }
  return { at(lat, lon) {
    const p = frame.toLocal({ lat, lon, height: origin.height });
    let best;
    for (const id of cells.get(Math.floor(p.x / CELL_M) * 1e6 + Math.floor(p.z / CELL_M)) ?? []) {
      const [a, b, c] = faces[id], d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((b[2] - c[2]) * (p.x - c[0]) + (c[0] - b[0]) * (p.z - c[2])) / d, v = ((c[2] - a[2]) * (p.x - c[0]) + (a[0] - c[0]) * (p.z - c[2])) / d, w = 1 - u - v;
      if (Math.min(u, v, w) < -1e-6) continue;
      const height = u * a[1] + v * b[1] + w * c[1];
      if (best === undefined || height > best) best = height;
    }
    return best;
  } };
}
