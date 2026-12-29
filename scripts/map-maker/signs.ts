import type { Atlas, Crossing, Design, Feature, Props, Station } from './types.ts';
import type { Plan } from './write-leg.ts';
import { rules, sight } from './design/rules.ts';
import { dist, index } from './geometry.ts';
import { xy } from './design/road.ts';
import type { SurveyedSign, SurveyedSigns } from '../../src/world/surveyed-signs.ts';
import type { SignArt } from '../../src/world/road-signs.ts';
const ten = (v: number) => Math.floor(v / 10) * 10;
/** The posted limit along the road: a class has one, towns and crossings lower it, and so does a run of bends half a kilometre long. A single bend has a warning instead. */
function limits(m: Atlas, d: Design, town: (q: Station) => boolean) {
  const a = d.stations, n = a.length, per = a.at(-1)!.s / (n - 1), reach = Math.max(1, Math.round(250 / per)), most = Math.min(Math.max(...a.map(q => q.speedKmh)), m.meta.choices?.limits?.[d.class] ?? Infinity);
  const run = (v: number[], best: (...v: number[]) => number) => v.map((_, i) => best(...v.slice(Math.max(0, i - reach), i + reach + 1)));
  const slow = run(run(a.map(q => q.speedKmh), Math.max), Math.min), level = d.crossings.filter(c => c.how === 'level');
  const out = a.map((q, i) => Math.max(20, ten(Math.min(most, slow[i], town(q) ? 50 : Infinity, level.some(c => Math.abs(c.s - q.s) < 150) ? Math.max(50, ten(most * .75)) : Infinity))));
  // No sign stands for less than 300 m: a short stretch takes the lower speed beside it.
  for (let i = 0, from = 0; i <= n; i++) {
    if (i < n && out[i] === out[from])
      continue;
    if (from && i < n && a[i - 1].s - a[from].s < 300 && out[from] > Math.min(out[from - 1], out[i]))
      out.fill(Math.min(out[from], Math.max(out[from - 1], out[i])), from, i);
    from = i;
  }
  return out;
}
/** Bends that ask for less than the limit: where they begin and end, to which side, and the speed for them. */
function bends(a: Station[], limit: number[]) {
  const out: { from: number; to: number; right: boolean; kmh: number }[] = [];
  for (const [i, q] of a.entries()) {
    if (q.speedKmh >= limit[i] && Math.abs(q.curvature) < .0035)
      continue;
    const last = out.at(-1), right = q.curvature > 0, kmh = Math.max(10, ten(Math.min(q.speedKmh, limit[i])));
    if (last && last.right === right && q.s - a[last.to].s < 60) {
      last.to = i;
      last.kmh = Math.min(last.kmh, kmh);
    }
    else if (Math.abs(q.curvature) > .001)
      out.push({ from: i, to: i, right, kmh });
  }
  return out.filter(b => a[b.to].s - a[b.from].s > 15);
}
/** Long slopes steeper than one in twenty. */
function hills(a: Station[]) {
  const out: { from: number; to: number; grade: number }[] = [];
  for (let i = 1; i < a.length; i++) {
    const grade = (a[i].z - a[i - 1].z) / (a[i].s - a[i - 1].s || 1), last = out.at(-1);
    if (Math.abs(grade) < .05)
      continue;
    if (last && Math.sign(last.grade) === Math.sign(grade) && a[i].s - a[last.to].s < 120) {
      last.to = i;
      if (Math.abs(grade) > Math.abs(last.grade))
        last.grade = grade;
    }
    else
      out.push({ from: i - 1, to: i, grade });
  }
  return out.filter(h => a[h.to].s - a[h.from].s > 200);
}
export function signPlan(m: Atlas, d: Design, plan: Plan) {
  const signs: Record<string, SurveyedSigns> = {}, sheet = m.styles[0]?.signs ?? { sheet: 'neutral', languages: ['en'], colour: 'green' }, colour = sheet.colour ?? 'green', a = d.stations, end = a.at(-1)!.s;
  const labels = (p?: Props): string[] => [...new Set<string>((sheet.languages ?? ['en']).map((k: string) => String(p?.names?.[k] ?? p?.name ?? '')))].filter(Boolean);
  const towns = m.features.filter(f => f.layer === 'places' && labels(f.p).length), near = index(towns, f => [f.path[0]], 500), byId = new Map(m.features.map(f => [f.id, f]));
  // What stands at each end of the road, and the towns on the way, each with its place along the road.
  const seen = new Map<Feature, { from: number; to: number }>();
  for (const q of a)
    for (const f of near([xy(q)], 350))
      if (dist(f.path[0], xy(q)) <= 350)
        seen.set(f, { from: seen.get(f)?.from ?? q.s, to: q.s });
  const inTown = [...seen.values()], town = (q: Station) => inTown.some(t => q.s >= t.from && q.s <= t.to);
  const limit = limits(m, d, town), stops = [...seen].map(([f, t]) => ({ name: labels(f.p).join(' / '), s: (t.from + t.to) / 2 })).sort((x, y) => x.s - y.s);
  const legsEnd = [{ name: plan.spec.legs[0].from as string | undefined, s: 0 }, { name: plan.spec.legs.at(-1)!.to as string | undefined, s: end }];
  const all: { s: number; sign: Omit<SurveyedSign, 's'> }[] = [];
  /** A sign for the traffic along the road, or against it. */
  const put = (s: number, against: boolean, ...faces: SignArt[]) => { if (s >= 0 && s <= end) all.push({ s, sign: { side: 'R', mount: 'ground', faces, modelled: true, ...(against && { against }) } }); };
  const goals = (s: number, against: boolean) => [...stops.filter(t => against ? t.s < s - 400 : t.s > s + 400).sort((x, y) => Math.abs(x.s - s) - Math.abs(y.s - s)).slice(0, 2), legsEnd[against ? 0 : 1]].filter((t, i, list) => t.name && list.findIndex(v => v.name === t.name) === i).slice(0, 2);
  for (const against of [false, true]) {
    const back = against ? -1 : 1;
    for (let i = against ? a.length - 1 : 0, last = 0; i >= 0 && i < a.length; i += back)
      if (limit[i] !== last) {
        put(a[i].s, against, { kind: 'speed', kmh: limit[i] });
        last = limit[i];
      }
    for (const b of bends(a, limit)) {
      const i = against ? b.to : b.from;
      put(a[i].s - back * Math.min(200, sight(a[i].speedKmh)), against, { kind: 'warning', symbol: b.right !== against ? 'curve-right' : 'curve-left' }, ...(b.kmh < limit[i] ? [{ kind: 'plate' as const, lines: [b.kmh + ' km/h'] }] : []));
    }
    for (const h of hills(a)) {
      const down = h.grade * back < 0, i = against ? h.to : h.from;
      put(a[i].s - back * 100, against, { kind: 'warning', symbol: 'grade' }, { kind: 'plate', lines: [Math.round(Math.abs(h.grade) * 100) + '% ' + (down ? 'down' : 'up')] });
    }
    for (const [f, t] of seen)
      put(against ? t.to : t.from, against, { kind: 'community', name: labels(f.p).join(' / ') });
    for (let s = against ? end - 700 : 700; s > 0 && s < end; s += back * 5000) {
      const rows = goals(s, against).map(t => [t.name!, Math.max(1, Math.round(Math.abs(t.s - s) / 1000)) + ' km'] as [string, string]);
      if (rows.length)
        put(s, against, { kind: 'destinations', rows });
    }
    for (const c of d.crossings) {
      const lines = labels(byId.get(c.other)?.p);
      if (!lines.length || !['level', 'ramps'].includes(c.how))
        continue;
      if (c.how === 'ramps')
        put(c.s - back * 1000, against, { kind: 'panel', colour, lines: [...lines, '1 km'] });
      put(c.s - back * (c.how === 'ramps' ? 420 : 180), against, { kind: 'panel', colour, lines, arrow: c.how === 'ramps' ? 'exit' : side(c, against) });
    }
    for (const t of d.structures) {
      const lines = t.kind === 'bridge' && t.over ? labels(byId.get(t.over)?.p) : [];
      if (lines.length)
        put(against ? t.to + 40 : t.from - 40, against, { kind: 'panel', colour: 'blue', lines });
    }
  }
  for (let km = 1; km * 1000 < end; km++)
    put(km * 1000, false, { kind: 'km-post', km });
  /** Which way the road that is met goes on: to one side only, or to both. */
  function side(c: Crossing, against: boolean) {
    const i = Math.min(a.length - 1, a.findIndex(q => q.s >= c.s)), q = a[i], path = byId.get(c.other)!.path, reach = (sign: number) => path.some(p => sign * ((p[0] - q.e) * Math.cos(q.heading) - (p[1] - q.n) * Math.sin(q.heading)) > 25);
    return reach(1) && reach(-1) ? 'ahead' as const : reach(1) !== against ? 'right' as const : 'left' as const;
  }
  for (const [k, rows] of plan.parts.entries()) {
    const from = rows[0].s, to = rows.at(-1)!.s;
    const list: SurveyedSign[] = all.filter(v => v.s >= from && (v.s < to || k === plan.parts.length - 1 && v.s <= to)).map(v => ({ s: v.s - from, ...v.sign })).sort((x, y) => x.s - y.s);
    // Each leg says the limit at its own beginning, so that the game knows it there.
    const start = limit[a.findIndex(q => q.s >= from)];
    if (!list.some(v => !v.against && v.s < 1 && v.faces[0].kind === 'speed'))
      list.unshift({ s: 0, side: 'R', mount: 'ground', faces: [{ kind: 'speed', kmh: start }], modelled: true });
    signs[plan.spec.legs[k].routeId] = { exits: [], avalanchePaths: [], signs: list };
  }
  // Paint: passing where there is sight for it on a road of one lane each way, arrows before a crossing on the level.
  const paint: Props[] = [], r = rules(m);
  for (const [i, q] of a.entries()) {
    const S = 1.6 * sight(q.speedKmh, r), grade = i ? (q.z - a[i - 1].z) / (q.s - a[i - 1].s || 1) : 0;
    const pass = d.class !== 'motorway' && q.lanes <= 2 && !town(q) && Math.abs(q.curvature) * S * S < 12 && Math.abs(grade) < .04 && q.structure === 'road' && !d.crossings.some(c => c.how === 'level' && Math.abs(c.s - q.s) < 100);
    if (paint.at(-1)?.pass !== pass || paint.at(-1)?.lanes !== q.lanes)
      paint.push({ s: q.s, pass, lanes: q.lanes, edge: 'solid', centre: pass ? 'broken' : 'solid' });
  }
  for (const c of d.crossings)
    if (c.how === 'level' && painted(byId.get(c.other)))
      paint.push({ s: c.s - 45, arrow: 'right' });
  return { signs, sheet, paint: paint.sort((x, y) => x.s - y.s) };
}
/** A crossing with a road of some size gets arrows; a farm track does not. */
const painted = (f?: Feature) => f && !['track', 'service', 'farm', 'path'].includes(f.p.kind);
