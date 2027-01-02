import { expect, it } from 'vitest';
import { linkPlans, linkPoint } from '../src/world/road-links';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { drawnTiles } from './support/ground-tiles';
import { placed } from './support/link-clearance';

it('retains the asphalt of the mapped Pacific Way exit lane on the existing physical deck', async () => {
  const { race, tiles } = await drawnTiles([[441250, 442250]]);
  const section = race.sections.find(s => s.startM <= 441750 && s.endM >= 441750)!;
  const route = section.world.route, move = route.frame.transformTo(race.route.frame);
  const group = linkPlans(route, 441000 - section.offsetM, 442500 - section.offsetM).find(g => g.spec.id === '367-77557')!;
  const link = group.links.find(l => l.spec.id === 'r15')!;
  const surfaces = (kind: string) => tiles.flatMap(t => t.surfaces.filter(s => s.kind === kind).map(s => ({ positions: placed(s.positions, t.anchor), indices: s.indices })));
  const road = new SurfaceSampler(surfaces('road'), 12), gravel = new SurfaceSampler(surfaces('shoulder'), 12);
  let samples = 0, missing = 0, double = 0, heightError = 0;
  for (let i = 1; i < link.rows.length; i++) {
    const a = link.rows[i - 1]!, b = link.rows[i]!, n = Math.ceil((b.u - a.u) / .4);
    for (let k = 0; k < n; k++) {
      const f = k / n, u = a.u + (b.u - a.u) * f;
      if (u < 206.47 || u > 221.06) continue;
      const A = linkPoint(a, (a.laneLeft + a.laneRight) / 2), B = linkPoint(b, (b.laneLeft + b.laneRight) / 2);
      const p = move.point({ x: A[0] + (B[0] - A[0]) * f, y: A[1] + (B[1] - A[1]) * f, z: A[2] + (B[2] - A[2]) * f });
      samples++;
      const h = road.sampleHeight(p.x, p.z, p.y - .5, p.y + .5);
      if (h === undefined) { missing++; continue; }
      heightError = Math.max(heightError, Math.abs(h - p.y));
      const sh = gravel.sampleHeight(p.x, p.z, h - .005, h + .005);
      if (sh !== undefined) double++;
    }
  }
  expect(samples).toBeGreaterThanOrEqual(38);
  expect(missing).toBe(0);
  expect(double).toBe(0);
  expect(heightError).toBeLessThan(.15);
}, 120000);
