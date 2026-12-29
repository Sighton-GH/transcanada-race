import { circle, frontage, rampProfile, sideLevels } from './layout.ts';
import { separation } from './clearance.ts';
import { appraise, diagonal, loop, slip, type Place, type Way } from './ramps.ts';
import { dense, xy } from '../design/road.ts';
import { rules } from '../design/rules.ts';
import type { Atlas, Design, Ground, Feature, XY } from '../types.ts';
import { hit, dist, index, clamp } from '../geometry.ts';
interface Meeting {
  /** Station, place and the piece of the other road that is crossed. */
  i: number;
  p: XY;
  piece: number;
  f: Feature;
  mark?: Feature;
  how: 'over' | 'under' | 'level' | 'ends' | 'ramps';
  angleDeg: number;
  /** A lane that is led to the next bridge instead of getting one of its own. */
  hub?: Meeting;
}
const lanes = ['track', 'service', 'farm', 'lane', 'path', 'footway'];
const isMajor = (f: Feature) => f.layer === 'roads' || ['trunk', 'primary', 'secondary'].includes(f.p.kind);
/** Where other roads and railways cross the made one, in order along it. */
function meetings(m: Atlas, d: Design): Meeting[] {
  const lines = m.features.filter(f => ['streets', 'roads', 'railways'].includes(f.layer) && f.id !== d.roadId && f.shape === 'LineString'), out: Meeting[] = [];
  const near = index(lines.flatMap(f => f.path.slice(1).map((b, piece) => ({ a: f.path[piece], b, piece, f }))), v => [v.a, v.b], 200), marks = index(m.features.filter(f => f.layer === 'crossings'), f => f.path);
  const a = d.stations;
  for (let i = 1; i < a.length; i++) {
    const u = xy(a[i - 1]), v = xy(a[i]);
    for (const t of near([u, v])) {
      const p = hit(u, v, t.a, t.b);
      if (!p || out.some(o => o.f === t.f && dist(o.p, p) < 15))
        continue;
      const mark = marks([p], 18).find(o => dist(o.path[0], p) < 18);
      const angleDeg = Math.acos(clamp(Math.abs((v[0] - u[0]) * (t.b[0] - t.a[0]) + (v[1] - u[1]) * (t.b[1] - t.a[1])) / (dist(u, v) * dist(t.a, t.b) || 1))) * 180 / Math.PI;
      out.push({ i, p, piece: t.piece, f: t.f, mark, how: separation(d.class, t.f, mark), angleDeg });
    }
  }
  return out;
}
/**
 * A motorway has no crossing on the level. A farm lane every few hundred metres can't all have a bridge: one in every
 * one or two kilometres gets it, the best road among them, and the others are led there beside the motorway.
 */
