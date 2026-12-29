import { dist, index, inside, mix, nearest } from '../geometry.ts';
import { solve, radius, rules, transition } from './rules.ts';
import { second, third, within } from './smooth.ts';
import type { Atlas, Feature, Ground, Note, XY } from '../types.ts';

const STEP_M = 10, NODE = 5, CHOICES = 25;
/** Even steps along a line, with a curve and not a chord between its points, so that a bend stays round. */
export function even(path: XY[], step: number) {
  const s = [0];
  for (let i = 1; i < path.length; i++)
    s.push(s[i - 1] + dist(path[i - 1], path[i]));
  const total = s.at(-1)!, n = Math.max(2, Math.round(total / step)), out: XY[] = [];
  for (let k = 0, i = 1; k <= n; k++) {
    const at = total * k / n;
    while (i < path.length - 1 && s[i] < at)
      i++;
    const a = path[i - 1], b = path[i], h = s[i] - s[i - 1] || 1, t = (at - s[i - 1]) / h;
    const p = path[Math.max(0, i - 2)], q = path[Math.min(path.length - 1, i + 1)];
    const before = i > 1 ? s[i - 1] - s[i - 2] : h, after = i < path.length - 1 ? s[i + 1] - s[i] : h;
    out.push([0, 1].map(c => {
      const mid = (b[c] - a[c]) / h, u = i > 1 ? ((a[c] - p[c]) / before * h + mid * before) / (before + h) : mid;
      const v = i < path.length - 1 ? ((q[c] - b[c]) / after * h + mid * after) / (after + h) : mid;
      return a[c] + (b[c] - a[c]) * t * t * (3 - 2 * t) + h * t * (1 - t) * ((1 - t) * u - t * v);
    }) as XY);
  }
  out[n] = path.at(-1)!;
  return out;
}
function straight(path: XY[], step: number) {
  const out = [path[0]];
  let left = step;
  for (let i = 1; i < path.length; i++) {
    const length = dist(path[i - 1], path[i]);
    let at = left;
    for (; at < length; at += step)
      out.push(mix(path[i - 1], path[i], at / length));
    left = at - length;
  }
  if (dist(out.at(-1)!, path.at(-1)!) > step / 2)
    out.push(path.at(-1)!);
  else
    out[out.length - 1] = path.at(-1)!;
  return out;
}
/** 1 / radius at each point, positive to the right. */
export function bends(line: XY[]) {
  return line.map((p, i) => {
    if (!i || i === line.length - 1)
      return 0;
    const a = line[i - 1], b = line[i + 1], u = dist(a, p), v = dist(p, b), w = dist(a, b);
    return 2 * ((p[1] - a[1]) * (b[0] - p[0]) - (p[0] - a[0]) * (b[1] - p[1])) / (u * v * w || 1);
  });
}
/**
 * The line as an engineer lays it. First the cheapest way through the strip that the class of road may use: off houses,
 * along even ground, across water and railways instead of along them. Then one curve through it whose bend changes as
 * slowly as the strip allows, solved for the whole road at once: straights stay straight, each bend has its run-in and
 * run-out, and small flaws of the given line disappear. Where the strip leaves no room for the wanted radius the curve
 * is tighter, and the road gets a lower speed there.
 */
