/** The light on a slope or a lawn shows no line of the ground's grid (src/render/mesh-geometry.ts, src/render/look/surface-look.ts). */
import { describe, expect, it } from 'vitest';
import { partitionStreamedSurface } from '../src/render/mesh-geometry';
import { LAND_LOOK, RELIEF } from '../src/render/look/surface-look';

describe('light on the ground', () => {
  /** A slope that turns from 25 to 40 degrees along one straight line, in cells of 4 m. */
  const p: number[] = [], t: number[] = [], uv: number[] = [], N = 12, h = (x: number) => x < 24 ? x * .47 : 24 * .47 + (x - 24) * .84;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { p.push(i * 4, h(i * 4), j * 4); uv.push(i, j); } for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; t.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2); }
  /** The greatest change of the normal from one corner to the next, as a share of the whole turn. */
  const step = (kind: string) => { const parts = partitionStreamedSurface(kind, p, t, uv, []), nx = new Map<number, number>(); for (const part of parts) for (let v = 0; v < part.positions.length / 3; v++) if (part.positions[v * 3 + 2] === 24) nx.set(part.positions[v * 3]!, part.normals[v * 3]!); const row = [...nx].sort((a, b) => a[0] - b[0]).map(e => e[1]), whole = Math.abs(row.at(-1)! - row[0]!); return Math.max(...row.slice(1).map((v, i) => Math.abs(v - row[i]!))) / whole; };
  it('turns over several cells where two slopes meet, on all ground, also where no kind of cover is mapped', () => { expect(step('terrain')).toBeLessThan(.3); expect(step('road')).toBeGreaterThan(.45); });
  it('works the hummocks\' lean out from the place, never from one dot of the screen to the next', () => {
    // Measured on the screen it came out different on each triangle: straight-edged patches on lawns (km 73) and dotted lines along the seams.
    expect(LAND_LOOK).toMatch(/lkTilt=broad\.yz/); expect(LAND_LOOK).not.toMatch(/lkHeight=[^;]*lkSwell|lkHeight=[^;]*heave/); expect(RELIEF).toContain('lkTilt'); expect(RELIEF).not.toMatch(/dFd[xy]\(lkTilt/);
  });
});
