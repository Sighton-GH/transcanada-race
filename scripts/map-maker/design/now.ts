import { controls, constrain } from './controls.ts';
import { uniform, distanceTo } from './resample.ts';
import { supports } from './support.ts';
import { profile } from './profile.ts';
import { align } from './line.ts';
import { lay } from './line-d.ts';
import { radius } from './rules.ts';
import { speeds, type Atlas, type XY, type Ground, type Design, type Station, type Note } from '../types.ts';
import { mix, dist, clamp } from '../geometry.ts';
export const xy = (p: Station): XY => [p.e, p.n];
export function dense(path: XY[], step: number) {
  const out = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], n = Math.ceil(dist(a, b) / step);
    for (let j = 1; j <= n; j++)
      out.push(mix(a, b, j / n));
  }
  return out;
}
export function round(path: XY[]) {
  return path.flatMap((q, i) => !i || i === path.length - 1 ? [q] : [mix(q, path[i - 1], .25), mix(q, path[i + 1], .25)]);
}
export function design(m: Atlas, g: Ground, pick: Record<string, string>): Design {
  const spec = m.meta.build[0], road = m.features.find(f => f.id === spec.road && f.layer === 'roads')!, p = road.p;
  let at = 0;
  const path: XY[] = [];
  for (let i = 1; i < road.path.length; i++) {
    const a = road.path[i - 1], b = road.path[i], len = dist(a, b);
    const start = clamp(((spec.fromM ?? 0) - at) / len), end = clamp(((spec.toM ?? Infinity) - at) / len);
    if (end > start) {
      if (!path.length)
        path.push(mix(a, b, start));
      path.push(mix(a, b, end));
    }
    at += len;
  }
  if (path.length < 2)
    throw Error('Empty road interval');
  const lanes = 2 * (p.lanesEachWay ?? 1), speedKmh = p.designSpeedKmh ?? p.speedKmh ?? speeds[p.class] ?? 50;
  const notes: Note[] = [];
  const solved = pick.line === 'd';
  const marks = solved ? m.features.filter(f => f.layer === 'crossings' && f.p.kind === 'level' && (!f.p.road || f.p.road === road.id)).map(f => f.path[0]) : [];
  const control = solved ? { path, pins: marks, locked: new Set<string>() } : controls(m, g, road, path, notes);
  const fit = solved ? lay(m, g, road, path, speedKmh, marks, notes) : pick.line === 'now' ? round(round(dense(path, 80))) : align(m, g, pick.line === 'a' ? control.path : dense(control.path, 60), pick.line, p.class, speedKmh, control.locked);
  const sampled = solved ? fit : uniform(fit, control.locked);
  const line = pick.line === 'now' || solved ? sampled : uniform(constrain(m, road, path, sampled, control.locked, notes), control.locked);
  const distance = distanceTo(path);
  let s = 0;
  const stations: Station[] = line.map(([e, n], i) => {
    const a = line[Math.max(i - 1, 0)], b = line[Math.min(i + 1, line.length - 1)];
    s += dist(a, line[i]);
    const heading = Math.atan2(b[0] - a[0], b[1] - a[1]);
    const h = Math.atan2(b[0] - e, b[1] - n) - Math.atan2(e - a[0], n - a[1]);
    return {
      s, e, n, z: g.height(e, n), heading, curvature: i && i < line.length - 1 ? 2 * Math.sin(h) / (dist(a, b) || 1) : 0, fall: 0, widthM: p.widthM ?? 3.7 * lanes, lanes, speedKmh, structure: 'road'
    };
  });
  const d: Design = {
    roadId: road.id, class: Object.hasOwn(speeds, p.class) ? p.class : "local", stations, structures: [], crossings: [], moved: { mostM: 0, atS: 0 }, notes
  };
  const heights = stations.map(q => q.z);
  if (p.heights?.length === road.path.length) {
    let j = 1;
    const lengths = [0];
    for (let k = 1; k < road.path.length; k++)
      lengths.push(lengths[k - 1] + dist(road.path[k - 1], road.path[k]));
    const start = spec.fromM ?? 0, end = Math.min(lengths.at(-1)!, spec.toM ?? Infinity);
    for (const [i, q] of stations.entries()) {
      const at = start + (end - start) * q.s / stations.at(-1)!.s;
      while (j < lengths.length - 1 && lengths[j] < at)
        j++;
      const h = p.heights[j - 1], z = p.heights[j];
      if (Number.isFinite(h) && Number.isFinite(z))
        heights[i] = h + (z - h) * (at - lengths[j - 1]) / (lengths[j] - lengths[j - 1] || 1) - .35;
    }
  }
  for (const [i, q] of stations.entries()) {
    if (pick.line !== "now") {
      while (q.speedKmh > 10 && radius(q.speedKmh) * Math.abs(q.curvature) > 1)
        q.speedKmh -= 5;
      if (q.speedKmh < speedKmh && (!i || stations[i - 1].speedKmh !== q.speedKmh))
        d.notes.push({
          level: "made", where: "km " + (q.s / 1000).toFixed(3), what: "Bend speed " + q.speedKmh, why: "Limited radius"
        });
    }
    const window = heights.slice(Math.max(0, i - 4), i + 5);
    q.z = window.reduce((a, b) => a + b) / window.length + .35;
    const shift = distance(line[i]);
    if (shift > d.moved.mostM)
      d.moved = { mostM: shift, atS: q.s };
  }
  if (pick.line !== 'now') {
    // Carry a sharp turn's approach speed through short reverse bends.
    for (const dir of [-1, 1])
      for (let i = 1; i < stations.length; i++) {
        const j = dir === 1 ? i : stations.length - 1 - i, q = stations[j], prev = stations[j - dir];
        if (Math.abs(q.curvature) > .001 && Math.abs(prev.curvature) > .001)
          q.speedKmh = Math.min(q.speedKmh, Math.ceil(prev.speedKmh * Math.sqrt(1.5) / 5) * 5);
      }
  }
  profile(m, d, g, pick.profile);
  supports(m, d, g, pick.support);
  return d;
}
