import type { Atlas, Feature, Ground, Note, XY } from '../types.ts';
import { index, dist, nearest, hit, mix, inside, clamp } from '../geometry.ts';
import { pinned } from './resample.ts';
import { rules } from './rules.ts';
export function controls(m: Atlas, g: Ground, road: Feature, path: XY[], notes: Note[]) {
  const towns = index(m.features.filter(f => f.layer === 'buildings' || f.layer === 'places'), f => f.path, 160);
  const marks = m.features.filter(f => f.layer === 'crossings' && f.p.kind === 'level' && (!f.p.road || f.p.road === road.id)).map(f => f.path[0]);
  const roads = index(m.features.filter(f => f !== road && ['streets', 'roads'].includes(f.layer) && f.p.class !== 'motorway' && !f.p.bridge && !f.p.tunnel).flatMap(f => f.path.slice(1).map((b, i) => ({ a: f.path[i], b }))), s => [s.a, s.b], 200);
  if (road.p.class !== 'motorway')
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      for (const s of roads([a, b])) {
        const p = hit(a, b, s.a, s.b);
        if (p)
          marks.push(p);
      }
    }
  const pins = [...new Map(marks.map(p => [p.map(v => v.toFixed(3)).join(','), p])).values()];
  const pinnedPath = pinned(path, pins), locked = new Set(pins.map(String)), clean: XY[] = [path[0]];
  const limits = rules(m);
  for (let i = 1; i < pinnedPath.length; i++) {
    const a = clean.at(-1)!, b = pinnedPath[i], c = pinnedPath[i + 1];
    if (c && !locked.has(String(b)) && (dist(a, b) < .05 || dist(b, c) < .05 || dist(a, c) > 1 && Math.min(dist(a, b), dist(b, c)) < 25 && dist(b, nearest(b, a, c)) < 2)) {
      notes.push({ level: 'made', where: road.id + ' vertex ' + i, what: 'Removed short zigzag', why: 'Adjacent tangents within 2 m' });
      continue;
    }
    const length = dist(a, b);
    if (length >= 4000 && !road.p.straight) {
      const nx = (b[1] - a[1]) / length, ny = (a[0] - b[0]) / length;
      const count = Math.ceil(length / 350), start = g.height(...a), end = g.height(...b);
      const probes = Array.from({ length: count - 1 }, (_, j) => mix(a, b, (j + 1) / count));
      const relief = Math.max(...probes.map((p, j) => Math.abs(g.height(...p) - start - (end - start) * (j + 1) / count)));
      if (relief > 5) {
        const amplitude = Math.min(limits.shift[road.p.class] ?? 20, relief * 1.6, 70);
        const bend = (p: XY, j: number, k: number): XY => {
          const shift = k * amplitude * Math.sin(Math.PI * (j + 1) / count) ** 2;
          return [p[0] + shift * nx, p[1] + shift * ny];
        };
        const cost = (k: number) => probes.reduce((sum, p, j) => {
          const q = bend(p, j, k);
          return sum + Math.abs(g.height(...q) - start - (end - start) * (j + 1) / count) + (towns([q], 30).some(f => inside(q, f.path) || dist(q, f.path[0]) < 30) ? 1e6 : 0);
        }, 0);
        const sign = cost(1) < cost(-1) ? 1 : -1;
        if (cost(sign) < 1e6) {
          clean.push(...probes.map((p, j) => bend(p, j, sign)));
          notes.push({
            level: 'made', where: road.id + ' vertex ' + i, what: 'Rounded ' + Math.round(length) + ' m rolling tangent', why: 'Lower earthwork side'
          });
        }
      }
    }
    clean.push(b);
  }
  return { path: clean, pins, locked };
}
// Apply the shift envelope after fitting as well as before it. A tangent fit
// across a hairpin can otherwise cut farther into a block than its controls.
export function constrain(m: Atlas, road: Feature, source: XY[], line: XY[], locked: Set<string>, notes: Note[]) {
  const limit = rules(m).shift[road.p.class] ?? 20;
  const nearby = index(source.slice(1).map((b, i) => ({ a: source[i], b })), s => [s.a, s.b], 300);
  const houses = index(m.features.filter(f => f.layer === 'buildings'), f => f.path, 80);
  let limited = 0;
  const anchors = line.map((p, i) => {
    if (!i || i === line.length - 1 || locked.has(String(p)))
      return { foot: p, limit: 0 };
    let best = Infinity, foot = p;
    for (const s of nearby([p], limit + 250)) {
      const q = nearest(p, s.a, s.b), r = dist(p, q);
      if (r < best) {
        foot = q;
        best = r;
      }
    }
    const local = houses([foot], 85).some(f => dist(f.path[0], foot) < 85) ? 5 : limit;
    if (best > local)
      limited++;
    return { foot, limit: local };
  });
  const clip = (p: XY, i: number) => { const a = anchors[i], r = dist(a.foot, p); return !a.limit ? a.foot : r > a.limit ? mix(a.foot, p, a.limit / r) : p; };
  let points = line.map(clip);
  const half = (road.p.widthM ?? 7.4 * (road.p.lanesEachWay ?? 1)) / 2 + 2;
  for (let pass = 0; pass < 12; pass++) {
    points = points.map((p, i) => {
      if (!anchors[i].limit)
        return p;
      const prev = points[i - 1], next = points[i + 1], length = dist(prev, next);
      if (!length)
        return p;
      const normal: XY = [(next[1] - prev[1]) / length, (prev[0] - next[0]) / length];
      const obstacles = houses([prev, p, next], half + 10);
      const centre = mix(prev, next, .5), curvature = dist(p, centre);
      if (!obstacles.length && curvature < .09)
        return p;
      let best = p, cost = Infinity;
      for (const t of obstacles.length ? [0, -1, 1, -3, 3, -6, 6, -12, 12] : [0]) {
        const c: XY = [p[0] + t * normal[0], p[1] + t * normal[1]], q = clip(mix(c, centre, .25), i);
        let score = dist(q, centre) ** 2 + dist(q, line[i]) ** 2 * .035;
        for (const f of obstacles) {
          if (inside(q, f.path))
            score += 1e6;
          for (let j = 1; j < f.path.length; j++) {
            const a = f.path[j - 1], b = f.path[j], gap = dist(q, nearest(q, a, b));
            score += Math.max(0, half - gap) ** 2 * 100;
            if (hit(prev, q, a, b) || hit(q, next, a, b))
              score += 10000;
          }
        }
        if (score < cost) {
          best = q;
          cost = score;
        }
      }
      return best;
    });
  }
  if (limited)
    notes.push({ level: 'made', where: road.id, what: limited + ' stations constrained', why: 'Keep within local shift allowance' });
  return points;
}
