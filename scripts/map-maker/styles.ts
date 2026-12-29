import { CROPS } from '../../src/world/land-classes.ts';
import { panels } from './design/panels.ts';
import type { Ground } from './types.ts';
import type { Atlas, Design } from './types.ts';
import type { Plan } from './write-leg.ts';
import type { RouteLook } from '../../src/world/styles/route.ts';
import { inside } from './geometry.ts';
import { REGIONS } from '../../src/world/styles/highway-1.ts';
export function active(m: Atlas, d: Design, plan: Plan, g?: Ground) {
  const { frameOrigin, generator, legs } = plan.spec;
  const look: RouteLook = {
    panels: g ? panels(m, d, plan, g) : undefined,
    crown: m.meta.standards?.crown ?? .02,
    bloom: m.styles[0]?.verge?.bloom ?? .15, water: { body: [.02, .05, .06], clear: 2, calm: .04, windy: .12, lap: .4, ice: 0, ...m.styles[0]?.water?.river }, title: legs[0].title, lat: frameOrigin.lat, lon: frameOrigin.lon, places: m.features.filter(f => f.layer === 'places' && f.p.name).slice(0, 8).map(f => f.p.name), traffic: m.meta.choices?.traffic?.perKm ?? m.styles[0]?.traffic?.perKm ?? 0, timezone: m.meta.frame.timezone ?? 'UTC', bands: []
  };
  generator.regions = [];
  for (const q of d.stations) {
    const s = m.styles.find(t => !t.ring || inside([q.e, q.n], t.ring)), id = s?.id ?? 'neutral', c = s?.climate;
    const last = look.bands.at(-1);
    if (last?.id === id && last) {
      last.end = q.s;
      continue;
    }
    if (last)
      generator.regionEndsKm.push(q.s / 1000);
    generator.regions.push(id);
    look.bands.push({
      id, end: q.s, rain: c?.rain ?? 750, temperatureC: c?.temperatureC ?? {}, snowLineM: c?.snowLineM ?? {}, wind: c?.wind ?? [1, 5]
    });
  }
  if (!m.styles.length)
    d.notes.push({
      level: 'default', where: 'styles', what: 'Neutral climate and existing vegetation', why: 'Supply a style folder'
    });
  return "import type {RouteLook} from './route'\nexport const look:RouteLook|undefined=" + JSON.stringify(look) + ";\nexport const banks:readonly number[][]=" + JSON.stringify(d.stations.map(q => [q.s, -Math.sign(q.curvature) * q.fall, q.fall])) + ";\n";
}
