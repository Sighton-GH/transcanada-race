import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildRoadMarkings, carriagewayLayout, FREEWAY_EDGE_WIDTH_M, LANE_DASH_M, LANE_DASH_PERIOD_M, tileMarkingSamples } from '../src/render/road-markings';
import type { Strip } from '../src/render/road-markings';
import { buildRoadGeometry, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { WorldRoute } from '../src/world/route';
import type { RoutePackage, RouteSample, WorldManifest } from '../src/world/route';

function loadActualRoute(): WorldRoute {
  for (const root of ['.', join('..', '..', '..', '..')]) {
    const manifestPath = join(root, 'public', 'world', 'route-manifest.json');
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as WorldManifest;
    const routePath = join(root, 'public', manifest.route.url.slice(1));
    if (!existsSync(routePath)) throw new Error(`Packaged development route missing: ${routePath}`);
    return new WorldRoute(JSON.parse(readFileSync(routePath, 'utf8')) as RoutePackage);
  }
  throw new Error('Packaged development excerpt unavailable');
}

function lateralOf(strip: Strip, vertex: number, row: RouteSample) {
  const x = strip.positions[vertex * 3]!, z = strip.positions[vertex * 3 + 2]!;
  return (x - row.x) * Math.cos(row.heading) - (z - row.z) * Math.sin(row.heading);
}

describe('divided-carriageway road markings', () => {
  it('lays out two lanes on 9.2 m and three on 12.8 m, inside the asphalt', () => {
    const two = carriagewayLayout(9.2), three = carriagewayLayout(12.8);
    expect(two.lanes).toBe(2); expect(three.lanes).toBe(3);
    for (const [layout, width] of [[two, 9.2], [three, 12.8]] as const) {
      expect(layout.leftEdgeM).toBeGreaterThan(-width / 2);
      expect(layout.rightEdgeM).toBeLessThan(width / 2);
      expect(layout.rightEdgeM - layout.leftEdgeM).toBeCloseTo(layout.lanes * layout.laneWidthM, 9);
      expect(layout.dividersM).toHaveLength(layout.lanes - 1);
      expect(width / 2 - layout.rightEdgeM).toBeGreaterThan(layout.leftEdgeM + width / 2);
    }
    expect(carriagewayLayout(7.2).lanes).toBe(2);
  });

  it('paints a yellow median line, a white outside line and dashed lane lines without mutating geography', () => {
    const route = loadActualRoute();
    const routeBefore = JSON.stringify(route.data.points);
    const samples = buildRoadGeometry(route).samples, samplesBefore = JSON.stringify(samples);
    const markings = buildRoadMarkings(samples);
    expect(JSON.stringify(samples)).toBe(samplesBefore);
    expect(JSON.stringify(route.data.points)).toBe(routeBefore);
    // One continuous yellow strip and one continuous white strip.
    expect(markings.center.positions.length).toBe(samples.length * 2 * 3);
    for (let i = 0; i < samples.length; i++) {
      const layout = carriagewayLayout(samples[i]!.width);
      expect(lateralOf(markings.center, i * 2, samples[i]!)).toBeCloseTo(layout.leftEdgeM - FREEWAY_EDGE_WIDTH_M / 2, 6);
      expect(lateralOf(markings.edges, i * 2 + 1, samples[i]!)).toBeCloseTo(layout.rightEdgeM + FREEWAY_EDGE_WIDTH_M / 2, 6);
      expect(markings.center.positions[i * 6 + 1]).toBeCloseTo(samples[i]!.y + ROAD_SURFACE_RISE_M + .015, 6);
    }
    // Dashes follow the solid outside line: 3 m of paint in every 12 m.
    const dashVertices = markings.edges.positions.length / 3 - samples.length * 2;
    expect(dashVertices % 4).toBe(0);
    const length = samples.at(-1)!.chainage - Math.max(0, samples[0]!.chainage);
    const dashes = dashVertices / 4;
    expect(dashes).toBeGreaterThan(length / LANE_DASH_PERIOD_M * .9);
    for (let d = 0; d < dashes; d++) {
      const v = samples.length * 2 + d * 4;
      const from = markings.edges.uvs[v * 2 + 1]!, to = markings.edges.uvs[(v + 2) * 2 + 1]!;
      expect(to - from).toBeLessThanOrEqual(LANE_DASH_M + 1e-6);
      expect(((from % LANE_DASH_PERIOD_M) + LANE_DASH_PERIOD_M) % LANE_DASH_PERIOD_M).toBeLessThan(LANE_DASH_M);
    }
    for (let i = 0; i < markings.edges.indices.length; i++) expect(markings.edges.indices[i]).toBeLessThan(markings.edges.positions.length / 3);
  });
});

it('G03/G06 keeps the signed start and shared marking edges in tile-local frames', () => {
  const route = loadActualRoute();
  const rows = [-4, 0, 7, 15, 24].map(chainage => ({...route.sample(Math.max(0, chainage)), chainage, miterScale: 1.01}));
  const west = tileMarkingSamples(rows, [0, 15], {x: 0, y: 0, z: 0});
  const east = tileMarkingSamples(rows, [15, 24], {x: 600, y: -600, z: 1200});
  expect(west.map(p => p.chainage)).toEqual([-4, 0, 7, 15]);
  expect(east.map(p => p.chainage)).toEqual([15, 24]);
  const rowVertices = (strip: number[], rows: number) => strip.slice(0, rows * 6);
  const left = rowVertices(buildRoadMarkings(west).center.positions, west.length).slice(-6);
  const right = rowVertices(buildRoadMarkings(east).center.positions, east.length).slice(0, 6);
  right.forEach((v, i) => expect(v + [600, -600, 1200][i % 3]!).toBeCloseTo(left[i]!, 9));
  expect(() => tileMarkingSamples(rows, [5, 15], {x: 0, y: 0, z: 0})).toThrow(/stations/);
});
