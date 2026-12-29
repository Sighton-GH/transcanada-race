import { clearance } from './cross/clearance.ts';
import { preservation } from './ground/retention.ts';
import type { Atlas, Ground, Design, Note } from './types.ts';
import { rules, sight, radius, transition } from './design/rules.ts';
import { dist, index, nearest } from './geometry.ts';
import { xy } from './design/road.ts';
export function audit(m: Atlas, mapped: Atlas, d: Design, g: Ground) {
  const a = d.stations, r = rules(m), steep = d.steep;
  const faults = new Map<string, {
    severity: number;
    note: Note;
  }>();
  function issue(s: number, what: string, why: string, severity: number) {
    if (severity > (faults.get(what)?.severity ?? 0))
      faults.set(what, { severity, note: { where: 'km ' + (s / 1000).toFixed(3), level: 'stop', what, why } });
  }
  const obstacles = index(mapped.features.filter(f => f.layer === 'buildings').flatMap(f => f.path.slice(1).map((b, i) => ({ a: f.path[i], b, id: f.id }))), v => [v.a, v.b]);
  const usual = r.grade[d.class] ?? .1;
  const passes = [60, 100, 140, 200].flatMap(speed => [-1, 1].map(direction => ({ speed, direction, minLoadG: 1, maxLateralG: 0, maxRollDeg: 0, jumpRiskM: 0, slideRiskM: 0 })));
  for (let i = 1; i < a.length; i++) {
    const q = a[i], p = a[i - 1], ds = q.s - p.s, grade = (q.z - p.z) / ds, k = Math.abs(q.curvature), limit = Math.max(steep?.[i] ?? 0, steep?.[i - 1] ?? 0, usual) + .001;
    if (!Number.isFinite(grade + q.fall + k) || ds > 12.001 || ds <= 0)
      issue(q.s, 'Invalid station', 'Check spacing and source points', 100);
    if (Math.abs(grade) > limit)
      issue(q.s, 'Grade ' + d.class, 'Lengthen approach', Math.abs(grade) / limit);
    if (k * radius(q.speedKmh, r.bank) > 1.01)
      issue(q.s, 'Radius', 'Reduce speed before bend', k * radius(q.speedKmh, r.bank));
    const rate = Math.abs(q.fall - p.fall) / ds, allowed = r.bank / Math.max(40, transition(q.speedKmh, radius(q.speedKmh), r.jerk));
    if (Math.abs(q.fall) > r.bank + .00001 || rate > allowed * 1.01)
      issue(q.s, 'Bank run-in', 'Start transition earlier', Math.max(1, rate / allowed));
    const prev = a[i - 2], vertical = prev ? 2 * (grade - (p.z - prev.z) / (p.s - prev.s)) / (q.s - prev.s) : 0;
    // The curve is at the station before, whose speed counts.
    const reach = sight(p.speedKmh, r), K = reach * reach / (vertical < 0 ? 658 : 120 + 3.5 * reach);
    if (Math.abs(vertical) * 100 * K > 1.02)
      issue(q.s, 'Sight distance', 'Flatten vertical curve', Math.abs(vertical) * 100 * K);
    for (const t of obstacles([xy(q)], 20))
      if (dist(xy(q), nearest(xy(q), t.a, t.b)) < q.widthM / 2 + 2)
        issue(q.s, 'Clear zone ' + t.id, 'Move building', 10);
    for (const pass of passes) {
      const v = pass.speed / 3.6, load = 1 + v * v * vertical / 9.81, side = Math.abs(v * v * q.curvature / 9.81 + q.fall);
      pass.minLoadG = Math.min(pass.minLoadG, load);
      pass.maxLateralG = Math.max(pass.maxLateralG, side);
      pass.maxRollDeg = Math.max(pass.maxRollDeg, Math.abs(Math.atan(q.fall) * 180 / Math.PI));
      if (load < 0)
        pass.jumpRiskM += ds;
      if (side > .85 * Math.max(0, load))
        pass.slideRiskM += ds;
    }
  }
  const max = r.shift[d.class] ?? 20;
  if (d.moved.mostM > max * 1.01)
    issue(d.moved.atS, 'Line shift', 'Reduce lateral search', d.moved.mostM / max);
  const terrain = preservation(m, g);
  if (terrain.maxChangeOutsideBeds > 1.01)
    issue(0, 'Survey drift', 'Check grid overlap, units and sea mask', terrain.maxChangeOutsideBeds);
  for (const t of terrain.coasts)
    if (t.shoreHeightM > 1)
      issue(0, 'Shore of ' + t.id + ' stands ' + t.shoreHeightM.toFixed(1) + ' m above the sea', 'Check the outline of the coast against the heights', 5);
  for (const t of terrain.rivers)
    if (t.worstBedRiseM > .25)
      issue(0, 'Rising channel ' + t.id, 'Check bed constraints and flow direction', t.worstBedRiseM);
  const source = m.features.find(f => f.id === d.roadId);
  const wanted = 2 * (source?.p.lanesEachWay ?? 1);
  for (const q of a)
    if (q.lanes < wanted || q.widthM < q.lanes * 2.5)
      issue(q.s, 'Lost lane', 'Check class width and taper', 8);
  const output = new Map(mapped.features.map(f => [f.id, f]));
  for (const f of m.features) {
    const next = output.get(f.id);
    if (next && next.path.length < Math.min(f.path.length, f.shape === 'Polygon' ? 4 : 2))
      issue(0, 'Incomplete ' + f.id, 'Inspect geometry after fitting', 8);
  }
  // What did not come through has to be named with a reason. Then it is no fault, unless it is more than a few.
  const kept = new Set(mapped.features.map(f => f.id.replace(/-access-[01]$/, ''))), named = new Set(d.notes.filter(n => n.level === 'left-out').map(n => n.where)), lost = new Map<string, number>();
  for (const f of m.features)
    if (!kept.has(f.id)) {
      lost.set(f.layer, (lost.get(f.layer) ?? 0) + 1);
      if (!named.has(f.id))
        issue(0, 'Missing ' + f.id, 'Review displaced feature', 5);
    }
  for (const [layer, n] of lost) {
    const all = m.features.filter(f => f.layer === layer).length;
    if (n > Math.max(3, all * .03))
      issue(0, n + ' of ' + all + ' ' + layer + ' left out', 'Too little room beside the road', 6);
  }
  return {
    faults: [...clearance(mapped, d), ...[...faults.values()].sort((a, b) => b.severity - a.severity).map(v => v.note)], terrain, kinematicEstimates: passes, autopilot: 'Not driven'
  };
}
