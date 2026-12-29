import { library, foliage, gameCrop } from './warm.ts';
import { signPlan } from './signs.ts';
import { CROPS } from '../../src/world/land-classes.ts';
import { panels } from './design/panels.ts';
import type { Ground } from './types.ts';
import type { Atlas, Design } from './types.ts';
import type { Plan } from './write-leg.ts';
import type { RouteLook } from '../../src/world/styles/route.ts';
import { inside } from './geometry.ts';
import { REGIONS } from '../../src/world/styles/highway-1.ts';
export function routeStyle(m: Atlas, d: Design, plan: Plan, g?: Ground) {
  const { frameOrigin, generator, legs } = plan.spec;
  const { paint, sheet } = signPlan(m, d, plan);
  const markings: NonNullable<RouteLook['markings']> = {};
  for (const [i, rows] of plan.parts.entries()) {
    const offset = rows[0].s, end = rows.at(-1)!.s;
    const changes = paint.filter(p => p.pass != null && p.s <= end);
    const previous = changes.filter(p => p.s < offset).at(-1);
    markings[legs[i].routeId] = {
      arrows: paint.filter(p => p.arrow && p.s >= offset && p.s < end).map(p => p.s - offset), zones: [...(previous ? [previous] : []), ...changes.filter(p => p.s >= offset)].map(p => [Math.max(0, p.s - offset), Number(p.pass)])
    };
  }
  const look: RouteLook = {
    markings, sheet,
    panels: g ? panels(m, d, plan, g) : undefined,
    crown: m.meta.standards?.crown ?? .02,
    bloom: m.styles[0]?.verge?.bloom ?? .15, water: { body: [.02, .05, .06], clear: 2, calm: .04, windy: .12, lap: .4, ice: 0, ...m.styles[0]?.water?.river }, title: legs[0].title, lat: frameOrigin.lat, lon: frameOrigin.lon, places: m.features.filter(f => f.layer === 'places' && f.p.name).slice(0, 8).map(f => f.p.name), traffic: m.meta.choices?.traffic?.perKm ?? m.styles[0]?.traffic?.perKm ?? 0, timezone: m.meta.frame.timezone ?? 'UTC', bands: []
  };
  generator.regions = [];
  generator.regionEndsKm = [];
  for (const q of d.stations) {
    const s = m.styles.find(t => t.ring && inside([q.e, q.n], t.ring)) ?? m.styles.find(t => !t.ring), id = s?.id ?? 'neutral', c = s?.climate;
    const last = look.bands.at(-1);
    if (last?.id === id && last) {
      last.end = q.s;
      continue;
    }
    if (last)
      generator.regionEndsKm.push(q.s / 1000);
    generator.regions.push(id);
    const crops: Record<string, number> = {};
    for (const [k, v] of Object.entries(s?.crops ?? {}))
      if (CROPS.some(c => c === gameCrop(k)) && Number(v) > 0)
        crops[gameCrop(k)] = (crops[gameCrop(k)] ?? 0) + Number(v);
    const walls = s?.buildings?.[0]?.walls?.filter((v: string) => /^#[0-9a-f]{6}$/i.test(v)).map((v: string) => [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16)));
    look.bands.push({
      ...plan.geo([q.e, q.n]), ring: s?.ring?.map((p: [
        number,
        number
      ]) => { const v = plan.geo(p); return [v.lon, v.lat]; }),
      models: library(s), base: REGIONS.includes(s?.base) ? s!.base : REGIONS[(c?.rain ?? 750) < 400 ? 6 : 2], crops: Object.keys(crops).length ? crops : undefined, walls, animals: s?.animals ?? {}, trees: foliage(s), soil: s?.soil, soilRGB: /^#[0-9a-f]{6}$/i.test(s?.soil ?? '') ? [parseInt(s!.soil.slice(1, 3), 16), parseInt(s!.soil.slice(3, 5), 16), parseInt(s!.soil.slice(5, 7), 16)] : undefined, rock: s?.rock,
      id, end: q.s, rain: c?.rain ?? 750, temperatureC: c?.temperatureC ?? {}, snowLineM: c?.snowLineM ?? {}, wind: c?.wind ?? [1, 5]
    });
  }
  if (!m.styles.length)
    d.notes.push({
      level: 'default', where: 'styles', what: 'Neutral climate and existing vegetation', why: 'Supply a style folder'
    });
  return look;
}
export function active(m: Atlas, d: Design, plan: Plan, g?: Ground, look = routeStyle(m, d, plan, g)) {
  return "import type {RouteLook} from './route'\nexport const look:RouteLook|undefined=" + JSON.stringify(look) + " as RouteLook;\nexport const banks:readonly number[][]=" + JSON.stringify(d.stations.map(q => [q.s, -Math.sign(q.curvature) * q.fall, q.fall])) + ";\n";
}
