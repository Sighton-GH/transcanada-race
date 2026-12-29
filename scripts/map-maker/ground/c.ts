const profiles = [[0, .1, .15, .1, -.05, 0], [0, .3, .32, .65, .15, 0], [0, .1, .9, .92, .4, 0]];
export function profile(z: number, slope: number, s: number) {
  const p = profiles[slope > .35 || z > 2000 ? 2 : slope > .08 ? 1 : 0], t = (s - Math.floor(s)) * 5, i = Math.floor(t);
  return p[i] + (p[i + 1] - p[i]) * (t - i) - .2;
}