export function lay(m: Atlas, g: Ground, road: Feature, path: XY[], speed: number, pins: XY[], notes: Note[]) {
  const r = rules(m), kind = road.p.class, half = (road.p.widthM ?? 7.4 * (road.p.lanesEachWay ?? 1)) / 2 + 2;
  const given = straight(path, STEP_M), n = given.length;
  if (n < 8)
    return given;
  const houses = index(m.features.filter(f => f.layer === 'buildings'), f => f.path, 80);
  const beside = index(m.features.filter(f => (f.layer === 'water' || f.layer === 'railways') && f.shape === 'LineString').flatMap(f => f.path.slice(1).map((b, i) => ({ f, a: f.path[i], b }))), v => [v.a, v.b], 200);
  const room = r.shift[kind] ?? 20;
  const across = given.map((_, i): XY => {
    const a = given[Math.max(0, i - 4)], b = given[Math.min(n - 1, i + 4)], d = dist(a, b) || 1;
    return [(b[1] - a[1]) / d, (a[0] - b[0]) / d];
  });
  const ends = [given[0], given[n - 1], ...pins];
  const nearHouse = given.map(p => houses([p], room + 20).length > 0);
  // The strip narrows to nothing at the ends and at fixed junctions.
  const strip = given.map(p => {
    let limit = room;
    for (const e of ends)
      limit = Math.min(limit, .02 + dist(p, e) * .25);
    return limit;
  });
  for (let i = 1; i < n; i++)
    strip[i] = Math.min(strip[i], strip[i - 1] + 2.5);
  for (let i = n - 2; i >= 0; i--)
    strip[i] = Math.min(strip[i], strip[i + 1] + 2.5);

  const nodes = Array.from({ length: Math.ceil((n - 1) / NODE) + 1 }, (_, k) => Math.min(n - 1, k * NODE));
  const level = nodes.map(i => g.height(...given[i])), trend = level.map((_, k) => {
    const part = level.slice(Math.max(0, k - 8), k + 9);
    return part.reduce((a, b) => a + b, 0) / part.length;
  });
  const blocked = (q: XY, pad: number) => houses([q], pad + 2).some(f => inside(q, f.path) || f.path.some((b, j) => j > 0 && dist(q, nearest(q, f.path[j - 1], b)) < pad));
  const options = nodes.map(i => Array.from({ length: CHOICES }, (_, j) => (2 * j / (CHOICES - 1) - 1) * strip[i]));
  const place = (k: number, off: number): XY => [given[nodes[k]][0] + across[nodes[k]][0] * off, given[nodes[k]][1] + across[nodes[k]][1] * off];
  const offs = solve(options, (off, k) => {
    const q = place(k, off), i = nodes[k];
    let cost = 3 * (off / room) ** 2 + .1 * Math.min(40, Math.abs(g.height(...q) - trend[k]));
    if (nearHouse[i] && blocked(q, half + 3))
      cost += 1e4;
    for (const t of beside([q], 25)) {
      const p = nearest(q, t.a, t.b), l = dist(t.a, t.b) || 1, wide = t.f.layer === 'water' ? (t.f.p.widthM ?? 6) / 2 : 4;
      // The angle between the two lines: along costs, straight over is free.
      if (dist(p, q) < wide + half + 8)
        cost += 20 * Math.abs((t.b[0] - t.a[0]) / l * -across[i][1] + (t.b[1] - t.a[1]) / l * across[i][0]) ** 4;
    }
    return cost;
  }, (a, b) => .02 * (b - a) ** 2);
  const wish = given.map((p, i): XY => {
    const k = Math.min(nodes.length - 2, Math.floor(i / NODE)), t = (i - nodes[k]) / (nodes[k + 1] - nodes[k]), off = offs[k] + (offs[k + 1] - offs[k]) * t;
    return [p[0] + across[i][0] * off, p[1] + across[i][1] * off];
  });

  // How far the curve may swing to either side of that way before it meets a house.
  const sides = given.map((p, i) => {
    const k = Math.min(nodes.length - 2, Math.floor(i / NODE)), t = (i - nodes[k]) / (nodes[k + 1] - nodes[k]), off = offs[k] + (offs[k + 1] - offs[k]) * t;
    return [-1, 1].map(side => {
      let far = off;
      while (Math.abs(far + side) <= strip[i] && !(nearHouse[i] && blocked([p[0] + across[i][0] * (far + 2 * side), p[1] + across[i][1] * (far + 2 * side)], half + 1.5)))
        far += side * 2;
      return Math.max(-strip[i], Math.min(strip[i], far));
    });
  });
  for (let i = 1; i < n; i++)
    sides[i] = [Math.max(sides[i][0], sides[i - 1][0] - 4), Math.min(sides[i][1], sides[i - 1][1] + 4)];
  for (let i = n - 2; i >= 0; i--)
    sides[i] = [Math.max(sides[i][0], sides[i + 1][0] - 4), Math.min(sides[i][1], sides[i + 1][1] + 4)];
  const tight = 1 / radius(speed, r.bank), quick = tight / Math.max(40, transition(speed, 1 / tight, r.jerk));
  /** Which point of the given line each point of the curve stands for, in order, so that a hairpin is never cut short. */
  const partners = (line: XY[], before: number[]) => {
    const wide = 16, middle = line.map((_, i) => before[Math.round(i * (before.length - 1) / (line.length - 1))]);
    return solve(middle.map(c => Array.from({ length: 2 * wide + 1 }, (_, j) => Math.max(0, Math.min(n - 1, c + j - wide)))),
      (j, i) => dist(line[i], given[j]) ** 2, (a, b) => b < a ? 1e12 : b > a + 3 ? 1e6 * (b - a) : 0);
  };
  const lowest = sides.map(v => v[0]), highest = sides.map(v => v[1]), wanted = wish.map((p, i) => (p[0] - given[i][0]) * across[i][0] + (p[1] - given[i][1]) * across[i][1]);
  // Solved again and again round the last answer, since the bend of a line is not in proportion to its shift.
  let line = even(wish, STEP_M), mates = given.map((_, i) => i);
  for (let round = 0; round < 50; round++) {
    const N = line.length, h = dist(line[1], line[2]), bend = bends(line);
    mates = partners(line, mates);
    const right = line.map((_, i): XY => {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(N - 1, i + 1)], d = dist(a, b) || 1;
      return [(b[1] - a[1]) / d, (a[0] - b[0]) / d];
    });
    const reach = round < 3 ? 60 : 25, hh = h * h, lo = new Float64Array(N), hi = new Float64Array(N), pull = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const at = mates[i], [x, y] = across[at], off = (line[i][0] - given[at][0]) * x + (line[i][1] - given[at][1]) * y;
      const along = Math.max(.35, right[i][0] * x + right[i][1] * y);
      // In a hairpin a long step sideways would fold the line over itself.
      let sharp = 1e-9;
      for (let j = Math.max(1, i - 3); j <= Math.min(N - 2, i + 3); j++)
        sharp = Math.max(sharp, Math.abs(bend[j]));
      const step = Math.min(reach, .3 / sharp);
      pull[i] = wanted[at] - off;
      lo[i] = Math.max(-step, Math.min(step, (lowest[at] - off) / along));
      hi[i] = Math.max(lo[i], Math.min(step, (highest[at] - off) / along));
    }
    lo[0] = hi[0] = lo[N - 1] = hi[N - 1] = 0;
    const seq = (f: (i: number) => number, count: number) => Float64Array.from({ length: count }, (_, i) => f(i));
    const cap = tight * hh, turn = quick * hh * h;
    const change = (i: number) => (bend[i + 2] - bend[i + 1]) * hh;
    const shift = within(N, [
      { row: third, weight: () => 1 / turn ** 2, goal: i => -change(i) },
      { row: second, weight: () => .02 / cap ** 2, goal: i => -bend[i + 1] * hh },
      { row: [1], weight: () => .004 / room ** 2, goal: i => pull[i] }
    ], [
      { row: [1], lo, hi, rho: 1 },
      { row: second, lo: seq(i => -cap - bend[i + 1] * hh, N - 2), hi: seq(i => cap - bend[i + 1] * hh, N - 2), price: 300 / cap ** 2, rho: 10 / cap ** 2 },
      { row: third, lo: seq(i => -turn - change(i), N - 3), hi: seq(i => turn - change(i), N - 3), price: 60 / turn ** 2, rho: 3 / turn ** 2 }
    ], 240);
    line = even(line.map((p, i): XY => [p[0] + right[i][0] * shift[i], p[1] + right[i][1] * shift[i]]), STEP_M);
    if (shift.every(v => Math.abs(v) < .1))
      break;
  }
  line[0] = given[0];
  line[line.length - 1] = given[n - 1];
  const flaws = path.filter((p, i) => {
    if (!i || i === path.length - 1)
      return false;
    const a = path[i - 1], b = path[i + 1], area = Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0]));
    return area > 1 && dist(a, p) * dist(p, b) * dist(a, b) / (2 * area) < .5 / tight;
  });
  if (flaws.length)
    notes.push({ level: 'made', where: road.id, what: flaws.length + ' sharp corners of the given line made into curves', why: 'They turn at less than half of the radius for ' + speed + ' km/h' });
  return line;
}
