import { streets, homes, type Site } from './streets.ts';
import { plots } from './plots.ts';
import { hit, index, dist, inside } from '../geometry.ts';
import type { Atlas, Ground, Design, Feature, XY } from '../types.ts';
import { xy } from '../design/road.ts';
export function overlap(a: XY[], b: XY[]) {
  return inside(a[0], b) || inside(b[0], a) || a.some((p, i) => i && b.some((q, j) => j && hit(a[i - 1], p, b[j - 1], q)));
}
/** Half the size of a town: by its outline, or by the people who live there. */
const sizeOf = (town: Feature) => town.shape === 'Polygon' ? Math.sqrt(Math.abs(town.path.reduce((s, p, i) => i ? s + town.path[i - 1][0] * p[1] - p[0] * town.path[i - 1][1] : s, 0)) / 2 / Math.PI) * 1.25 : Math.max(120, Math.min(1000, Math.sqrt(town.p.population ?? 400) * 9));
/** Plans for towns of which the map gives a name and a size but no houses. */
export function settle(m: Atlas, g: Ground, d: Design): Feature[] {
  const out: Feature[] = [], houses = index(m.features.filter(f => f.layer === 'buildings'), f => [f.path[0]], 200);
  const lines = index([...m.features.filter(f => f.shape === 'LineString' && ['roads', 'railways', 'water'].includes(f.layer) && f.id !== d.roadId).flatMap(f => f.path.slice(1).map((b, i) => ({ a: f.path[i], b }))), ...d.stations.slice(1).map((q, i) => ({ a: xy(d.stations[i]), b: xy(q) }))], t => [t.a, t.b], 200);
  for (const [n, town] of m.features.filter(f => f.layer === 'places' && (f.p.population > 0 || f.shape === 'Polygon')).entries()) {
    const centre: XY = [0, 1].map(k => town.path.reduce((s, p) => s + p[k], 0) / town.path.length) as XY, radius = sizeOf(town);
    if (houses([centre], radius).filter(f => dist(f.path[0], centre) < radius).length > 5)
      continue;
    let at = 0;
    d.stations.forEach((q, i) => { if (dist(xy(q), centre) < dist(xy(d.stations[at]), centre)) at = i; });
    const q = d.stations[at], away = dist(xy(q), centre);
    // Only what can be seen from the road is planned.
    if (away > radius + 2500)
      continue;
    const onRoad = d.class !== 'motorway' && away < radius * .4, c = Math.cos(q.heading), s = Math.sin(q.heading), step = d.stations[1].s;
    const site: Site = {
      radius, onRoad, seed: (m.meta.seed ?? 1) * 31 + n, height: p => g.height(...p),
      place(u, v) {
        if (!onRoad)
          return [centre[0] + s * u + c * v, centre[1] + c * u - s * v];
        // Beside the road the rows of houses follow its bends.
        const i = Math.max(0, Math.min(d.stations.length - 1, at + Math.round(u / step))), t = d.stations[i], rest = u - (t.s - q.s);
        return [t.e + Math.sin(t.heading) * rest + Math.cos(t.heading) * v, t.n + Math.cos(t.heading) * rest - Math.sin(t.heading) * v];
      },
      free: p => g.water?.(...p) === undefined && (town.shape !== 'Polygon' || inside(p, town.path)) && (onRoad || !d.stations.some(t => Math.abs(t.e - p[0]) < 45 && Math.abs(t.n - p[1]) < 45)),
      open: (a, b) => !lines([a, b]).some(t => hit(a, b, t.a, t.b) && !(onRoad && dist(hit(a, b, t.a, t.b)!, xy(d.stations.reduce((x, y) => dist(xy(y), a) < dist(xy(x), a) ? y : x))) < 30))
    };
    const plan = streets(site), middle = onRoad ? xy(q) : centre;
    // The road through a town has houses along it like any other street.
    const front = onRoad ? [{ path: d.stations.filter(t => dist(xy(t), middle) < radius * .85).filter((_, i) => i % 4 === 0).map(xy), main: true, width: q.widthM + 4 }] : [];
    const plotsOf = homes(site, [...front, ...plan], middle), square: XY[] = [[-22, 14], [22, 14], [22, 48], [-22, 48], [-22, 14]].map(([u, v]) => site.place(u, v));
    if (plotsOf.length < 3)
      d.notes.push({ level: 'left-out', where: town.id, what: 'No plan for ' + (town.p.name ?? 'a town'), why: 'The ground is too steep or wet for its streets' });
    const add = (layer: string, id: string, shape: string, path: XY[], p: Feature['p']) => out.push({ layer, id: town.id + '-' + id, shape, path, p });
    const open = radius > 200 && square.every(p => site.free(p));
    if (open)
      add('land-use', 'square', 'Polygon', square, { use: 'recreation_ground', place: 'square' });
    plan.forEach((v, i) => add('streets', 'street-' + i, 'LineString', v.path, { kind: v.main ? 'tertiary' : 'residential', widthM: v.main ? 9 : 6 }));
    let school = radius < 300;
    plotsOf.forEach((v, i) => {
      if (open && overlap(v.path, square))
        return;
      const size = dist(v.path[0], middle) / radius;
      const use = !school && size > .4 && size < .7 ? 'school' : v.use;
      school ||= use === 'school';
      add('buildings', 'plot-' + i, 'Polygon', v.path, { use, levels: v.levels });
    });
    // A town off the road is joined to it, unless a motorway passes by.
    if (!onRoad && d.class !== 'motorway' && plan.length) {
      const near = plan.flatMap(v => v.path).reduce((a, b) => dist(a, xy(q)) < dist(b, xy(q)) ? a : b);
      add('streets', 'approach', 'LineString', [near, xy(q)], { kind: 'tertiary', widthM: 7 });
    }
  }
  return out;
}
/** The houses of the map and of the towns made here, each where it can stand. */
export function towns(m: Atlas, g: Ground, d: Design, make = true): Atlas {
  const all = make ? [...m.features, ...settle(m, g, d)] : m.features;
  const features = all.filter(f => f.layer !== 'buildings'), houses = all.filter(f => f.layer === 'buildings');
  const settled = plots(houses, features, g, d);
  d.notes.push(...settled.notes);
  return { ...m, features: [...features, ...settled.houses] };
}
