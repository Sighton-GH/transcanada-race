import type { Ground, Station } from './types.ts';
import { clamp } from './geometry.ts';
/** How far from the middle of the road the ground is laid in rows: close together where the works are, wider farther out. */
export const offsets = [0, 2, 4, 8, 14, 22, 32, 48, 68, 90, 120, 150, 195, 245, 300, 360, 450, 570, 720].map(v => v + 1.8);
/** The ground at this distance from the middle of the road, with its banks and cuts. */
export function earth(q: Station, t: number, g: Ground) {
  const x = q.e + Math.cos(q.heading) * t, y = q.n - Math.sin(q.heading) * t;
  const natural = g.height(x, y);
  if (q.structure === 'bridge')
    return natural;
  if (q.structure === 'tunnel')
    return Math.max(natural, q.z + 9);
  const beyond = Math.max(0, Math.abs(t) - q.widthM / 2 - 1.8);
  const edge = q.z + q.fall * Math.sign(t) * (q.widthM / 2 + 1.8) - .33;
  if (beyond < .001)
    return edge;
  if (natural < edge)
    return Math.max(natural, edge - beyond / 2);
  // Intercepting ditch, rising cut face and a three metre shelf after each eight metre lift.
  const rock = g.cover(x, y) === 'rock', run = rock ? 2 : 12, cycle = run + 3, rise = Math.max(0, beyond - 2);
  const lift = Math.floor(rise / cycle) * 8 + clamp((rise % cycle) / run) * 8;
  return Math.min(natural, edge - .35 * Math.min(beyond / 2, 1) + lift);
}
