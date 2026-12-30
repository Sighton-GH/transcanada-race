import { circle, frontage as beside, rampProfile, sideLevels } from './layout.ts';
import { separation } from './clearance.ts';
import { appraise, diagonal, loop, slip, type Place, type Way } from './ramps.ts';
import { dense, xy } from '../design/road.ts';
import { rules } from '../design/rules.ts';
import type { Atlas, Design, Ground, Feature, Station, XY } from '../types.ts';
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
const homes = ['residential', 'living_street', 'unclassified', 'road'];
/** The road with its crossing turned: one that runs almost along the made road would need a bridge hundreds of metres long. */
function straighter(m: Atlas, d: Design): Atlas {
  const a = d.stations, bent = new Map<Feature, XY[]>();
  const lateral = (p: XY, i: number) => (p[0] - a[i].e) * Math.cos(a[i].heading) - (p[1] - a[i].n) * Math.sin(a[i].heading);
  const all = meetings(m, d);
  for (const f of new Set(all.map(v => v.f))) {
    if (f.layer === 'railways' || f.p.class === 'motorway')
      continue;
    const own = all.filter(v => v.f === f).sort((x, y) => x.piece - y.piece || dist(f.path[x.piece], x.p) - dist(f.path[y.piece], y.p));
    if (own.length === 2 && Math.abs(own[0].i - own[1].i) < 25 && !own.some(v => v.mark)) {
      // Over and at once back again: it stays on the side it came from.
      const [u, v] = own, side = Math.sign(lateral(f.path[u.piece], u.i)) || 1, off = side * Math.max(24, a[u.i].widthM / 2 + 16), far = (p: XY, i: number) => lateral(p, i) * side > Math.abs(off) + 3;
      bent.set(f, rounded([...f.path.slice(0, u.piece + 1).filter(p => far(p, u.i)), ...beside(a, u.i, v.i, off), ...f.path.slice(v.piece + 1).filter(p => far(p, v.i))]));
      continue;
    }
    if (own.length !== 1 || own[0].angleDeg > 40 || own[0].mark || d.class !== 'motorway')
      continue;
    const v = own[0], q = a[v.i], before = f.path.slice(0, v.piece + 1), after = f.path.slice(v.piece + 1), side = Math.sign(lateral(before.at(-1)!, v.i)) || -1;
    const across = (o: number): XY => [v.p[0] + Math.cos(q.heading) * o, v.p[1] - Math.sin(q.heading) * o], keep = (list: XY[], o: number) => list.filter(p => lateral(p, v.i) * o > 55 || dist(p, v.p) > 260);
    const middle = [across(side * 70), across(side * 35), v.p, across(-side * 35), across(-side * 70)];
    bent.set(f, rounded([...keep(before, side), ...middle, ...keep(after, -side)]));
  }
  if (!bent.size)
    return m;
  for (const f of bent.keys())
    d.notes.push({ level: 'made', where: f.id, what: 'Crossing turned', why: 'It ran almost along the road, or over it and back' });
  for (const [f, path] of bent)
    if (path.length < 2)
      d.notes.push({ level: 'left-out', where: f.id, what: 'Hook of a street', why: 'It only reached over the road and back' });
  return { ...m, features: m.features.flatMap(f => bent.has(f) ? bent.get(f)!.length < 2 ? [] : [{ ...f, path: bent.get(f)! }] : [f]) };
}
/**
 * A motorway has no crossing on the level. A farm lane every few hundred metres can't all have a bridge: one in every
 * one or two kilometres gets it, the best road among them, and the others are led there beside the motorway. In a town
 * the streets between two bridges share them in the same way.
 */
