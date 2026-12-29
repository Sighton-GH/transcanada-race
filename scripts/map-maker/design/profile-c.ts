import type { Station } from '../types.ts';
export function spline(a: Station[], z: number[]) {
  const knots = [0];
  for (let i = 1; i < z.length - 1; i++)
    if ((z[i] - z[i - 1]) * (z[i + 1] - z[i]) <= 0 && z[i - 1] !== z[i + 1])
      knots.push(i);
  knots.push(z.length - 1);
  let k = 0;
  return z.map((_, i) => {
    if (i > knots[k + 1])
      k++;
    const l = knots[k], r = knots[k + 1], t = (a[i].s - a[l].s) / (a[r].s - a[l].s);
    return z[l] + (z[r] - z[l]) * t * t * (3 - 2 * t);
  });
}
