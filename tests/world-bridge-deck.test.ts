import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import RAPIER, { type World } from '@dimforge/rapier3d-compat';
import { LocalFrame } from '../src/world/geodesy';
import type { Geodetic, Vec3 } from '../src/world/geodesy';
import { buildBridgeDeck } from '../src/world/bridge-deck';

type JsonObject = Record<string, unknown>;
type Station = { position: Geodetic; distanceM: number };
type RapierWorld = World;

const candidateFile = 'confederation-bridge-reconstruction-candidate.json.gz';
const designFile = 'confederation-bridge-design-references.json';
const SAMPLE_FIELDS = [
  'referenceCanonicalChainageMetres',
  'reconstructedLocalGeodesicMetres',
  'sourceDatumLongitude',
  'sourceDatumLatitude',
  'WGS84Longitude',
  'WGS84Latitude',
  'candidateCGVD2013Metres',
  'candidateWGS84EllipsoidalMetres',
  'distanceFromOriginalNRNTraceMetres',
  'observedElevatedSurfaceWidthMetresOrNull',
];

function geodataRoot(): string {
  const worktreeRoot = fileURLToPath(new URL('../assets/geodata/', import.meta.url));
  if (existsSync(join(worktreeRoot, candidateFile)) && existsSync(join(worktreeRoot, designFile))) return worktreeRoot;
  return fileURLToPath(new URL('../../../../../assets/geodata/', import.meta.url));
}

function readCandidate(): { data: JsonObject; rows: unknown[][] } {
  const data = JSON.parse(gunzipSync(readFileSync(join(geodataRoot(), candidateFile))).toString('utf8')) as JsonObject;
  const fields: unknown = data.sampleFields;
  if (!Array.isArray(fields) || fields.length !== SAMPLE_FIELDS.length || fields.some((field, index) => field !== SAMPLE_FIELDS[index])) throw new Error('Unexpected bridge candidate sampleFields schema');
  const samples: unknown = data.samples;
  if (!Array.isArray(samples) || samples.length < 2) throw new Error('Bridge candidate has no usable sample rows');
  const rows = samples.map((row, index) => {
    if (!Array.isArray(row) || row.length < 10) throw new Error(`Malformed bridge candidate sample row ${index}`);
    return row as unknown[];
  });
  return { data, rows };
}

function readDesign(): { widthM: number; parapetHeightM: number; data: JsonObject } {
  const data = JSON.parse(readFileSync(join(geodataRoot(), designFile), 'utf8')) as JsonObject;
  const published = data.publishedDesign as JsonObject | undefined;
  if (!published || published.roadwayWidthMetres !== 11 || published.reinforcedConcreteParapetHeightMetres !== 1.1) throw new Error('Unexpected published bridge design dimensions');
  return { widthM: published.roadwayWidthMetres as number, parapetHeightM: published.reinforcedConcreteParapetHeightMetres as number, data };
}