function share(list: Meeting[], d: Design) {
  const a = d.stations, once = (v: Meeting) => list.filter(o => o.f === v.f).length === 1;
  const small = list.filter(v => (d.class === 'motorway' || v.f.p.class === 'motorway') && [...lanes, ...homes].includes(v.f.p.kind) && !v.mark && once(v) && v.f.layer !== 'railways');
  const last = a.at(-1)!.s, bridges = list.filter(v => a[v.i].s >= 60 && a[v.i].s <= last - 60 && ['over', 'under', 'ramps'].includes(v.how) && !small.includes(v) && v.f.layer !== 'railways');
  // Streets of a town come before lanes in the choice of what gets a bridge.
  for (const v of list)
    if (a[v.i].s < 60 || a[v.i].s > last - 60) {
      // At the very ends of the built road there is no room for a bridge.
      v.how = 'ends';
      v.hub = v;
    }
  for (const v of small.filter(v => v.how !== 'ends').sort((x, y) => Number(lanes.includes(x.f.p.kind)) - Number(lanes.includes(y.f.p.kind)) || x.i - y.i)) {
    const s = a[v.i].s, hub = bridges.filter(b => Math.abs(a[b.i].s - s) < (lanes.includes(v.f.p.kind) ? 900 : 400)).sort((x, y) => Math.abs(a[x.i].s - s) - Math.abs(a[y.i].s - s))[0];
    if (hub) {
      v.how = 'ends';
      v.hub = hub;
    }
    else
      bridges.push(v);
  }
}
export function junctions(given: Atlas, d: Design, g: Ground): Atlas {
  const m = straighter(given, d), r = rules(m), a = d.stations, list = meetings(m, d), made: Feature[] = [], replace = new Map<Feature, Feature[]>();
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
    // On the level the two roads share a point, which tells the game that they meet. Above or below each other they must not.
    for (const v of own) {
      const near = dist(xy(a[v.i - 1]), v.p) < dist(xy(a[v.i]), v.p) ? v.i - 1 : v.i;
      v.p = v.how === 'level' ? xy(a[near]) : [v.p[0] + .013, v.p[1] + .007];
    }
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
  /** The share of a turning lane's width at each station: crossings close together share one. */
  const bay = a.map(() => 0), turning = new Set<Station>();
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
        if (form === 'turn' && ds >= 15 && ds <= 65)
          turning.add(w);
      }
      // Room for those who turn off: it comes over 55 m, reaches past the crossing and goes over 50 m.
      if (form === 'turn')
        a.forEach((w, k) => { bay[k] = Math.max(bay[k], clamp(Math.min((q.s + 60 - w.s) / 50, (w.s - q.s + 120) / 55))); });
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
  a.forEach((w, k) => {
    w.widthM += 3.3 * bay[k];
    if (turning.has(w))
      w.lanes++;
  });
  // Then the lanes that end here and go on beside the made road to the next bridge. The nearest reaches the bridge road
  // itself, the next one joins the nearest, so that one lane serves them all.
  const lateral = (p: XY, i: number) => (p[0] - a[i].e) * Math.cos(a[i].heading) - (p[1] - a[i].n) * Math.sin(a[i].heading);
  const nearest = new Map<string, { path: XY[]; heights: number[]; i: number }>();
  for (const v of list.filter(v => v.how === 'ends' && v.hub).sort((x, y) => Math.abs(x.i - x.hub!.i) - Math.abs(y.i - y.hub!.i))) {
    const hub = v.hub!, bridge = roads.get(hub), q = a[v.i], parts: Feature[] = [];
    for (const [j, part] of [v.f.path.slice(0, v.piece + 1), v.f.path.slice(v.piece + 1).reverse()].entries()) {
      const side = Math.sign(lateral(part.at(-1)!, v.i)) || (j ? 1 : -1), off = side * Math.max(26, q.widthM / 2 + 18), out = Math.abs(off);
      const kept = part.filter(w => lateral(w, v.i) * side > out + 4);
      // A lane that ended at the road's own verge has nothing left to lead anywhere.
      if (!kept.length)
        continue;
      const key = [roads.has(hub) ? hub.f.id : '', hub.i, side, Math.sign(v.i - hub.i)].join(), first = nearest.get(key), to = first ?? (bridge && { path: bridge.path, heights: bridge.heights, i: hub.i });
      const turn: XY = [v.p[0] + Math.cos(q.heading) * off, v.p[1] - Math.sin(q.heading) * off];
      let end = -1, best = Infinity;
      to?.path.forEach((w, k) => {
        const l = lateral(w, to.i) * side, miss = first ? dist(w, [a[to.i].e + Math.cos(a[to.i].heading) * off, a[to.i].n - Math.sin(a[to.i].heading) * off]) : l > 24 ? Math.abs(l - 60) : Infinity;
        if (miss < best) {
          best = miss;
          end = k;
        }
      });
      const goal = to && end >= 0 && best < 60 ? to.path[end] : undefined;
      if (!goal)
        d.notes.push({ level: 'left-out', where: v.f.id, what: 'Way to the next bridge', why: hub === v ? 'The built road begins or ends here' : 'The bridge road does not reach this side' });
      const path = dense(rounded([...kept, turn, ...(goal ? [...beside(a, v.i, to!.i, off), goal] : [])]), 10), heights = sideLevels(path, w => g.height(...w), goal ? [{ node: path.length - 1, z: to!.heights[end], flat: 4 }] : [], .1);
      if (goal)
        path[path.length - 1] = goal;
      nearest.set(key, { path, heights, i: v.i });
      parts.push({ ...v.f, id: v.f.id + '-access-' + j, path, p: { ...v.f.p, heights, highway: lanes.includes(v.f.p.kind) ? 'service' : 'residential', bridge: false } });
    }
    replace.set(v.f, parts);
    if (!parts.length)
      d.notes.push({ level: 'left-out', where: v.f.id, what: 'Stump of a lane', why: 'It only reached across the road' });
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
