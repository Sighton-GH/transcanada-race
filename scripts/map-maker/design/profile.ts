import { separation } from '../cross/clearance.ts';
import { rules, sight, transition, radius } from './rules.ts';
import { second, third, within } from './smooth.ts';
import { index, hit, clamp, dist } from '../geometry.ts';
import type { Atlas, Design, Ground, XY } from '../types.ts';
const first = [-1, 1];
/** The free height that water of this width needs under the road, and the depth of the deck or pipe above it. */
export const overWater = (width: number, most: number) => width < 6 ? .9 : Math.min(most, .9 + .1 * width) + 1;
/**
 * The levels of the road, solved for its whole length at once. The road stays close to the ground, counted over its full
 * width, while its slope changes slowly. Slopes keep to the class of road, crests and hollows keep the sight that the
 * speed needs, and the road stays clear of the water, roads and railways it crosses.
 */
export function levels(m: Atlas, d: Design, g: Ground, given: (i: number) => number) {
  const a = d.stations, n = a.length, r = rules(m), h = a.at(-1)!.s / (n - 1);
  const steepest = r.grade[d.class] ?? .1;
  // Heights the map gives for the road itself win over the ground.
  const ground = a.map((q, i) => {
    const z = given(i);
    if (Number.isFinite(z))
      return z;
    const side = q.widthM / 2 + 1, x = Math.cos(q.heading) * side, y = -Math.sin(q.heading) * side;
    return (2 * g.height(q.e, q.n) + g.height(q.e + x, q.n + y) + g.height(q.e - x, q.n - y)) / 4 + .35;
  });
  // Where the land climbs more than the class of road allows for kilometres on end, a real road does too. A single ridge gets a
  // cutting or a tunnel and a single valley a bridge.
  const far = Math.max(1, Math.round(800 / h)), limit = a.map((_, i) => {
    const u = Math.max(0, i - far), v = Math.min(n - 1, i + far);
    return Math.max(steepest, Math.min(.16, 1.1 * Math.abs(ground[v] - ground[u]) / ((v - u) * h)));
  });
  d.steep = limit;
  for (let i = 0, from = -1; i <= n; i++) {
    const over = i < n && limit[i] > steepest + .002;
    if (over && from < 0)
      from = i;
    if (!over && from >= 0) {
      const most = Math.max(...limit.slice(from, i));
      d.notes.push({ level: 'made', where: 'km ' + (a[from].s / 1000).toFixed(2) + ' to ' + (a[i - 1].s / 1000).toFixed(2), what: 'Up to ' + (most * 100).toFixed(1) + '% steep', why: 'The ground climbs more than the ' + steepest * 100 + '% of this class of road' });
      from = -1;
    }
  }
  const lines = index(m.features.filter(f => f.id !== d.roadId && r.clearance[f.layer] && f.shape === 'LineString').flatMap(f => f.path.slice(1).map((b, i) => ({ f, a: f.path[i], b }))), t => [t.a, t.b], 200);
  const lakes = index(m.features.filter(f => f.layer === 'water' && f.shape === 'Polygon'), f => f.path, 400);
  const marks = index(m.features.filter(f => f.layer === 'crossings'), f => f.path);
  const floor = new Float64Array(n).fill(-1e4), ceiling = new Float64Array(n).fill(1e4), flat = limit.slice();
  for (let i = 1; i < n; i++) {
    const p: XY = [a[i].e, a[i].n], prev: XY = [a[i - 1].e, a[i - 1].n];
    for (const t of lines([prev, p])) {
      const point = hit(prev, p, t.a, t.b);
      if (!point)
        continue;
      const mark = marks([point], 18).find(f => dist(f.path[0], point) < 18), water = t.f.layer === 'water';
      const how = water ? 'over' : separation(d.class, t.f, mark), width = t.f.p.widthM ?? (water ? 6 : 8);
      const base = water ? t.f.p.levelM ?? g.water?.(...point) ?? g.height(...point) : g.height(...point), free = mark?.p.clearanceM ?? t.f.p.clearanceM;
      const reach = how === 'level' ? 25 : width / 2 + 8;
      for (let k = Math.max(0, i - Math.ceil(reach / h)); k < n && a[k].s < a[i].s + reach; k++) {
        if (how === 'level')
          flat[k] = Math.min(flat[k], .03);
        else if (how === 'over')
          floor[k] = Math.max(floor[k], base + (free != null ? free + 1 : water ? overWater(width, r.clearance.water) : r.clearance[t.f.layer] + 1));
      }
    }
    for (const f of lakes([p]))
      if (f.path.some((b, j) => j && hit(prev, p, f.path[j - 1], b)))
        floor[i] = Math.max(floor[i], (f.p.levelM ?? g.water?.(...p) ?? g.height(...p)) + 1.5);
  }
  const goal = ground.map((z, i) => clamp(z, floor[i], ceiling[i])), hh = h * h;
  const seq = (f: (i: number) => number, count: number) => Float64Array.from({ length: count }, (_, i) => f(i));
  const crest = a.map(q => hh / 100 / (sight(q.speedKmh, r) ** 2 / 658)), sag = a.map(q => hh / 100 / (sight(q.speedKmh, r) ** 2 / (120 + 3.5 * sight(q.speedKmh, r))));
  // How closely each place asks for its ground. Where the road can't climb a ridge within its slope, however it starts, it will be
  // in a tunnel: there the rock above has no say, and the road goes through on the level of the land on both sides.
  const worth = new Float64Array(n).fill(1), reach = goal.slice();
  for (let i = 1; i < n; i++)
    reach[i] = Math.min(reach[i], reach[i - 1] + limit[i] * h);
  for (let i = n - 2; i >= 0; i--)
    reach[i] = Math.min(reach[i], reach[i + 1] + limit[i] * h);
  reach.forEach((v, i) => {
    if (goal[i] - v > r.earth.tunnel)
      worth[i] = .002;
  });
  const solve = (step: number, start?: ArrayLike<number>) => {
    // The same road in longer steps first, which finds the long climbs quickly.
    const count = Math.floor((n - 1) / step) + 1, at = (i: number) => Math.min(n - 1, i * step), run = step * h;
    const over = (list: ArrayLike<number>, i: number, best: (a: number, b: number) => number) => {
      let v = list[at(i)];
      for (let k = Math.max(0, at(i) - (step >> 1)); k <= Math.min(n - 1, at(i) + (step >> 1)); k++)
        v = best(v, list[k]);
      return v;
    };
    const low = seq(i => over(floor, i, Math.max), count), high = seq(i => over(ceiling, i, Math.min), count);
    const steep = seq(i => Math.min(flat[at(i)], flat[at(i + 1)]) * run, count - 1), scale = step * step;
    const up = seq(i => crest[at(i + 1)] * scale, count - 2), down = seq(i => sag[at(i + 1)] * scale, count - 2);
    const usual = steepest * run, bend = up.reduce((x, y) => x + y, 0) / up.length;
    return within(count, [
      { row: [1], weight: i => worth[at(i)] / 4, goal: i => goal[at(i)] },
      { row: second, weight: () => .3 / bend ** 2 },
      { row: third, weight: () => .3 / (bend * run / 40) ** 2 }
    ], [
      { row: [1], lo: low, hi: high, rho: .5 },
      { row: first, lo: steep.map(v => -v), hi: steep, rho: 6 / usual ** 2 * run / 40 },
      { row: second, lo: up.map(v => -v), hi: down, rho: 2 / bend ** 2 }
    ], step > 1 ? 1200 : 900, start && seq(i => {
      const j = Math.min(start.length - 2, Math.floor(i / 6)), t = Math.min(1.2, i / 6 - j);
      return start[j] + (start[j + 1] - start[j]) * t;
    }, count));
  };
  const z = solve(1, n > 60 ? solve(6) : undefined);
  let short = 0, where = 0;
  for (const [i, q] of a.entries()) {
    q.z = z[i];
    if (floor[i] - z[i] > short) {
      short = floor[i] - z[i];
      where = q.s;
    }
  }
  if (short > .1)
    d.notes.push({ level: 'stop', where: 'km ' + (where / 1000).toFixed(3), what: 'Road ' + short.toFixed(1) + ' m too low over a crossing', why: 'No room for the climb at this class of road' });
  // Banking follows the bend, changing no faster than a car can take at speed.
  const rate = a.map(q => h * r.bank / Math.max(40, transition(q.speedKmh, radius(q.speedKmh), r.jerk)));
  const lean = a.map(q => -r.bank * clamp(q.curvature * radius(q.speedKmh, r.bank), -1, 1));
  const most = seq(i => Math.min(rate[i], rate[i + 1]), n - 1), usual = Math.max(...rate);
  const fall = within(n, [
    { row: [1], weight: () => 1 / r.bank ** 2, goal: i => lean[i] },
    { row: second, weight: () => 20 / usual ** 2 }
  ], [{ row: first, lo: most.map(v => -v), hi: most, rho: 2 / usual ** 2 }], 300, lean);
  a.forEach((q, i) => q.fall = clamp(fall[i], -r.bank, r.bank));
}
