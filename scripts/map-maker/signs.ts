import type { Atlas, Design, Props } from './types.ts';
import type { Plan } from './write-leg.ts';
import { sight } from './design/rules.ts';
import { dist, index } from './geometry.ts';
import { xy } from './design/road.ts';
import type { SurveyedSign, SurveyedSigns } from '../../src/world/surveyed-signs.ts';
import type { SignArt } from '../../src/world/road-signs.ts';
export function signPlan(m: Atlas, d: Design, plan: Plan) {
  const signs: Record<string, SurveyedSigns> = {}, paint: Props[] = [], sheet = m.styles[0]?.signs ?? { sheet: 'neutral', languages: ['en'], colour: 'green' };
  const towns = m.features.filter(f => f.layer === 'places' && f.p.name);
  const near = index(towns, f => [f.path[0]], 500);
  const names = new Map(m.features.map(f => [f.id, f.p]));
  const labels = (p: Props, id: string): string[] => [...new Set<string>((sheet.languages ?? ['en']).map((k: string) => String(p?.names?.[k] ?? p?.name ?? id)))];
  const limits = m.meta.choices?.limits ?? {};
  for (const [k, rows] of plan.parts.entries()) {
    const id = plan.spec.legs[k].routeId, offset = rows[0].s, end = rows.at(-1)!.s - offset, list: SurveyedSign[] = [];
    const put = (s: number, ...faces: SignArt[]) => list.push({ s: Math.max(0, Math.min(end, s)), side: 'R', mount: 'ground', faces, modelled: true });
    let speed = 0, lastGrade = -Infinity, lastCurve = -Infinity, nextKm = Math.ceil(offset / 1000);
    const seen = new Set<string>();
    for (const [i, q] of rows.entries()) {
      const s = q.s - offset, S = sight(q.speedKmh), prev = rows[Math.max(0, i - 1)];
      const town = near([xy(q)], 350).find(f => dist(f.path[0], xy(q)) <= 350);
      const junction = d.crossings.some(c => c.how === 'level' && Math.abs(c.s - q.s) < 100);
      if (town && !seen.has(town.id)) {
        seen.add(town.id);
        put(s, { kind: 'community', name: labels(town.p, town.id).join(' / ') });
      }
      const kmh = Math.min(q.speedKmh, limits[d.class] ?? Infinity, town ? 50 : Infinity, junction ? 40 : Infinity);
      if (kmh !== speed) {
        put(s, { kind: 'speed', kmh });
        speed = kmh;
      }
      if (q.s >= nextKm * 1000) {
        put(s, { kind: 'km-post', km: nextKm });
        if (nextKm % 5 === 0)
          put(s + 35, { kind: 'destinations', rows: [[plan.spec.legs[k].to, Math.ceil((end - s) / 1000) + ' km']] });
        nextKm++;
      }
      if (Math.abs(q.curvature) > .002 && s - lastCurve > 300) {
        put(s - S, { kind: 'warning', symbol: q.curvature > 0 ? 'curve-right' : 'curve-left' }, { kind: 'plate', lines: [kmh + ' km/h'] });
        lastCurve = s;
      }
      const grade = (q.z - prev.z) / (q.s - prev.s || 1);
      if (Math.abs(grade) > .05 && s - lastGrade > 500) {
        put(s - S, { kind: 'panel', colour: 'yellow', lines: [Math.round(grade * 100) + '%'] });
        lastGrade = s;
      }
      const pass = !junction && !town && Math.abs(q.curvature) * S * S < 12 && Math.abs(grade) < .04 && q.structure === 'road';
      if (!paint.length || paint.at(-1)?.pass !== pass || paint.at(-1)?.lanes !== q.lanes)
        paint.push({ s: q.s, pass, lanes: q.lanes, edge: 'solid', centre: pass ? 'broken' : 'solid' });
    }
    for (const c of d.crossings)
      if (c.s >= offset && c.s < offset + end) {
        put(c.s - offset - 150, {
          kind: 'panel', colour: sheet.colour ?? 'green', lines: labels(names.get(c.other) ?? {}, c.other), arrow: c.how === 'ramps' ? 'exit' : 'ahead'
        });
        if (c.how === 'level' || c.how === 'ramps')
          paint.push({ s: c.s - 45, arrow: 'right' });
      }
    for (const t of d.structures)
      if (t.over && t.from >= offset && t.from < offset + end)
        put(t.from - offset - 40, { kind: 'panel', colour: 'blue', lines: labels(names.get(t.over) ?? {}, t.over) });
    signs[id] = { exits: [], avalanchePaths: [], signs: list.sort((a, b) => a.s - b.s) };
  }
  return { signs, sheet, paint: paint.sort((a, b) => a.s - b.s) };
}
