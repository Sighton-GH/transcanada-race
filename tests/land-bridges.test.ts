import { describe, expect, it } from 'vitest';
import { LAND } from '../src/world/land-classes';
import { LAND_STEP_M, OpenCell, useOfSquare, type LandCell } from '../src/world/land-map';
import { buildThings, type ThingsInput } from '../src/world/land-things';
import { LandUse } from '../src/world/land-use';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { THING_STRIDE } from '../src/world/solid-land';
import { drawnTiles } from './support/ground-tiles';

const steps = (...points: readonly (readonly [number, number])[]) => { let u = 0, v = 0; return points.flatMap(([x, z]) => { const a = Math.round(x / LAND_STEP_M), b = Math.round(z / LAND_STEP_M), out = [a - u, b - v]; u = a; v = b; return out; }); };
/** A valley 100 m wide and 20 m deep along x = 500, its east bank 6 m above its west one. */
const height = (x: number) => x < 440 ? 30 : x < 460 ? 30 - (x - 440) : x < 540 ? 10 : x < 566 ? 10 + (x - 540) : 36;
const xs = [0, 440, 460, 540, 566, 1000], valley = { positions: xs.flatMap(x => [x, height(x), 0, x, height(x), 1000]), indices: xs.slice(1).flatMap((_, k) => { const a = k * 2; return [a, a + 1, a + 2, a + 1, a + 3, a + 2]; }) };
const data: LandCell = { schema: 'tcr-land-cell/1', i: 0, j: 0, region: 'valley', land: [[LAND.water, [steps([462, 0], [538, 0], [538, 1000], [462, 1000], [462, 0])]]], streets: [], rails: [], rivers: [], power: [], buildings: [], things: [], bridges: [[40, 0, steps([436, 500], [500, 500], [570, 500])]] };
const built = (bounds = { x0: 0, z0: 0, x1: 1000, z1: 1000 }, beyondVerge: ThingsInput['beyondVerge'] = () => 60) => {
  const cell = new OpenCell(data), use = new LandUse(new Map([['0,0', useOfSquare([cell], 0, 0)]]), [cell]);
  const input: ThingsInput = { cells: [cell], use, region: 'valley', sampler: new SurfaceSampler([valley], 48), anchor: { x: 0, y: 0, z: 0 }, bounds, beyondVerge, toRoad: () => ({ x: 1, z: 0 }), taken: () => false, built: () => false, lowWire: () => false, railDeck: () => undefined, clearing: (x, z) => ({ x, z }), highwayLamps: [], highwayPoles: [], roadFence: [] };
  return buildThings(input);
};

describe('bridges of the streets beside the highway', () => {
  it('carries a street from bank to bank, straight between their heights, on piers in the river', () => {
    const { parts, solids } = built(), tops: [number, number][] = []; let low = Infinity;
    for (const p of parts) for (let v = 0; v < p.positions.length / 3; v++) { const x = p.positions[v * 3]!, y = p.positions[v * 3 + 1]!, z = p.positions[v * 3 + 2]!; low = Math.min(low, y); if (p.normals[v * 4 + 1]! > 120 && Math.abs(Math.abs(z - 500) - 4) < .01) tops.push([x, y]); }
    expect(Math.min(...tops.map(([x]) => x))).toBeCloseTo(436, 1); expect(Math.max(...tops.map(([x]) => x))).toBeCloseTo(570, 1); expect(low).toBeLessThan(10);
    // A car stands on it all the way, and nothing of it stands above its deck but the parapets.
    const decks = []; for (let k = 0; k < solids.length; k += THING_STRIDE) if (solids[k + 4]! > 4) decks.push(solids.slice(k, k + THING_STRIDE));
    for (let x = 437; x < 570; x += .5) { const under = decks.filter(s => Math.abs(s[0]! - x) <= s[3]!); expect(under.length, `${x} m`).toBeGreaterThan(0); for (const s of under) expect(Math.abs(s[1]! + s[5]! - (30.06 + 6 * (x - 436) / 134))).toBeLessThan(.1); }
  });
  it('keeps collision on a bridge with a reachable end even when its middle is outside the car collision range', () => {
    const { solids } = built(undefined, x => x + 50);
    const decks = [];
    for (let k = 0; k < solids.length; k += THING_STRIDE) if (solids[k + 4]! > 4) decks.push(solids.slice(k, k + THING_STRIDE));
    expect(decks.some(s => Math.abs(s[0]! - 437) <= s[3]!)).toBe(true);
    expect(built(undefined, () => 600).solids.length).toBe(0);
  });
  it('is drawn by one tile alone', () => {
    const count = (bounds: ThingsInput['bounds']) => built(bounds).parts.reduce((n, p) => n + p.indices.length, 0);
    expect(count({ x0: 0, z0: 0, x1: 480, z1: 1000 })).toBe(0); expect(count({ x0: 480, z0: 0, x1: 1000, z1: 1000 })).toBe(count({ x0: 0, z0: 0, x1: 1000, z1: 1000 }));
  });
});

describe('the streets that the map carries over a river', () => {
  it.each([['Cog Harrington Bridge', 237.17], ['Lytton, Highway 12', 280], ['Lafarge Bridge', 465.45], ['Big Eddy Bridge, Revelstoke', 655.49]] as const)('go over it: %s', async (_, km) => {
    const { tiles } = await drawnTiles([[km * 1000 - 50, km * 1000 + 50]]); let found = 0;
    for (const tile of tiles) {
      const deck: [number, number, number][] = [];
      for (const { positions, normals, colours } of tile.ground?.things?.parts ?? []) for (let v = 0; v < positions.length / 3; v++) if (colours[v * 4] === 74 && colours[v * 4 + 1] === 74 && colours[v * 4 + 2] === 76 && normals[v * 4 + 1]! > 110) deck.push([positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!]);
      if (!deck.length) continue; found++;
      const [x0, , z0] = deck[0]!, far = (p: readonly number[]) => Math.hypot(p[0]! - x0, p[2]! - z0), length = Math.max(...deck.map(far)); expect(length).toBeGreaterThan(150);
      const ground = new SurfaceSampler([{ positions: [...tile.ground!.positions], indices: [...tile.ground!.indices] }], 48), over = deck.map(p => { const h = ground.sampleHeight(p[0], p[2]); return [far(p), h === undefined ? undefined : p[1] - h] as const; });
      expect(Math.max(...over.map(([, h]) => h ?? 0)), 'clear of the river').toBeGreaterThan(4);
      expect(Math.min(...over.map(([, h]) => h ?? 0)), 'over its banks, which slope across it').toBeGreaterThan(-1.2);
      for (const [at, h] of over) if (h !== undefined && (at < 4 || at > length - 4)) expect(Math.abs(h), `meets its bank at ${at.toFixed(0)} m of ${length.toFixed(0)}`).toBeLessThan(1.5);
    }
    expect(found).toBe(1);
  }, 60_000);
});
