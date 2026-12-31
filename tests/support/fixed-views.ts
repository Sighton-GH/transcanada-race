/**
 * Small pictures of the world from fixed places, taken with lines of sight: for each point of a picture what stands there
 * (its kind) and how far away. They are kept in tests/fixtures/fixed-views.json. No graphics card is needed, so every
 * computer gets the same ones; colours, light and shadow are not in them (tests/browser and an eye look at those).
 */
import type { CameraWalk } from './camera-walk';
export const VIEW_PX = { wide: 48, high: 24, fov: 1.05 } as const;
const LETTERS: Readonly<Record<string, string>> = { road: 'r', terrain: 't', shoulder: 's', structure: 'c', building: 'b', roof: 'o', barrier: 'w', rail: 'l', sign: 'g', 'sign-metal': 'm', things: 'h' };
export interface View { readonly km: number; readonly offM: number; readonly upM: number; readonly turnDeg: number }
/** One line of text a row: the kind's letter, `.` for the sky. After it the distance, a digit that doubles: 0 under 8 m, 7 from 512 m on. */
export function take(walk: CameraWalk, at: { x: number; y: number; z: number; heading: number }): string[] {
  const { wide, high, fov } = VIEW_PX, k = Math.tan(fov / 2), rows: string[] = [], s = Math.sin(at.heading), c = Math.cos(at.heading);
  for (let j = 0; j < high; j++) {
    let row = '';
    for (let i = 0; i < wide; i++) {
      const u = (2 * (i + .5) / wide - 1) * k, v = (1 - 2 * (j + .5) / high) * k * high / wide - .08, l = Math.hypot(1, u, v), way = { x: (s + c * u) / l, y: v / l, z: (c - s * u) / l }, hit = walk.see(at, way, 1200);
      row += hit ? (LETTERS[hit.kind] ?? '?') + Math.max(0, Math.min(7, Math.floor(Math.log2(hit.m / 4)))) : '..';
    }
    rows.push(row);
  }
  return rows;
}
/** Share of a picture's points where something else stands now, or the same thing twice as near or half as far and more. */
export function changed(was: readonly string[], is: readonly string[]): number {
  let n = 0, all = 0;
  was.forEach((row, j) => { for (let i = 0; i < row.length; i += 2) { all++; const a = row.slice(i, i + 2), b = is[j]!.slice(i, i + 2); if (a[0] !== b[0] || a[0] !== '.' && Math.abs(+a[1]! - +b[1]!) > 1) n++; } });
  return n / Math.max(1, all);
}
