import { covers, type Atlas, type Note, type XY } from './types.ts';
import { dist, index, nearest, sample } from './geometry.ts';
const shapes: Record<string, string[]> = {
  roads: ['LineString'], railways: ['LineString'], streets: ['LineString'], water: ['LineString', 'Polygon'], coast: ['Polygon'], buildings: ['Polygon'], cover: ['Polygon'], 'land-use': ['Polygon'], places: ['Point', 'Polygon'], crossings: ['Point']
};
const words: Record<string, string[]> = { water: ['river', 'creek', 'canal', 'sea', 'lake'], coast: ['land', 'sea'], crossings: ['over', 'under', 'level', 'river'] };
export function inspect(m: Atlas): Note[] {
  const notes: Note[] = [];
  const add = (level: Note['level'], where: string, what: string, why: string) => notes.push({ level, where, what, why });
  const ids = new Set<string>();
  const segments = m.features.filter(f => f.shape === 'LineString').flatMap(f => f.path.slice(1).map((b, i) => ({ a: f.path[i], b, f })));
  const near = index(segments, t => [t.a, t.b], 150);
  for (const f of m.features) {
    const { p, id, path, layer, shape } = f;
    const key = layer + '/' + id;
    if (ids.has(key))
      add(layer === 'roads' ? 'stop' : 'note', key, 'Repeated identifier', 'Give every feature in this layer its own id');
    ids.add(key);
    if (shapes[layer] && !shapes[layer].includes(shape))
      add(layer === 'roads' ? 'stop' : 'left-out', key, 'Unexpected ' + shape, 'Draw a ' + shapes[layer].join(' or '));
    if (shape === 'Polygon' && (path.length < 4 || dist(path[0], path.at(-1)!) > .001))
      add('note', key, 'Open or short outline', 'Close the ring with at least three corners');
    if (words[layer] && !words[layer].includes(p.kind))
      add('default', key, 'Unknown kind ' + String(p.kind), 'Choose ' + words[layer].join(', '));
    if (layer === 'crossings') {
      const touches = new Set(near(path, 20).filter(t => dist(path[0], nearest(path[0], t.a, t.b)) <= 20).map(t => t.f));
      if (touches.size < 2)
        add('note', key, 'Only ' + touches.size + ' lines within 20 m', 'Move the mark to the crossing or supply its partner');
    }
    if (layer === 'roads' || layer === 'streets') {
      if (p.widthM == null)
        add('default', key, 'Missing pavement width', 'Using ' + (layer === 'roads' ? 7.4 * (p.lanesEachWay ?? 1) : 6) + ' m');
      for (const q of [path[0], path.at(-1)!]) {
        let gap = Infinity, other = '';
        for (const t of near([q], 5))
          if (t.f !== f && ['roads', 'streets'].includes(t.f.layer)) {
            const r = dist(q, nearest(q, t.a, t.b));
            if (r < gap) {
              gap = r;
              other = t.f.id;
            }
          }
        if (gap > .05 && gap < 5)
          add('note', key, 'Stops ' + gap.toFixed(2) + ' m from ' + other, 'Snap these two roads together if they meet');
      }
    }
    if (layer === 'roads') {
      const length = path.reduce((s, q, i) => i ? s + dist(q, path[i - 1]) : 0, 0);
      for (const b of m.meta.build ?? [])
        if (b.road === id) {
          const from = b.fromM ?? 0, to = b.toM ?? length;
          if (!(Number.isFinite(from) && Number.isFinite(to) && from >= 0 && from < to && from < length))
            add('stop', id, 'Invalid interval ' + from + ' to ' + to + ' m', 'Choose a section of the ' + length.toFixed(1) + ' m line');
          else if (to > length + 1)
            add('note', id, 'End exceeds line by ' + (to - length).toFixed(1) + ' m', 'Using the last vertex');
        }
      if (p.widthM > 60 || p.widthM < 2 && p.widthM != null || p.widthM == null && p.lanesEachWay * 7.4 > 60)
        add('stop', key, 'Width outside 2–60 m', 'Check the lane count and metres');
      if (p.designSpeedKmh != null && (!Number.isFinite(p.designSpeedKmh) || p.designSpeedKmh < 5 || p.designSpeedKmh > 250))
        add('stop', key, 'Invalid design speed', 'Use 5–250 km/h');
    }
  }
  for (const [i, g] of m.cover.entries()) {
    const seen = new Set<number>();
    for (let k = 0; k < g.values.length; k++)
      seen.add(g.values[k]);
    for (const code of seen)
      if (code !== g.nodata && !covers.includes(g.legend?.[code] ?? ''))
        add('default', 'cover grid ' + (i + 1), 'Unrecognised code ' + code, 'Supply a legend entry or use grassland');
  }
  // Test the competing row orientation against independent heights and directed streams.
  for (const [i, g] of m.grids.entries()) {
    let direct = 0, flipped = 0, n = 0;
    const reflect = (p: XY): XY => [p[0], 2 * g.north - (g.rows - 1) * (g.dy ?? g.cell) - p[1]];
    for (const f of m.features) {
      if (!f.p.heights && f.layer !== 'water')
        continue;
      for (let j = 0; j < f.path.length; j++) {
        const q = f.path[j], z = sample(g, ...q), alt = sample(g, ...reflect(q));
        if (!Number.isFinite(z + alt))
          continue;
        const h = f.p.heights?.[j];
        if (Number.isFinite(h)) {
          direct += Math.abs(z - h);
          flipped += Math.abs(alt - h);
          n++;
        }
        else if (j && f.layer === 'water' && f.shape === 'LineString') {
          const a = sample(g, ...f.path[j - 1]), b = sample(g, ...reflect(f.path[j - 1]));
          if (Number.isFinite(a + b)) {
            direct += Math.max(0, z - a);
            flipped += Math.max(0, alt - b);
            n++;
          }
        }
      }
    }
    if (n >= 3 && direct > Math.max(n * 2, flipped * 3))
      add('note', 'ground grid ' + (i + 1), 'Reversing rows reduces height error by ' + Math.round(direct - flipped) + ' m over ' + n + ' samples', 'Check the north edge and stream direction');
  }
  return notes;
}