function stationsFromRows(rows: unknown[][]): Station[] {
  return rows.map((row, index) => {
    for (let column = 0; column < 9; column++) {
      const value = row[column];
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Nonfinite bridge candidate row ${index} column ${column}`);
    }
    const observedWidth = row[9];
    if (observedWidth !== null && (typeof observedWidth !== 'number' || !Number.isFinite(observedWidth))) throw new Error(`Invalid observed width in bridge candidate row ${index}`);
    return { distanceM: row[1] as number, position: { lon: row[4] as number, lat: row[5] as number, height: row[7] as number } };
  });
}

function vec(positions: Float32Array, offset: number): Vec3 {
  return { x: positions[offset]!, y: positions[offset + 1]!, z: positions[offset + 2]! };
}
function add(a: Vec3, b: Vec3): Vec3 { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
function subtract(a: Vec3, b: Vec3): Vec3 { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
function scale(a: Vec3, value: number): Vec3 { return { x: a.x * value, y: a.y * value, z: a.z * value }; }
function length(a: Vec3): number { return Math.hypot(a.x, a.y, a.z); }
function distance(a: Vec3, b: Vec3): number { return length(subtract(a, b)); }
function cross(a: Vec3, b: Vec3): Vec3 { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }
function dot(a: Vec3, b: Vec3): number { return a.x * b.x + a.y * b.y + a.z * b.z; }
function unit(a: Vec3): Vec3 { return scale(a, 1 / length(a)); }
function expectWithin(actual: number, expected: number, tolerance: number): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}
function representativeInteriorSegments(segmentCount: number): number[] {
  return [.1, .5, .9].map(fraction => Math.min(segmentCount - 2, Math.max(1, Math.floor(segmentCount * fraction))));
}
function castRay(world: RapierWorld, origin: Vec3, direction: Vec3, maxToi: number): { timeOfImpact: number; point: Vec3 } | undefined {
  const hit = world.castRay(new RAPIER.Ray(origin, direction), maxToi, true);
  if (!hit) return undefined;
  const fields = hit as { timeOfImpact?: number; toi?: number };
  const timeOfImpact = fields.timeOfImpact ?? fields.toi;
  if (timeOfImpact === undefined || !Number.isFinite(timeOfImpact)) throw new Error('Rapier hit has no finite time of impact');
  return { timeOfImpact, point: { x: origin.x + direction.x * timeOfImpact, y: origin.y + direction.y * timeOfImpact, z: origin.z + direction.z * timeOfImpact } };
}

let candidate: JsonObject = {};
let design: { widthM: number; parapetHeightM: number; data: JsonObject } = { widthM: 0, parapetHeightM: 0, data: {} };
let rows: unknown[][] = [];
let stations: Station[] = [];
let centres: Vec3[] = [];
let geometry!: ReturnType<typeof buildBridgeDeck>;

beforeAll(async () => {
  const loaded = readCandidate();
  candidate = loaded.data; rows = loaded.rows;
  stations = stationsFromRows(rows);
  const frame = new LocalFrame(stations[Math.floor(stations.length / 2)]!.position);
  centres = stations.map(station => frame.toLocal(station.position));
  design = readDesign();
  geometry = buildBridgeDeck(stations, frame, design.widthM, design.parapetHeightM);
  await RAPIER.init();
});

describe('GIS-005 Confederation Bridge reconstruction source', () => {
  it('uses the declared finite rows and keeps every reconstruction/source flag unpromoted', () => {
    expect(candidate.schemaVersion).toBe(1);
    expect(candidate.kind).toBe('lidar-backed-bridge-surface-reconstruction-candidate');
    expect(rows).toHaveLength(1662);
    for (const row of rows) {
      for (let column = 0; column < 9; column++) {
        const value = row[column];
        expect(typeof value === 'number' && Number.isFinite(value)).toBe(true);
      }
      const observedWidth = row[9];
      expect(observedWidth === null || (typeof observedWidth === 'number' && Number.isFinite(observedWidth))).toBe(true);
    }
    expect(stations[0]!.distanceM).toBe(0);
    for (let i = 1; i < stations.length; i++) expect(stations[i]!.distanceM).toBeGreaterThan(stations[i - 1]!.distanceM);
    for (const key of ['productionReady', 'roadSurfaceVerified', 'canonicalGeometryChanged', 'forcedToPublishedLength', 'smallGraphEndpointReconciliation']) expect(candidate[key]).toBe(false);
    expect(design.data.currentAsBuiltSurveyWidthVerified).toBe(false);
    expect(design.data.spanAndPierInventoryVerified).toBe(false);
    expect(design.data.productionReady).toBe(false);
  });
});

describe('bridge deck builder validation', () => {
  const origin = { lat: 46.2, lon: -63.8, height: 20 };
  const east = { lat: 46.2, lon: -63.7999, height: 20 };
  const valid: Station[] = [{ position: origin, distanceM: 0 }, { position: east, distanceM: 10 }];
  const commonFrame = new LocalFrame(origin);

  it('rejects invalid dimensions, station counts, distances, coordinates and coincident tangents', () => {
    expect(() => buildBridgeDeck([valid[0]!], commonFrame, 11, 1.1)).toThrow(/at least two stations/);
    for (const width of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => buildBridgeDeck(valid, commonFrame, width, 1.1)).toThrow(/width/);
    for (const height of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => buildBridgeDeck(valid, commonFrame, 11, height)).toThrow(/parapet height/);
    expect(() => buildBridgeDeck([valid[0]!, { ...valid[1]!, distanceM: 0 }], commonFrame, 11, 1.1)).toThrow(/Non-increasing/);
    expect(() => buildBridgeDeck([valid[0]!, { ...valid[1]!, distanceM: Number.NaN }], commonFrame, 11, 1.1)).toThrow(/distance/);
    expect(() => buildBridgeDeck([valid[0]!, { position: { lat: Number.NaN, lon: east.lon, height: 20 }, distanceM: 10 }], commonFrame, 11, 1.1)).toThrow(/coordinate/);
    expect(() => buildBridgeDeck([valid[0]!, { position: origin, distanceM: 10 }], commonFrame, 11, 1.1)).toThrow(/tangent/);
    expect(() => buildBridgeDeck(valid, commonFrame, 1e308, 1.1)).toThrow();
  });
});

describe('bridge deck geometry', () => {
  it('returns finite typed arrays with the exact strip and wall vertex/index counts', () => {
    for (const part of [geometry.deck, geometry.parapets]) {
      expect(part.positions).toBeInstanceOf(Float32Array);
      expect(part.indices).toBeInstanceOf(Uint32Array);
      expect(part.positions.every(Number.isFinite)).toBe(true);
    }
    expect(geometry.deck.positions).toHaveLength(stations.length * 2 * 3);
    expect(geometry.deck.indices).toHaveLength((stations.length - 1) * 6);
    expect(geometry.parapets.positions).toHaveLength(stations.length * 4 * 3);
    expect(geometry.parapets.indices).toHaveLength((stations.length - 1) * 12);
  });

  it('preserves endpoint and midpoint heights, published width and parapet height within one centimetre', () => {
    const stationIndices = [0, Math.floor(stations.length / 2), stations.length - 1];
    for (const stationIndex of stationIndices) {
      const left = vec(geometry.deck.positions, stationIndex * 6), right = vec(geometry.deck.positions, stationIndex * 6 + 3);
      const deckCentre = scale(add(left, right), .5), expectedCentre = centres[stationIndex]!;
      expectWithin(deckCentre.x, expectedCentre.x, .01);
      expectWithin(deckCentre.y, expectedCentre.y, .01);
      expectWithin(deckCentre.z, expectedCentre.z, .01);
      expectWithin(distance(left, right), design.widthM, .01);

      const parapet = stationIndex * 12;
      const leftBottom = vec(geometry.parapets.positions, parapet), leftTop = vec(geometry.parapets.positions, parapet + 3);
      const rightBottom = vec(geometry.parapets.positions, parapet + 6), rightTop = vec(geometry.parapets.positions, parapet + 9);
      expectWithin(distance(leftBottom, leftTop), design.parapetHeightM, .01);
      expectWithin(distance(rightBottom, rightTop), design.parapetHeightM, .01);
      expectWithin(distance(leftBottom, left), 0, .01);
      expectWithin(distance(rightBottom, right), 0, .01);
    }

    const segmentCount = stations.length - 1;
    for (const segment of representativeInteriorSegments(segmentCount)) {
      const a = segment * 6, b = (segment + 1) * 6;
      const meshMidHeight = (geometry.deck.positions[a + 1]! + geometry.deck.positions[a + 4]! + geometry.deck.positions[b + 1]! + geometry.deck.positions[b + 4]!) / 4;
      const expectedMidHeight = (centres[segment]!.y + centres[segment + 1]!.y) / 2;
      expectWithin(meshMidHeight, expectedMidHeight, .01);
    }
  });

  it('uses upward deck winding and inward-facing wall winding without fabricated structure depth', () => {
    const deckA = vec(geometry.deck.positions, 0), deckB = vec(geometry.deck.positions, 3), deckC = vec(geometry.deck.positions, 6);
    const deckNormal = unit(cross(subtract(deckC, deckA), subtract(deckB, deckA)));
    expect(deckNormal.y).toBeGreaterThan(.99);

    const tangent = subtract(centres[1]!, centres[0]!);
    const horizontal = Math.hypot(tangent.x, tangent.z);
    const right = { x: tangent.z / horizontal, y: 0, z: -tangent.x / horizontal };
    const leftNormal = unit(cross(subtract(vec(geometry.parapets.positions, 3), vec(geometry.parapets.positions, 0)), subtract(vec(geometry.parapets.positions, 12), vec(geometry.parapets.positions, 0))));
    expect(dot(leftNormal, right)).toBeGreaterThan(.95);
    const rightNormal = unit(cross(subtract(vec(geometry.parapets.positions, 18), vec(geometry.parapets.positions, 6)), subtract(vec(geometry.parapets.positions, 9), vec(geometry.parapets.positions, 6))));
    expect(dot(rightNormal, right)).toBeLessThan(-.95);
  });

  it('collides as real Rapier trimeshes at interior deck and wall locations only', () => {
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    try {
      world.createCollider(RAPIER.ColliderDesc.trimesh(geometry.deck.positions, geometry.deck.indices));
      world.createCollider(RAPIER.ColliderDesc.trimesh(geometry.parapets.positions, geometry.parapets.indices));
      world.step();
      const segmentCount = stations.length - 1;
      for (const segment of representativeInteriorSegments(segmentCount)) {
        const a = centres[segment]!, b = centres[segment + 1]!;
        const mid = scale(add(a, b), .5);
        const tangent = subtract(b, a), horizontal = Math.hypot(tangent.x, tangent.z);
        const right = { x: tangent.z / horizontal, y: 0, z: -tangent.x / horizontal };
        const vertical = new Map<number, { timeOfImpact: number; point: Vec3 }>();
        for (const lateral of [0, -5, 5]) {
          const origin = { x: mid.x + right.x * lateral, y: mid.y + 5, z: mid.z + right.z * lateral };
          const hit = castRay(world, origin, { x: 0, y: -1, z: 0 }, 20);
          if (!hit) throw new Error(`No deck hit at segment ${segment} lateral ${lateral}`);
          vertical.set(lateral, hit);
          if (lateral === 0) expectWithin(hit.point.y, mid.y, .01);
        }
        for (const lateral of [-6, 6]) {
          const origin = { x: mid.x + right.x * lateral, y: mid.y + 5, z: mid.z + right.z * lateral };
          expect(castRay(world, origin, { x: 0, y: -1, z: 0 }, 20)).toBeUndefined();
        }
        const centreHit = vertical.get(0)!;
        const wallRayOrigin = { x: centreHit.point.x, y: centreHit.point.y + .5, z: centreHit.point.z };
        for (const side of [-1, 1]) {
          const direction = { x: right.x * side, y: 0, z: right.z * side };
          const hit = castRay(world, wallRayOrigin, direction, 8);
          if (!hit) throw new Error(`No parapet hit at segment ${segment} side ${side}`);
          expectWithin(hit.timeOfImpact, design.widthM / 2, .05);
        }
      }
    } finally {
      world.free();
    }
  });
});
