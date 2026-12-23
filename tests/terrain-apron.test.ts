import { describe, expect, it } from 'vitest';
import { APRON_DROP_M, APRON_REACH_M, buildTerrainApron } from '../src/world/terrain-apron';
import { SurfaceSampler } from '../src/world/surface-sampler';

// A straight road north along x = 0 at height 10, and a terrain strip 300 m wide each side made of
// 20 m squares, with one square missing (a hole) and the ground rising 0.1 m per metre to the east.
const route = { length: 4000, sample: (c: number) => ({ x: 0, y: 10, z: c, heading: 0, width: 14, chainage: c }) };
function strip(holeAt?: [number, number]) {
  const positions: number[] = [], indices: number[] = [], id = new Map<string, number>();
  const v = (x: number, z: number) => { const k = `${x},${z}`; let i = id.get(k); if (i === undefined) { i = positions.length / 3; id.set(k, i); positions.push(x, 9 + Math.max(0, x) * .1, z); } return i; };
  for (let x = -300; x < 300; x += 20) for (let z = 0; z < 2000; z += 20) {
    if (holeAt && x === holeAt[0] && z === holeAt[1]) continue;
    const a = v(x, z), b = v(x + 20, z), c = v(x, z + 20), d = v(x + 20, z + 20); indices.push(a, c, b, b, c, d);
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}
const anchor = { x: 0, y: 0, z: 0 };

describe('terrain apron', () => {
  it('fills a hole in the tile ground and the land beyond the strip, below the ground it meets', () => {
    const terrain = strip([100, 1000]);
    const apron = buildTerrainApron({ route, anchor, interval: [0, 2000], terrain, covers: [terrain], ground: x => 9 + Math.max(0, x) * .1, parity: 0 });
    expect(apron.cells).toBeGreaterThan(0);
    const all = new SurfaceSampler([terrain, apron], 32), under = new SurfaceSampler([apron], 32), ground = new SurfaceSampler([terrain], 32);
    // The hole and the land out to the reach are covered.
    for (const [x, z] of [[110, 1010], [-500, 800], [700, 1500], [APRON_REACH_M - 30, 300]]) expect(all.sampleHeight(x!, z!), `${x},${z}`).toBeDefined();
    // In the hole the apron sits at the surrounding ground's height, a little below it.
    const hole = under.sampleHeight(110, 1010)!;
    expect(hole).toBeLessThan(9 + 110 * .1); expect(hole).toBeGreaterThan(9 + 110 * .1 - 3);
    // Where both exist, the tile's own ground is on top.
    for (let x = -280; x < 280; x += 37) for (let z = 20; z < 1980; z += 53) {
      const a = under.sampleHeight(x, z), g = ground.sampleHeight(x, z);
      if (a !== undefined && g !== undefined) expect(a).toBeLessThan(g);
    }
    // Never above the road beside it.
    for (let z = 0; z < 2000; z += 10) { const a = under.sampleHeight(3, z); if (a !== undefined) expect(a).toBeLessThan(10 - 1); }
  });
  it('adds nothing where the tile ground already covers everything it would', () => {
    const terrain = strip(), wide = { positions: terrain.positions.map((n, i) => i % 3 === 0 ? n * 4 : n), indices: terrain.indices };
    const apron = buildTerrainApron({ route, anchor, interval: [200, 1800], terrain: wide, covers: [wide], parity: 0 });
    expect(apron.cells).toBe(0);
  });
  it('lets neighbouring tiles share one row of cells, one drop apart, with no gap between them', () => {
    const empty = { positions: new Float32Array(0), indices: new Uint32Array(0) };
    const a = buildTerrainApron({ route, anchor, interval: [0, 1000], terrain: empty, covers: [], ground: () => 0, parity: 0 });
    const b = buildTerrainApron({ route, anchor, interval: [1000, 2000], terrain: empty, covers: [], ground: () => 0, parity: 1 });
    const both = new SurfaceSampler([a, b], 32);
    for (let x = -700; x <= 700; x += 13) for (let z = 900; z <= 1100; z += 3) expect(both.sampleHeight(x, z), `${x},${z}`).toBeDefined();
    const sa = new SurfaceSampler([a], 32).sampleHeight(50, 1005), sb = new SurfaceSampler([b], 32).sampleHeight(50, 1005);
    expect(sa).toBeCloseTo(-APRON_DROP_M[0], 5); expect(sb).toBeCloseTo(-APRON_DROP_M[1], 5);
  });
});
