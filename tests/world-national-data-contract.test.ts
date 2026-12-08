import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { nationalCollisionBlockers, parseNationalManifest, parseNationalTile, readNationalPackage } from '../src/world/national-data';
import type { NationalTileData } from '../src/world/national-data';

const manifestPath = 'assets/geodata/national-packages-ottawa-v2/manifest.json';
const manifestValue = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
const manifest = parseNationalManifest(manifestValue);
const descriptor = manifest.tiles[0]!;
const tileValue = JSON.parse(gunzipSync(readFileSync(descriptor.path)).toString('utf8')) as Record<string, unknown>;

type MutableManifest = Record<string, unknown> & { tiles: Record<string, unknown>[] };
function cloneManifest(): MutableManifest { return structuredClone(manifestValue) as MutableManifest; }
function cloneTile(): NationalTileData { return structuredClone(tileValue) as NationalTileData; }
function rejectTile(tile: unknown, pattern: RegExp, tileDescriptor = descriptor): void {
  expect(() => parseNationalTile(tile, tileDescriptor, manifest)).toThrow(pattern);
}

describe('actual national package decoder contract', () => {
  it('accepts the valid first real tile while every production gate remains blocked', () => {
    expect(descriptor.id).toBe('canada-0000');
    const tile = parseNationalTile(cloneTile(), descriptor, manifest);
    expect(tile.kind).toBe('unverified-geographic-build-tile');
    expect(manifest.kind).toBe('unverified-national-geographic-build-manifest');
    expect(tile.samples).toHaveLength(descriptor.sampleCount);
    expect(tile.sourceSections).toHaveLength(descriptor.sourceSectionCount);
    expect(tile.samples.every(row => row[5] === null)).toBe(true);
    expect(descriptor.productionReady).toBe(false);
    expect(descriptor.collisionReady).toBe(false);
    expect(tile.productionReady).toBe(false);
    expect(tile.collisionReady).toBe(false);
    expect(tile.roadSurfaceReady).toBe(false);
    const blockers = nationalCollisionBlockers(manifest, descriptor, tile);
    expect(blockers).toContain('Manifest is an offline geographic candidate');
    expect(blockers).toContain('Tile descriptor has no verified collision release');
    expect(blockers).toContain('Verified road surface heights are missing');
  });

  it('rejects omitted or non-string descriptor IDs and digests instead of coercing them', () => {
    const omitted = cloneManifest();
    delete omitted.tiles[0]!.id;
    expect(() => parseNationalManifest(omitted)).toThrow(/duplicate ID|integrity descriptor/);

    const numericId = cloneManifest();
    numericId.tiles[0]!.id = 123;
    expect(() => parseNationalManifest(numericId)).toThrow(/duplicate ID|integrity descriptor/);

    for (const replacement of [123, new String(descriptor.sha256)]) {
      const disguisedDigest = cloneManifest();
      disguisedDigest.tiles[0]!.sha256 = replacement;
      expect(() => parseNationalManifest(disguisedDigest)).toThrow(/integrity descriptor/);
    }

    const omittedPayloadId = cloneTile();
    delete (omittedPayloadId as unknown as Record<string, unknown>).id;
    rejectTile(omittedPayloadId, /identity, datum or coverage/);
    const numericPayloadId = cloneTile();
    (numericPayloadId as unknown as Record<string, unknown>).id = 123;
    rejectTile(numericPayloadId, /identity, datum or coverage/);
  });

  it('requires manifest and tile kinds to be real strings', () => {
    for (const replacement of [0, new String('unverified-national-geographic-build-manifest')]) {
      const invalid = cloneManifest();
      invalid.kind = replacement;
      expect(() => parseNationalManifest(invalid)).toThrow(/manifest fields/);
    }
    const tile = cloneTile();
    (tile as unknown as Record<string, unknown>).kind = new String('unverified-geographic-build-tile');
    rejectTile(tile, /identity, datum or coverage/);
  });

  it('rejects empty, incomplete and overlapping source provenance intervals', () => {
    const empty = cloneTile();
    empty.sourceSections[0]!.endChainage = empty.sourceSections[0]!.startChainage;
    rejectTile(empty, /source provenance/);

    const half = cloneTile();
    const retained = Math.ceil(half.sourceSections.length / 2);
    half.sourceSections = half.sourceSections.slice(0, retained);
    rejectTile(half, /provenance coverage/, { ...descriptor, sourceSectionCount: retained });

    const overlap = cloneTile();
    overlap.sourceSections[1]!.startChainage = overlap.sourceSections[0]!.endChainage - 1;
    rejectTile(overlap, /provenance coverage/);
  });

  it('rejects implausible MAX_VALUE heights in ground and road columns', () => {
    for (const column of [3, 4, 5]) {
      const tile = cloneTile();
      (tile.samples[0] as unknown as unknown[])[column] = Number.MAX_VALUE;
      rejectTile(tile, /world height/);
    }
  });

  it('fails closed on sparse sample rows and sparse schema fields', () => {
    for (let column = 0; column < 6; column++) {
      const sparseRow = cloneTile();
      const row = [...sparseRow.samples[0]!] as unknown[];
      delete row[column];
      (sparseRow.samples as unknown as unknown[])[0] = row;
      rejectTile(sparseRow, /geographic sample/);
    }

    const sparseFields = cloneTile();
    const fields = [...sparseFields.sampleFields] as unknown[];
    delete fields[3];
    sparseFields.sampleFields = fields as string[];
    rejectTile(sparseFields, /schema/);
  });

  it('does not let a verified payload promote an unverified manifest descriptor', () => {
    const tile = cloneTile();
    tile.kind = 'verified-national-world-tile';
    rejectTile(tile, /cannot promote/);
  });

  it('rejects invalid loader size ceilings before any fetch', async () => {
    const fetcher = vi.fn(async () => new Response(new Uint8Array())) as unknown as typeof fetch;
    for (const options of [
      { maximumCompressedBytes: NaN },
      { maximumContentBytes: NaN },
      { maximumCompressedBytes: Infinity },
      { maximumContentBytes: 1.5 },
      { maximumCompressedBytes: Number.MAX_SAFE_INTEGER + 1 },
    ]) {
      await expect(readNationalPackage(descriptor, manifest, descriptor.path, { fetcher, ...options })).rejects.toThrow(/loader byte ceiling/);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
});
