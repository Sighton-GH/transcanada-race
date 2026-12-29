import { clamp } from '../geometry.ts';
export function hybrid(branch: number, erode: () => number, distance: number) {
  const t = clamp(1 - distance / 350);
  return branch + (t ? erode() * t : 0);
}
