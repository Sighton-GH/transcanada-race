/** What stands on or breaks the driven line of every mapped ramp and road: a corridor 2 m wide, looked at every metre. */
import type { Vec3 } from '../../src/world/geodesy';
import { linkPlans } from '../../src/world/road-links';
import { SurfaceSampler } from '../../src/world/surface-sampler';
import { drawnTiles, type DrawnTile } from './ground-tiles';
import { linkPath } from './link-driver';

const SOLID = ['terrain', 'shoulder', 'barrier', 'structure', 'building'] as const;
export interface Blocked { link: string; km: number; what: string; atM: number; heightM: number }
export interface Clearance { links: number; blocked: Blocked[] }

/** `stepM`: the height difference between a point's pavement and the line it is held against that still counts as one road. */
export async function linkClearance(from: number, to: number, stepM = .5): Promise<Clearance> {
  const { race, tiles } = await drawnTiles([[from, to]]), blocked: Blocked[] = [];
  const sampler = (kind: string) => new SurfaceSampler(tiles.flatMap((t: DrawnTile) => t.surfaces.filter(s => s.kind === kind).map(s => ({ positions: placed(s.positions, t.anchor), indices: s.indices }))), 8);
  const road = sampler('road'), solid = SOLID.map(kind => [kind, sampler(kind)] as const);
  let links = 0;
  for (const section of race.sections) {
    const route = section.world.route, move = route.frame.transformTo(race.route.frame);
    for (const plan of linkPlans(route, from - section.offsetM, to - section.offsetM)) for (const link of plan.links) {
      const middle = (link.fromM + link.toM) / 2 + section.offsetM;
      if (middle < from || middle >= to || link.spec.kind === 'path' || link.spec.kind === 'rail') continue;
      const path = linkPath(route, link).map(([x, y, z]) => move.point({ x, y, z })); if (path.length < 40) continue;
      links++;
      const seen = new Set<string>(), report = (what: string, atM: number, heightM: number) => { if (seen.has(what)) return; seen.add(what); blocked.push({ link: link.spec.id, km: Math.round(middle) / 1000, what, atM, heightM: Math.round(heightM * 100) / 100 }); };
      for (let i = 3; i < path.length - 3; i++) {
        const p = path[i]!, q = path[i + 1]!, l = Math.hypot(q.x - p.x, q.z - p.z) || 1, nx = (q.z - p.z) / l, nz = -(q.x - p.x) / l;
        for (const o of [-1, 0, 1]) {
          const x = p.x + nx * o, z = p.z + nz * o, at = (s: SurfaceSampler) => s.sample(x, z, p.y - .6, p.y + 2)?.height, here = at(road);
          if (here !== undefined && Math.abs(here - p.y) > stepM) report('step', i, here - p.y);
          for (const [kind, s] of solid) { const h = at(s); if (h !== undefined && h > p.y + (kind === 'shoulder' ? .3 : .15)) report(kind, i, h - p.y); }
        }
      }
    }
  }
  return { links, blocked };
}
export function placed(positions: Float32Array, anchor: Vec3): Float64Array {
  const out = new Float64Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) { out[i] = positions[i]! + anchor.x; out[i + 1] = positions[i + 1]! + anchor.y; out[i + 2] = positions[i + 2]! + anchor.z; }
  return out;
}
