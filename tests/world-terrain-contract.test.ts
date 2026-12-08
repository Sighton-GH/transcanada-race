import { describe, expect, it } from 'vitest';
import { TerrainGrid } from '../src/world/terrain';
import type { TerrainPackage } from '../src/world/terrain';

const origin = { lat: 49.373323, lon: -123.2720333, height: 20 };
const densePositions = () => [0, 0, 0, 10, 2, 0, 0, 4, 10, 10, 10, 10];
const fixture = (overrides: Partial<TerrainPackage> = {}): TerrainPackage => ({
  schemaVersion: 1,
  id: 'terrain-contract-fixture',
  sourceId: 'terrain-contract-source',
  origin,
  columns: 2,
  rows: 2,
  positions: densePositions(),
  waterLevelLocal: -1,
  heightDatum: 'fixture',
  nativeResolutionMetres: 10,
  renderGridSpacingMetres: [10, 10],
  ...overrides,
});

describe('G03/G22 terrain package contract', () => {
  it('accepts dense finite positions, positive dimensions and optional corridor triples', () => {
    const terrain = new TerrainGrid(fixture());
    expect(terrain.sampleHeight(2, 2)).toBeCloseTo(1.2);
    const corridorTerrain = new TerrainGrid(fixture({ corridorGround: { sourceId: 'survey-fixture', points: [2.123, 9, 4.567] } }));
    expect(corridorTerrain.sourceCorridorHeight(2.123, 4.567)).toBe(9);
  });

  it('rejects sparse and nonfinite positions before sampling', () => {
    const sparse = Array<number>(12), positions = densePositions();
    for (let i = 0; i < positions.length; i++) if (i !== 4) sparse[i] = positions[i]!;
    expect(() => new TerrainGrid(fixture({ positions: sparse }))).toThrow(/Invalid terrain package/);
    const nonfinite = densePositions(); nonfinite[4] = NaN;
    expect(() => new TerrainGrid(fixture({ positions: nonfinite }))).toThrow(/Invalid terrain package/);
  });

  it.each([0, -5, NaN, Infinity])('rejects nonpositive or nonfinite native resolution %s', nativeResolutionMetres => {
    expect(() => new TerrainGrid(fixture({ nativeResolutionMetres }))).toThrow(/Invalid terrain package/);
  });

  it('rejects missing, sparse, negative and nonfinite render grid spacing', () => {
    const missing: Partial<TerrainPackage> = fixture();
    delete missing.renderGridSpacingMetres;
    expect(() => new TerrainGrid(missing as TerrainPackage)).toThrow(/Invalid terrain package/);
    const sparse = Array<number>(2); sparse[0] = 10;
    for (const renderGridSpacingMetres of [[], [10], [10, 10, 10], [-1, 10], [10, 0], [10, NaN], sparse]) {
      expect(() => new TerrainGrid(fixture({ renderGridSpacingMetres }))).toThrow(/Invalid terrain package/);
    }
  });

  it('validates grid dimensions before scanning position elements', () => {
    const positions = densePositions();
    let scanned = false;
    Object.defineProperty(positions, 0, { configurable: true, get() { scanned = true; return 0; } });
    expect(() => new TerrainGrid(fixture({ columns: 0, positions }))).toThrow(/Invalid terrain package/);
    expect(scanned).toBe(false);
  });

  it('rejects a null optional corridor as malformed source corridor ground', () => {
    expect(() => new TerrainGrid(fixture({ corridorGround: null as unknown as { sourceId: string; points: number[] } }))).toThrow(/Invalid source corridor ground/);
  });

  it('rejects empty and nonprimitive corridor source IDs', () => {
    for (const sourceId of ['', 42, {}]) {
      const corridorGround = { sourceId: sourceId as unknown as string, points: [2, 9, 4] };
      expect(() => new TerrainGrid(fixture({ corridorGround }))).toThrow(/Invalid source corridor ground/);
    }
  });

  it('rejects sparse, nonfinite and incomplete corridor triples', () => {
    const sparse = Array<number>(3); sparse[0] = 2; sparse[2] = 4;
    for (const points of [sparse, [2, NaN, 4], [2, 9]]) {
      const corridorGround = { sourceId: 'survey-fixture', points };
      expect(() => new TerrainGrid(fixture({ corridorGround }))).toThrow(/Invalid source corridor ground/);
    }
  });
});
