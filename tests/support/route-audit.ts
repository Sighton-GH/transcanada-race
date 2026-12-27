/**
 * Faults of the road and what stands beside it, found in the surfaces that the tiles really draw: things in the way of a
 * car, seams, steps and gaps in the pavement, ground on the road, and things that float or are buried.
 * Every fault names its place. tests/route-audit.test.ts says which stretches are looked at.
 */
import { FACE } from '../../src/world/land-things';
import { SurfaceSampler } from '../../src/world/surface-sampler';
import { drawnTiles, type DrawnTile } from './ground-tiles';
import { placed } from './link-clearance';

export interface RouteFault { what: string; km: number; /** Metres right of the highway's line. */ lateral: number; detail: string }
export interface RouteAudit { things: number; faults: RouteFault[] }

/** A car is this tall: what hangs higher does not stand in its way. */
const CAR_TOP_M = 3.2;
const WOOD = '102,91,78', POST = '146,150,152', STEEL = '138,142,146', LAMP = '150,154,156';

export async function auditRoute(from: number, to: number): Promise<RouteAudit> {
  const { race, tiles } = await drawnTiles([[from, to]]), faults: RouteFault[] = [], seen = new Set<string>(); let things = 0;
  const of = (kind: string) => tiles.flatMap((t: DrawnTile) => t.surfaces.filter(s => s.kind === kind).map(s => ({ positions: placed(s.positions, t.anchor), indices: s.indices })));
  const road = new SurfaceSampler(of('road'), 8), ground = new SurfaceSampler(of('terrain'), 8);
  let hint = from;
  const report = (what: string, x: number, z: number, detail: string, each = 12) => {
    const p = race.route.project(x, z, hint, 4000); if (p.chainage < from || p.chainage >= to) return;
    const key = `${what}:${Math.round(p.chainage / each)}:${Math.round(p.lateral / each)}`; if (seen.has(key)) return; seen.add(key);
    faults.push({ what, km: Math.round(p.chainage) / 1000, lateral: Math.round(p.lateral * 10) / 10, detail });
  };
  const lateralOf = (x: number, z: number) => race.route.project(x, z, hint, 4000).lateral;
  /** Height of a thing's part over the pavement below it, where a car would run into it. */
  const inTheWay = (x: number, y: number, z: number, high: number) => { const at = road.sample(x, z, y - CAR_TOP_M, y + high + .5); return at && y - at.height < CAR_TOP_M ? y - at.height : undefined; };

  for (const tile of tiles) {
    hint = (tile.interval[0] + tile.interval[1]) / 2; const { x: ax, y: ay, z: az } = tile.anchor, ground0 = tile.ground;
    for (const part of ground0?.things?.parts ?? []) {
      const { positions: p, colours: c, normals: n, coords, indices } = part;
      // Where lines end: one that stands on the end of another, as a cable on the pipe it comes out of, does not float.
      const ends = new Map<string, number>(), endAt = (v: number) => [0, 1, 2].map(i => Math.round(p[v * 3 + i]! * 50)).join();
      for (let t = 0; t + 2 < indices.length; t += 3) { const v = indices[t]!; if (c[v * 4 + 3] === FACE.line && coords[v * 4] === -1 && indices[t + 1] === v + 1 && indices[t + 2] === v + 2) for (const at of [endAt(v), endAt(v + 2)]) ends.set(at, (ends.get(at) ?? 0) + 1); }
      for (let t = 0; t + 2 < indices.length; t += 3) {
        const [a, b, d] = [indices[t]!, indices[t + 1]!, indices[t + 2]!], kind = c[a * 4 + 3]!, colour = `${c[a * 4]},${c[a * 4 + 1]},${c[a * 4 + 2]}`;
        if (kind === FACE.track || kind === FACE.lamp) continue;
        if (kind === FACE.line) {
          // Lines are four corners, two at each end: the first triangle has both ends.
          if (coords[a * 4] !== -1 || b !== a + 1 || d !== a + 2) continue;
          const x0 = p[a * 3]! + ax, y0 = p[a * 3 + 1]! + ay, z0 = p[a * 3 + 2]! + az, x1 = p[d * 3]! + ax, y1 = p[d * 3 + 1]! + ay, z1 = p[d * 3 + 2]! + az, up = Math.abs(n[a * 4 + 1]!) > 100 && Math.abs(y1 - y0) > .8;
          if (up) {
            things++; const foot = Math.min(y0, y1), high = Math.abs(y1 - y0), name = colour === WOOD ? 'pole' : colour === POST ? 'fence post' : colour === STEEL ? 'pylon' : colour === LAMP ? high > 11 ? 'highway lamp' : 'street lamp' : 'post';
            if (inTheWay(x0, foot, z0, high) !== undefined) report(`${name} on the pavement`, x0, z0, `${high.toFixed(1)} m high`, 4);
            // A leaning one, such as a guy wire, has its foot beside its top.
            const [fx, fz] = y1 < y0 ? [x1, z1] : [x0, z0], carried = ends.get(endAt(y1 < y0 ? d : a))! > 1, y = ground.sample(fx, fz, foot - 30, foot + high)?.height; if (y !== undefined && colour !== STEEL && !carried) { if (foot - y > .6) report(`${name} floats`, x0, z0, `${(foot - y).toFixed(1)} m over the ground`); else if (y - foot > 1.8) report(`${name} is buried`, x0, z0, `${(y - foot).toFixed(1)} m deep`); }
          } else { const m = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 2)); for (let k = 0; k <= m; k++) { const x = x0 + (x1 - x0) * k / m, y = y0 + (y1 - y0) * k / m, z = z0 + (z1 - z0) * k / m; if (inTheWay(x, y, z, 0) !== undefined) { report('wire or rail across the pavement', x, z, `colour ${colour}`); break; } } }
          continue;
        }
        // Walls and roofs: along their edges.
        for (const [q, r] of [[a, b], [b, d], [d, a]] as const) {
          const x0 = p[q * 3]! + ax, y0 = p[q * 3 + 1]! + ay, z0 = p[q * 3 + 2]! + az, dx = p[r * 3]! + ax - x0, dy = p[r * 3 + 1]! + ay - y0, dz = p[r * 3 + 2]! + az - z0, m = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 2));
          for (let k = 0; k <= m; k++) { const x = x0 + dx * k / m, y = y0 + dy * k / m, z = z0 + dz * k / m, over = road.sample(x, z, y - CAR_TOP_M, y + .02)?.height; if (over !== undefined && y - over > .12) { report('building or wall on the pavement', x, z, `colour ${colour}, face ${kind}, ${(y - over).toFixed(1)} m over it`); break; } }
        }
      }
    }
    for (const tree of ground0?.trees ?? []) {
      things++; const x = tree.x, z = tree.z, y = tree.y; if (inTheWay(x, y, z, 2) !== undefined) report('tree on the pavement', x, z, tree.species, 4);
      const g = ground.sample(x, z, y - 30, y + 8)?.height; if (g !== undefined && (g - y > (Math.abs(lateralOf(x, z)) > 100 ? 3 : .8) || y - g > .8)) report(g > y ? 'tree is buried' : 'tree floats', x, z, `${Math.abs(g - y).toFixed(1)} m`);
    }
    for (const part of ground0?.cards ?? []) for (let k = 0; k < part.positions.length; k += 12) { const x = part.positions[k]! + ax, y = part.positions[k + 1]! + ay, z = part.positions[k + 2]! + az; if (inTheWay(x, y, z, 1) !== undefined) report('tree picture on the pavement', x, z, `layer ${part.kind[k / 3 * 4]}`, 8); }
  }
  return { things, faults };
}