function share(list: Meeting[], d: Design) {
  const a = d.stations, once = (v: Meeting) => list.filter(o => o.f === v.f).length === 1;
  const small = list.filter(v => (d.class === 'motorway' || v.f.p.class === 'motorway') && lanes.includes(v.f.p.kind) && !v.mark && once(v) && v.f.layer !== 'railways');
  const bridges = list.filter(v => ['over', 'under', 'ramps'].includes(v.how) && !small.includes(v) && v.f.layer !== 'railways');
  for (const v of small) {
    const s = a[v.i].s, hub = bridges.filter(b => Math.abs(a[b.i].s - s) < 900).sort((x, y) => Math.abs(a[x.i].s - s) - Math.abs(a[y.i].s - s))[0];
    if (hub) {
      v.how = 'ends';
      v.hub = hub;
    }
    else
      bridges.push(v);
  }
}
export function junctions(m: Atlas, d: Design, g: Ground): Atlas {
  const r = rules(m), a = d.stations, list = meetings(m, d), made: Feature[] = [], replace = new Map<Feature, Feature[]>();
  share(list, d);
  const roads = new Map<Meeting, { path: XY[]; heights: number[]; node: number }>();
  for (const v of list)
    d.crossings.push({ s: a[v.i].s, other: v.f.id, how: v.how, angleDeg: v.angleDeg, from: v.mark ? 'given' : 'made' });
  // First the roads that go over, under or across, each with the heights of all its crossings at once.
  for (const f of new Set(list.map(v => v.f))) {
    const own = list.filter(v => v.f === f && v.how !== 'ends').sort((x, y) => x.piece - y.piece || dist(f.path[x.piece], x.p) - dist(f.path[y.piece], y.p));
    if (!own.length)
      continue;
    let source = f.path;
    for (const v of [...own].reverse())
      source = [...source.slice(0, v.piece + 1), v.p, ...source.slice(v.piece + 1)];
    // A road that only just reaches the made one goes on across it, so that the far side can be reached as well.
    for (const v of own)
      if (v.how === 'ramps')
        for (const [end, before] of [[source[0], source[1]], [source.at(-1)!, source.at(-2)!]])
          if (dist(end, v.p) < 70) {
            const q = a[v.i], from = dist(before, v.p) > 2 ? before : source.find(w => dist(w, v.p) > 60) ?? before, l = dist(from, v.p) || 1, beyond: XY = [v.p[0] + (v.p[0] - from[0]) / l * 130, v.p[1] + (v.p[1] - from[1]) / l * 130];
            if (Math.abs(Math.sin(Math.atan2(beyond[0] - v.p[0], beyond[1] - v.p[1]) - q.heading)) > .4)
              source = end === source[0] ? [beyond, ...source.slice(1)] : [...source.slice(0, -1), beyond];
          }
    const path = dense(source.filter((w, j) => !j || dist(source[j - 1], w) > .05), 10), levels = own.map(v => {
      const q = a[v.i], up = (v.mark?.p.clearanceM ?? f.p.clearanceM ?? r.clearance[f.layer]) + 1;
      let node = 0;
      path.forEach((w, k) => { if (dist(w, v.p) < dist(path[node], v.p)) node = k; });
      return { node, z: q.z + (v.how === 'level' ? 0 : v.how === 'over' ? -up : up), flat: v.how === 'level' ? 7 : 20, v };
    });
    const heights = sideLevels(path, w => g.height(...w), levels, f.layer === 'railways' ? .02 : isMajor(f) ? .065 : .085), first = own[0].how;
    for (const l of levels)
      roads.set(l.v, { path, heights, node: l.node });
    const minor = lanes.includes(f.p.kind);
    replace.set(f, [{
      ...f, path, p: {
        ...f.p, heights, bridge: first === 'under' || first === 'ramps', tunnel: first === 'over', layer: first === 'level' ? 0 : first === 'over' ? -1 : 1, highway: f.layer === 'railways' ? undefined : minor ? 'track' : isMajor(f) ? 'secondary' : 'tertiary'
      }
    }]);
  }
  const judge = appraise(m, new Set([d.roadId, ...[...replace.keys()].map(f => f.id)])), taken: number[] = [];
  for (const v of list) {
    const { f, i } = v, q = a[i], road = roads.get(v);
    if (v.how === 'level') {
      const form = v.mark?.p.layout ?? f.p.junction ?? (isMajor(f) ? 'turn' : 'stop');
      replace.get(f)![0].p.control = form;
      if (form === 'roundabout')
        made.push(circle(f.id + '-circle-' + i, v.p, 16, q.z));
      for (let k = i; k >= 0 && q.s - a[k].s < 120; k--) {
        const w = a[k], ds = q.s - w.s;
        w.speedKmh = Math.min(w.speedKmh, form === 'roundabout' ? 25 : 60);
        if (form === 'turn') {
          w.widthM += 3.3 * clamp(Math.min(ds / 15, (120 - ds) / 55));
          if (ds >= 15 && ds <= 65)
            w.lanes++;
        }
      }
    }
    if (v.how !== 'ramps' || !road)
      continue;
    const place: Place = { stations: a, at: i, p: v.p, other: road.path, node: road.node }, form = v.mark?.p.layout ?? f.p.junction, crossing = d.class === 'motorway' && f.p.class === 'motorway' && form !== 'diamond';
    const ways: Way[] = [];
    for (const [x, y] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
      if (form === 'half-diamond' && y < 0)
        continue;
      if (crossing) {
        // Two motorways: nobody turns across the traffic, so each quarter has a wide turn and a loop inside it.
        for (const w of [slip(place, x, y, 300, 145) ?? slip(place, x, y, 230, 110), loop(place, x, y, 45)])
          if (w)
            ways.push(w);
        continue;
      }
      // The way out or in for this quarter, or a loop in the next quarter where this one is full.
      const options = [50, 65, 85, 40].map(far => diagonal(place, x, y, far));
      if (form !== 'half-diamond')
        options.push(...[45, 38].map(radius => loop(place, -x, y, radius)));
      const best = options.filter(w => w !== undefined).map(w => { const { cost, blocked } = judge(w); return { ...w, blocked, cost: cost + (w.kind === 'loop' ? form === 'partial-cloverleaf' ? 0 : 4 : 0) + 8 * taken.filter(k => Math.abs(k - w.from) < 8).length }; }).sort((u, w) => u.cost - w.cost)[0];
      if (!best) {
        d.notes.push({ level: 'left-out', where: f.id, what: 'Ramp ' + (x * y < 0 ? 'off' : 'on') + ' the ' + (y > 0 ? 'right' : 'left') + ' side', why: 'The road or the one it meets is too short here' });
        continue;
      }
      if (best.blocked)
        d.notes.push({ level: 'stop', where: f.id, what: 'Ramp over water or rails', why: 'Give this junction another place or layout' });
      ways.push(best);
    }
    for (const [n, w] of ways.entries()) {
      taken.push(w.from);
      const path = dense(w.path, 8), ends = [a[w.from].z, road.heights[w.to]], out = w.out ? path : path.slice().reverse();
      made.push({
        id: f.id + '-ramp-' + i + '-' + n, shape: 'LineString', layer: 'streets', path: out, p: {
          highway: 'motorway_link', oneway: 'yes', maxspeed: String(w.kmh), layout: w.kind, heights: w.out ? rampProfile(out, ends[0], ends[1]) : rampProfile(out, ends[1], ends[0])
        }
      });
      if (form === 'roundabout' && w.kind === 'diagonal' && w.out)
        made.push(circle(f.id + '-circle-' + i + '-' + n, road.path[w.to], 14, ends[1]));
    }
  }
  // Then the lanes that end here and go on beside the made road to the next bridge.
  for (const v of list) {
    if (v.how !== 'ends' || !v.hub)
      continue;
    const hub = v.hub, other = roads.get(hub), q = a[v.i];
    if (!other)
      continue;
    const lateral = (p: XY, i: number) => (p[0] - a[i].e) * Math.cos(a[i].heading) - (p[1] - a[i].n) * Math.sin(a[i].heading);
    const halves = [v.f.path.slice(0, v.piece + 1), v.f.path.slice(v.piece + 1).reverse()];
    replace.set(v.f, halves.flatMap((part, j): Feature[] => {
      const from = part.at(-1)!, side = Math.sign(lateral(from, v.i)) || (j ? 1 : -1), off = side * Math.max(26, q.widthM / 2 + 18);
      // It comes to the bridge road where that is still near the ground: past the ramps, a lane's length from the motorway.
      let end = -1;
      other.path.forEach((w, k) => { const l = lateral(w, hub.i) * side; if (l > 24 && (end < 0 || Math.abs(l - 60) < Math.abs(lateral(other.path[end], hub.i) * side - 60))) end = k; });
      if (end < 0)
        return [];
      const goal = other.path[end], kept = part.filter(w => lateral(w, v.i) * side > Math.abs(off) + 4), turn: XY = [v.p[0] + Math.cos(q.heading) * off, v.p[1] - Math.sin(q.heading) * off];
      const path = dense(rounded([...kept, turn, ...frontage(a, v.i, hub.i, off), goal]), 10);
      path[path.length - 1] = goal;
      return [{ ...v.f, id: v.f.id + '-access-' + j, path, p: { ...v.f.p, heights: sideLevels(path, w => g.height(...w), [{ node: path.length - 1, z: other.heights[end], flat: 4 }], .1), highway: 'service', bridge: false } }];
    }));
  }
  return { ...m, features: [...m.features.flatMap(f => replace.get(f) ?? [f]), ...made] };
}
/** Corners of a lane taken in a curve. */
function rounded(path: XY[]) {
  return path.flatMap((p, i): XY[] => {
    if (!i || i === path.length - 1)
      return [p];
    const cut = (o: XY): XY => { const l = dist(p, o), t = Math.min(.45, 12 / (l || 1)); return [p[0] + (o[0] - p[0]) * t, p[1] + (o[1] - p[1]) * t]; }, u = cut(path[i - 1]), v = cut(path[i + 1]);
    return [u, [(u[0] + v[0] + 2 * p[0]) / 4, (u[1] + v[1] + 2 * p[1]) / 4], v];
  });
}
