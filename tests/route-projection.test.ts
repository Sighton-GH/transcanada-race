import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { loadWorld } from '../src/world/load-world';
import type { WorldRoute } from '../src/world/route';

/** The road's nearest point, asked of every segment in turn. */
function searchAll(route: WorldRoute, x: number, z: number) {
  let distance = Infinity, chainage = 0, lateral = 0;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1]!, b = route.points[i]!, dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / d2)), qx = a.x + dx * t, qz = a.z + dz * t, d = Math.hypot(x - qx, z - qz);
    if (d < distance) { distance = d; chainage = a.chainage + (b.chainage - a.chainage) * t; lateral = ((x - qx) * dz - (z - qz) * dx) / Math.sqrt(d2); }
  }
  return { chainage, lateral, distance };
}

describe('finding the nearest point of the whole road', () => {
  afterAll(() => vi.unstubAllGlobals());
  it('is the same as asking every segment, beside the road, at its corners and far from it', async () => {
    const fetcher: typeof fetch = async input => new Response(Uint8Array.from(readFileSync(join('assets/geodata/hope-drive/world', String(input).slice('/world/'.length)))));
    vi.stubGlobal('fetch', fetcher);
    const { route } = await loadWorld(fetcher, 'hope-preview');
    let seed = 7; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const check = (x: number, z: number) => { const { chainage, lateral, distance } = route.project(x, z); expect({ chainage, lateral, distance }).toEqual(searchAll(route, x, z)); };
    const around = (points: number) => {
      for (let i = 0; i < points; i++) {
        const p = route.points[Math.floor(random() * route.points.length)]!, reach = [0, 5, 60, 900, 20_000][i % 5]!;
        check(p.x + (random() - .5) * 2 * reach, p.z + (random() - .5) * 2 * reach);
      }
    };
    around(300);
    // On the points where blocks of segments meet, two segments are equally near.
    for (let i = 0; i < route.points.length; i += 640) check(route.points[i]!.x, route.points[i]!.z);
    // The road's points move when its origin does.
    route.rebase({ lat: 49.2, lon: -122.5, height: 0 });
    around(100);
  });
});
