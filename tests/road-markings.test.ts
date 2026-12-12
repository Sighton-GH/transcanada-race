import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildRoadMarkings, tileMarkingSamples } from '../src/render/road-markings';
import type { Strip } from '../src/render/road-markings';
import { buildRoadGeometry, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { WorldRoute } from '../src/world/route';
import type { RoutePackage, RouteSample, WorldManifest } from '../src/world/route';

const ROW_VERTICES = 4;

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

function validateContinuity(strip: Strip, rowCount: number) {
  expect(strip.positions.length).toBe(rowCount * ROW_VERTICES * 3);
  expect(strip.uvs.length).toBe(rowCount * ROW_VERTICES * 2);
  expect(strip.indices.length).toBe((rowCount - 1) * 12);
  for (let i = 0; i < strip.indices.length; i += 3) {
    const triangle = strip.indices.slice(i, i + 3);
    expect(triangle.every(vertex => Number.isInteger(vertex) && vertex >= 0 && vertex < rowCount * ROW_VERTICES)).toBe(true);
    const stripIds = triangle.map(vertex => Math.floor((vertex % ROW_VERTICES) / 2));
    expect(new Set(stripIds).size).toBe(1);
    const rowIds = triangle.map(vertex => Math.floor(vertex / ROW_VERTICES));
    expect(new Set(rowIds).size).toBe(2);
    expect(Math.max(...rowIds) - Math.min(...rowIds)).toBe(1);
    const [a, b, c] = triangle.map(vertex => strip.positions.slice(vertex * 3, vertex * 3 + 3));
    const ux = b![0]! - a![0]!, uy = b![1]! - a![1]!, uz = b![2]! - a![2]!;
    const vx = c![0]! - a![0]!, vy = c![1]! - a![1]!, vz = c![2]! - a![2]!;
    const cross = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    expect(Math.hypot(cross[0]!, cross[1]!, cross[2]!)).toBeGreaterThan(.0001);
  }
}

function validateCrossSections(strip: Strip, samples: readonly RouteSample[], kind: 'center' | 'edges') {
  for (let rowIndex = 0; rowIndex < samples.length; rowIndex++) {
    const row = samples[rowIndex]!, nx = Math.cos(row.heading), nz = -Math.sin(row.heading);
    const tx = Math.sin(row.heading), tz = Math.cos(row.heading), edgeCentre = row.width / 2 - .3;
    for (let crossIndex = 0; crossIndex < ROW_VERTICES; crossIndex++) {
      const vertex = rowIndex * ROW_VERTICES + crossIndex;
      const x = strip.positions[vertex * 3]!, y = strip.positions[vertex * 3 + 1]!, z = strip.positions[vertex * 3 + 2]!;
      const lateral = (x - row.x) * nx + (z - row.z) * nz;
      const longitudinal = (x - row.x) * tx + (z - row.z) * tz;
      const expected = kind === 'center'
        ? [-.225, -.075, .075, .225][crossIndex]!
        : [-edgeCentre - .075, -edgeCentre + .075, edgeCentre - .075, edgeCentre + .075][crossIndex]!;
      expect(lateral).toBeCloseTo(expected, 8);
      expect(longitudinal).toBeCloseTo(0, 8);
      expect(y).toBeCloseTo(row.y + ROAD_SURFACE_RISE_M + .015, 8);
      expect(strip.uvs[vertex * 2]).toBe(crossIndex % 2);
      expect(strip.uvs[vertex * 2 + 1]).toBe(row.chainage);
      if (kind === 'edges') {
        expect(Math.abs(lateral)).toBeLessThanOrEqual(row.width / 2 - .225 + .00000001);
        expect(Math.abs(lateral)).toBeGreaterThanOrEqual(row.width / 2 - .375 - .00000001);
      }
    }
  }
}

describe('provisional two-way development road markings', () => {
  it('builds exactly four continuous strips over actual rows from the -16 m approach to the true end without mutating geography', () => {
    const route = loadActualRoute();
    expect(route.data.points).toHaveLength(708);
    const widthCount = (width: number) => route.data.points.filter(point => Math.abs(point.width - width) < .001).length;
    expect(widthCount(9.2)).toBe(668);
    expect(widthCount(12.8)).toBe(40);
    const routeBefore = JSON.stringify(route.data.points);
    const samples = buildRoadGeometry(route).samples, samplesBefore = JSON.stringify(samples);
    expect(samples[0]!.chainage).toBeCloseTo(-16, 8);
    expect(samples.at(-1)!.chainage).toBeCloseTo(route.length, 8);
    const markings = buildRoadMarkings(samples);
    expect(JSON.stringify(samples)).toBe(samplesBefore);
    expect(JSON.stringify(route.data.points)).toBe(routeBefore);
    const stripCount = (strip: Strip) => strip.positions.length / 3 / samples.length / 2;
    expect(stripCount(markings.center)).toBe(2);
    expect(stripCount(markings.edges)).toBe(2);
    expect(stripCount(markings.center) + stripCount(markings.edges)).toBe(4);
    for (const strip of [markings.center, markings.edges]) {
      validateContinuity(strip, samples.length);
      expect(strip.uvs[1]).toBeCloseTo(-16, 8);
      expect(strip.uvs.at(-1)).toBeCloseTo(route.length, 8);
    }
  });

  it('keeps the paired centre and edge lines inside asphalt on both two-lane and ambiguous three-lane widths, with no invented lane stripes', () => {
    const route = loadActualRoute(), samples = buildRoadGeometry(route).samples;
    const markings = buildRoadMarkings(samples);
    expect(samples[0]!.width).toBeCloseTo(9.2, 8);
    validateCrossSections(markings.center, samples, 'center');
    validateCrossSections(markings.edges, samples, 'edges');
    const threeLanePoint = route.data.points.find(point => Math.abs(point.width - 12.8) < .001 && point.chainage > 4 && point.chainage < route.length - 4);
    if (!threeLanePoint) throw new Error('No interior ambiguous three-lane source point in development excerpt');
    const focusSamples = [-4, 0, 4].map(delta => route.sample(threeLanePoint.chainage + delta));
    expect(focusSamples[1]!.width).toBeCloseTo(12.8, 8);
    const focusMarkings = buildRoadMarkings(focusSamples);
    validateCrossSections(focusMarkings.center, focusSamples, 'center');
    validateCrossSections(focusMarkings.edges, focusSamples, 'edges');
  });

  it('keeps strip continuity across a clearly labelled synthetic intermediary row inserted between actual rows', () => {
    const route = loadActualRoute(), actual = buildRoadGeometry(route).samples.slice(0, 2);
    expect(actual).toHaveLength(2);
    const [a, b] = actual as [RouteSample, RouteSample];
    const halfway = (x: number, y: number) => (x + y) / 2;
    const intermediary: RouteSample = {
      ...a,
      chainage: halfway(a.chainage, b.chainage), lat: halfway(a.lat, b.lat), lon: halfway(a.lon, b.lon), height: halfway(a.height, b.height),
      x: halfway(a.x, b.x), y: halfway(a.y, b.y), z: halfway(a.z, b.z), width: halfway(a.width, b.width), sourceId: 'synthetic-intermediary-proxy',
    };
    const samples = [a, intermediary, b], markings = buildRoadMarkings(samples);
    validateContinuity(markings.center, samples.length);
    validateContinuity(markings.edges, samples.length);
    validateCrossSections(markings.center, samples, 'center');
    validateCrossSections(markings.edges, samples, 'edges');
  });
});

it('G03/G06 keeps the signed start and shared marking edges in tile-local frames', () => {
  const route = loadActualRoute();
  const rows = [-4, 0, 7, 15, 24].map(chainage => ({...route.sample(Math.max(0, chainage)), chainage, miterScale: 1.01}));
  const west = tileMarkingSamples(rows, [0, 15], {x: 0, y: 0, z: 0});
  const east = tileMarkingSamples(rows, [15, 24], {x: 600, y: -600, z: 1200});
  expect(west.map(p => p.chainage)).toEqual([-4, 0, 7, 15]);
  expect(east.map(p => p.chainage)).toEqual([15, 24]);
  for (const kind of ['center', 'edges'] as const) {
    const left = buildRoadMarkings(west)[kind].positions.slice(-12);
    const right = buildRoadMarkings(east)[kind].positions.slice(0, 12);
    right.forEach((v, i) => expect(v + [600, -600, 1200][i % 3]!).toBeCloseTo(left[i]!, 9));
  }
  expect(() => tileMarkingSamples(rows, [5, 15], {x: 0, y: 0, z: 0})).toThrow(/stations/);
});
