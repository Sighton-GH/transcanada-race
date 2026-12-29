import { solve } from './rules.ts';
import type { Works } from './support-a.ts';
export function optimise(types: Works[], depth: number[]) {
  const options: Works[][] = types.map((t, i) => t === 'culvert' || t === 'bridge' ? [t] : depth[i] < -9 ? ['wall', 'tunnel'] : depth[i] > 2 ? ['wall', 'bridge', 'road'] : ['road', 'wall']);
  return solve(options, (t, i) => {
    const h = Math.abs(depth[i]);
    return t === 'road' ? h * h + (types[i] === 'wall' ? 80 : 0) : t === 'wall' ? 14 + 2 * h : t === 'bridge' ? 42 : 52;
  }, (a, b) => a === b ? 0 : 180);
}
