import { watershed, ocean } from './drainage.ts';
import { smooth } from './e.ts';
import { levels } from './river.ts';
import { plain } from './now.ts';
import { tributary } from './a.ts';
import { erosion } from './b.ts';
import { profile } from './c.ts';
import { hybrid } from './d.ts';
import type { Atlas, Ground, XY } from '../types.ts';
import { clamp, dist, nearest, index, inside } from '../geometry.ts';
export function ground(m: Atlas, mode: string): Ground {
  const base = plain(m, ['a', 'd', 'e'].includes(mode) ? smooth : undefined);
  if (mode === 'now' || mode === 'e')
    return base;
  const erode = erosion(base);
  const segments = m.features.filter(f => ['roads', 'water', 'coast'].includes(f.layer)).flatMap(f => {
    let length = 0;
    const river = f.layer === 'water' && f.shape === 'LineString' ? levels(f, base) : undefined;
    if (river?.misses)
      m.notes.push({
        level: 'note', where: f.id, what: river.misses + ' river samples outside ' + river.tolerance + ' m tolerance', why: 'Check flow direction and local ground before carving'
      });
    const path = river?.path ?? f.path;
    return path.slice(1).map((b, i) => {
      const a = path[i], at = length;
      length += dist(a, b);
      const start = river?.fitted[i] ?? base.height(...a), end = river?.fitted[i + 1] ?? base.height(...b);
      return { a, b, at, f, start, end };
    });
  });
  const near = index(segments, v => [v.a, v.b], 500);
  const channel = mode === 'a' || mode === 'd' ? watershed(m, base) : () => 0;
  const isSea = ocean(m);
  const coverAt = (x: number, y: number) => isSea([x, y]) ? 'sea' : base.cover(x, y);
  return {
    ...base, cover: coverAt, height(x, y) {
      const q: XY = [x, y], h = base.height(x, y), cell = base.cellM(x, y);
      if (!Number.isFinite(cell))
        return h;
      const grid = m.grids.find(v => v.cell === cell && x >= v.west - cell / 2 && x <= v.west + cell * (v.cols - .5) && y <= v.north + cell / 2 && y >= v.north - (v.dy ?? cell) * (v.rows - .5))!;
      if (!grid)
        return h;
      const u = (x - grid.west) / cell, v = (grid.north - y) / (grid.dy ?? cell);
      const lock = Math.min(1, Math.sin(Math.PI * u) ** 2 + Math.sin(Math.PI * v) ** 2);
      const slope = Math.hypot(base.height(x + 20, y) - base.height(x - 20, y), base.height(x, y + 20) - base.height(x, y - 20)) / 40;
      let road = Infinity, river = Infinity, coast = Infinity, along = x, bed = h, width = 0, waterline = NaN;
      for (const t of near([q], 500)) {
        const p = nearest(q, t.a, t.b), r = dist(q, p);
        if (t.f.layer === 'roads')
          road = Math.min(road, r);
        else if (t.f.layer === 'coast')
          coast = Math.min(coast, r);
        else if (t.f.shape === 'LineString' && r < river) {
          river = r;
          along = t.at + dist(t.a, p);
          width = t.f.p.widthM ?? Math.max(6, 3 * Math.sqrt(t.f.p.flowM3s ?? 0));
          const level = t.start + (t.end - t.start) * dist(t.a, p) / (dist(t.a, t.b) || 1);
          waterline = Math.abs(level - h) <= (t.f.p.maxLevelChangeM ?? 5) ? level : NaN;
          bed = Number.isFinite(waterline) ? level - Math.min(6, .5 + width * .06 + Math.cbrt(t.f.p.flowM3s ?? 0) * .12) : h;
        }
      }
      if (isSea(q))
        return Math.min(0, h);
      const style = m.styles.find(s => !s.ring || inside(q, s.ring)), cover = base.cover(x, y);
      const scale = (cover === 'farmland' ? .12 : cover === 'rock' ? 1.4 : 1) * clamp(slope * 18, .08, 4) * clamp((style?.climate?.rain ?? 1000) / 1000, .3, 2);
      const branch = channel(q) + tributary(along, Math.min(river, 500), m.meta.seed ?? 1) * clamp(1 - river / 500);
      const detail = mode === 'a' ? branch : mode === 'b' ? erode(x, y) : mode === 'c' ? profile(h, slope, (x + y * .3) / 180) : hybrid(branch, () => erode(x, y), road);
      let value = h + lock * scale * detail * clamp(coast / 80);
      if (Number.isFinite(waterline) && river >= width && river < width * 6 && slope < .18) {
        const bank = river - width, flood = waterline + .5 + bank * .012;
        const shelf = flood + Math.floor(bank / Math.max(12, width * 1.4)) * .8;
        value += lock * clamp(1 - bank / (width * 5)) * clamp(shelf - value, -2, 2);
      }
      if (river < width)
        return value + clamp(1 - river / width) * Math.min(0, bed - value);
      if (coast < 60) {
        const cliff = slope > .25 || cover === 'rock', target = cliff ? Math.min(h, coast * 3.5) : coast * .055;
        return value + (target - value) * lock * clamp(1 - coast / (cliff ? 12 : 60));
      }
      return value;
    }
  };
}
