import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { LocalFrame, type Geodetic } from '../../src/world/geodesy.ts';
import type { WorldRoute } from '../../src/world/route.ts';
import type { NationalTileData, NationalTileDescriptor } from '../../src/world/national-data.ts';
import type { PhysicsWorld } from '../../src/app/physics-world.ts';
import { sha } from './write-package.ts';
export interface Wall {
  ring: Geodetic[];
  height: number;
}
export function loadSurfaces(world: PhysicsWorld, route: WorldRoute, folder: string, walls: Wall[]) {
  const dir = join(folder, 'stream-pilot');
  const { tiles } = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as {
    tiles: NationalTileDescriptor[];
  };
  const loaded = new Map<number, ReturnType<PhysicsWorld['addSurface']>[]>();
  // Store solid facades only near the swept road. These are fixed throughout a pass.
  const positions: number[] = [], indices: number[] = [];
  for (const wall of walls) {
    const pts = wall.ring.map(p => route.frame.toLocal(p));
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], k = positions.length / 3;
      if (Math.hypot(a.x - b.x, a.z - b.z) < .01)
        continue;
      for (const p of [a, b])
        positions.push(p.x, p.y - 3, p.z, p.x, p.y + wall.height, p.z);
      indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
    }
  }
  if (indices.length)
    world.addSurface({ positions: Float32Array.from(positions), indices: Uint32Array.from(indices) });
  let next = -Infinity, last = Infinity;
  return (s: number) => {
    if (s >= last && s <= next)
      return;
    last = s - 80;
    next = s + 80;
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i], active = loaded.get(i);
      if (s < tile.startChainage - 400 || s > tile.endChainage + 400) {
        if (active) {
          for (const collider of active)
            world.removeSurface(collider);
          loaded.delete(i);
        }
        continue;
      }
      if (active)
        continue;
      const data = readFileSync(join(dir, basename(tile.path)));
      if (sha(data) !== tile.sha256)
        throw Error('Tile checksum changed ' + tile.id);
      const body = JSON.parse(gunzipSync(data).toString()) as NationalTileData;
      if (!body.pilotMeshOrigin || !body.pilotSurfaces?.length)
        throw Error('No surface ' + tile.id);
      const frame = new LocalFrame(body.pilotMeshOrigin).transformTo(route.frame);
      const colliders = body.pilotSurfaces.map(mesh => {
        const p = mesh.positions, out = new Float32Array(p.length);
        for (let j = 0; j < p.length; j += 3) {
          const v = frame.point({ x: p[j], y: p[j + 1], z: p[j + 2] });
          out[j] = v.x;
          out[j + 1] = v.y;
          out[j + 2] = v.z;
        }
        return world.addSurface({ positions: out, indices: Uint32Array.from(mesh.indices) }, undefined, mesh.kind !== 'road');
      });
      loaded.set(i, colliders);
    }
  };
}
