import { assertGeodetic, geodesicDistance, geodeticToEcef } from './geodesy';
import type { Geodetic } from './geodesy';
import { sha256 } from './route';

export const NATIONAL_SAMPLE_FIELDS = ['longitude', 'latitude', 'canonicalChainageMetres', 'groundCGVD2013Metres', 'groundWGS84EllipsoidalMetres', 'roadSurfaceWGS84EllipsoidalMetres'] as const;
export type NationalSample = readonly [number, number, number, number, number, number | null];
export interface NationalTileDescriptor {
  id: string;
  startChainage: number;
  endChainage: number;
  sampleCount: number;
  sourceSectionCount: number;
  productionReady: boolean;
  collisionReady: boolean;
  path: string;
  sha256: string;
  bytes: number;
  contentSha256: string;
  contentBytes: number;
  encoding: 'gzip';
}
export interface NationalManifest {
  schemaVersion: 1;
  kind: 'unverified-national-geographic-build-manifest' | 'verified-national-world-manifest';
  fullRouteComplete: boolean;
  productionReady: boolean;
  publicRuntimeManifest: boolean;
  canonicalLengthMetres: number;
  candidateContentSha256: string;
  maximumGeometrySpacingMetres: number;
  tileCount: number;
  totalPackageBytes: number;
  tiles: readonly Readonly<NationalTileDescriptor>[];
}
export interface NationalSourceSection {
  sourceId: string;
  startChainage: number;
  endChainage: number;
  [key: string]: unknown;
}
export interface NationalTileData {
  schemaVersion: 1;
  kind: 'unverified-geographic-build-tile' | 'verified-national-world-tile';
  id: string;
  fullRouteComplete: boolean;
  productionReady: boolean;
  collisionReady: boolean;
  roadSurfaceReady: boolean;
  startChainage: number;
  endChainage: number;
  candidateContentSha256: string;
  coordinateReferenceSystem: string;
  heightDatum: string;
  sampleFields: readonly string[];
  samples: readonly NationalSample[];
  sourceSections: readonly NationalSourceSection[];
  maximumGeometrySpacingMetres: number;
  blockers: readonly string[];
  /** Retained as source evidence, never silently substituted for roadSurface values. */
  reconstructionCandidates?: Readonly<Record<string, unknown>>;
  [key: string]: unknown;
}
const HASH = /^[a-f0-9]{64}$/;
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const MANIFEST_KINDS = ['unverified-national-geographic-build-manifest', 'verified-national-world-manifest'] as const;
const TILE_KINDS = ['unverified-geographic-build-tile', 'verified-national-world-tile'] as const;
// Earth-surface sanity envelope: below the Challenger Deep (about -10.9 km) and
// above Everest (about +8.8 km), with margin for vertical-datum conversions. It
// rejects impossible payloads only; it never manufactures missing road heights.
const MINIMUM_WORLD_HEIGHT_METRES = -12000;
const MAXIMUM_WORLD_HEIGHT_METRES = 12000;
function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid ${label}`);
  return value as Record<string, unknown>;
}
function positiveInteger(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0; }
function finite(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value); }
function flag(value: unknown): value is boolean { return typeof value === 'boolean'; }
function denseArray(value: readonly unknown[]): boolean {
  for (let index = 0; index < value.length; index++) if (!Object.hasOwn(value, index)) return false;
  return true;
}
function textIn(value: unknown, values: readonly string[]): value is string { return typeof value === 'string' && values.includes(value); }
function identifier(value: unknown): value is string { return typeof value === 'string' && ID.test(value); }
function digest(value: unknown): value is string { return typeof value === 'string' && HASH.test(value); }
function plausibleWorldHeight(value: unknown): value is number { return finite(value) && value >= MINIMUM_WORLD_HEIGHT_METRES && value <= MAXIMUM_WORLD_HEIGHT_METRES; }
function byteCeiling(value: number | undefined, fallback: number, label: string): number {
  const ceiling = value === undefined ? fallback : value;
  if (!positiveInteger(ceiling)) throw new Error(`Invalid national loader byte ceiling: ${label}`);
  return ceiling;
}
function freezeDeep<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    for (const child of Object.values(value)) if (child && typeof child === 'object' && !Object.isFrozen(child)) freezeDeep(child);
  }
  return value;
}
export function parseNationalManifest(value: unknown): Readonly<NationalManifest> {
  const m = record(value, 'national manifest');
  if (m.schemaVersion !== 1 || !textIn(m.kind, MANIFEST_KINDS) || !flag(m.fullRouteComplete) || !flag(m.productionReady) || !flag(m.publicRuntimeManifest) || !finite(m.canonicalLengthMetres) || m.canonicalLengthMetres <= 0 || !digest(m.candidateContentSha256) || !finite(m.maximumGeometrySpacingMetres) || m.maximumGeometrySpacingMetres <= 0 || m.maximumGeometrySpacingMetres > 500 || !Array.isArray(m.tiles) || !denseArray(m.tiles) || !positiveInteger(m.tileCount) || m.tileCount > 4096 || m.tileCount !== m.tiles.length || !positiveInteger(m.totalPackageBytes)) throw new Error('Invalid national manifest fields');
  let end = 0, bytes = 0;
  const ids = new Set<string>(), paths = new Set<string>();
  for (const input of m.tiles) {
    const t = record(input, 'national tile descriptor');
    const id = t.id, compressedSha256 = t.sha256, contentSha256 = t.contentSha256;
    if (!identifier(id) || ids.has(id) || !finite(t.startChainage) || !finite(t.endChainage) || t.endChainage <= t.startChainage || Math.abs(t.startChainage - end) > 1e-4) throw new Error('National coverage gap, overlap or duplicate ID');
    if (typeof t.path !== 'string' || !/^[a-zA-Z0-9_./-]+$/.test(t.path) || t.path.startsWith('/') || t.path.split('/').some(p => !p || p === '.' || p === '..') || paths.has(t.path) || !digest(compressedSha256) || !digest(contentSha256) || !positiveInteger(t.bytes) || !positiveInteger(t.contentBytes) || !positiveInteger(t.sampleCount) || t.sampleCount < 2 || !positiveInteger(t.sourceSectionCount) || !flag(t.productionReady) || !flag(t.collisionReady) || t.encoding !== 'gzip') throw new Error('Invalid national package integrity descriptor');
    ids.add(id); paths.add(t.path); end = t.endChainage; bytes += t.bytes;
  }
  if (Math.abs(end - m.canonicalLengthMetres) > 1e-4 || bytes !== m.totalPackageBytes) throw new Error('National manifest coverage or byte total mismatch');
  if (m.kind === 'unverified-national-geographic-build-manifest' && (m.productionReady || m.publicRuntimeManifest || m.fullRouteComplete || m.tiles.some(t => t.productionReady || t.collisionReady))) throw new Error('Unverified national build cannot assert production readiness');
  return freezeDeep(structuredClone(value)) as Readonly<NationalManifest>;
}
export function parseNationalTile(value: unknown, descriptor: Readonly<NationalTileDescriptor>, manifest: Readonly<NationalManifest>): Readonly<NationalTileData> {
  const t = record(value, 'national tile');
  if (t.schemaVersion !== 1 || !textIn(t.kind, TILE_KINDS) || typeof t.id !== 'string' || t.id !== descriptor.id || !digest(t.candidateContentSha256) || t.candidateContentSha256 !== manifest.candidateContentSha256 || !finite(t.startChainage) || !finite(t.endChainage) || Math.abs(t.startChainage - descriptor.startChainage) > 1e-4 || Math.abs(t.endChainage - descriptor.endChainage) > 1e-4 || !flag(t.fullRouteComplete) || !flag(t.productionReady) || !flag(t.collisionReady) || !flag(t.roadSurfaceReady) || typeof t.coordinateReferenceSystem !== 'string' || !t.coordinateReferenceSystem.includes('EPSG:4979') || typeof t.heightDatum !== 'string' || !t.heightDatum || !finite(t.maximumGeometrySpacingMetres) || t.maximumGeometrySpacingMetres <= 0 || t.maximumGeometrySpacingMetres > manifest.maximumGeometrySpacingMetres + 1e-6) throw new Error('National tile identity, datum or coverage mismatch');
  if (!Array.isArray(t.sampleFields) || !denseArray(t.sampleFields) || t.sampleFields.length !== NATIONAL_SAMPLE_FIELDS.length || t.sampleFields.some((f, i) => f !== NATIONAL_SAMPLE_FIELDS[i]) || !Array.isArray(t.samples) || !denseArray(t.samples) || t.samples.length !== descriptor.sampleCount || !Array.isArray(t.sourceSections) || !denseArray(t.sourceSections) || t.sourceSections.length !== descriptor.sourceSectionCount || !Array.isArray(t.blockers) || !denseArray(t.blockers) || t.blockers.some(v => typeof v !== 'string')) throw new Error('Invalid national tile schema');
  let previous = -Infinity;
  for (let index = 0; index < t.samples.length; index++) {
    const sample: unknown = t.samples[index];
    if (!Array.isArray(sample) || sample.length !== 6 || !denseArray(sample)) throw new Error('Invalid national geographic sample');
    const [lon, lat, chainage, groundCGVD2013, ground, road] = sample;
    if (!finite(lon) || !finite(lat) || !finite(chainage) || !finite(groundCGVD2013) || !finite(ground) || !(road === null || finite(road))) throw new Error('Invalid national geographic sample');
    if (!plausibleWorldHeight(groundCGVD2013) || !plausibleWorldHeight(ground) || !(road === null || plausibleWorldHeight(road))) throw new Error('Implausible national world height');
    assertGeodetic({ lat, lon, height: ground });
    if (chainage <= previous || (index > 0 && chainage - previous > t.maximumGeometrySpacingMetres + .01) || (index === 0 && Math.abs(chainage - descriptor.startChainage) > 1e-4) || (index === t.samples.length - 1 && Math.abs(chainage - descriptor.endChainage) > 1e-4)) throw new Error('National sample spacing or chainage mismatch');
    if (index > 0) {
      const before = t.samples[index - 1] as number[];
      const horizontalDistance = geodesicDistance({ lat: before[1], lon: before[0] }, { lat, lon });
      if (Math.abs(horizontalDistance - (chainage - previous)) > Math.max(.002, (chainage - previous) * .005)) throw new Error('National geometry changes metric chainage scale');
    }
    previous = chainage;
  }
  let coveredChainage = descriptor.startChainage;
  for (const input of t.sourceSections) {
    const section = record(input, 'national source section');
    const startChainage = section.startChainage, endChainage = section.endChainage;
    if (typeof section.sourceId !== 'string' || !section.sourceId || !finite(startChainage) || !finite(endChainage) || endChainage <= startChainage || startChainage < descriptor.startChainage - 1e-4 || endChainage > descriptor.endChainage + 1e-4) throw new Error('Invalid national source provenance');
    if (Math.abs(startChainage - coveredChainage) > 1e-4) throw new Error('National source provenance coverage gap, overlap or ordering mismatch');
    coveredChainage = endChainage;
  }
  if (Math.abs(coveredChainage - descriptor.endChainage) > 1e-4) throw new Error('National source provenance coverage gap, overlap or ordering mismatch');
  if (t.kind === 'unverified-geographic-build-tile' && (t.productionReady || t.collisionReady || t.roadSurfaceReady || t.fullRouteComplete)) throw new Error('Unverified national tile cannot assert production readiness');
  if ((t.kind === 'verified-national-world-tile' && (manifest.kind !== 'verified-national-world-manifest' || !descriptor.productionReady || !descriptor.collisionReady)) || (t.productionReady && !descriptor.productionReady) || (t.collisionReady && !descriptor.collisionReady) || (t.roadSurfaceReady && (!descriptor.productionReady || !descriptor.collisionReady)) || (t.fullRouteComplete && !manifest.fullRouteComplete)) throw new Error('Verified national tile cannot promote an unverified manifest descriptor');
  // A fully separate candidate column may exist, but cannot fill a null road sample.
  if (t.reconstructionCandidates !== undefined) record(t.reconstructionCandidates, 'road reconstruction candidates');
  return freezeDeep(value) as Readonly<NationalTileData>;
}
export function nationalCollisionBlockers(manifest: Readonly<NationalManifest>, descriptor: Readonly<NationalTileDescriptor>, tile: Readonly<NationalTileData>): string[] {
  const blockers = [...tile.blockers];
  if (manifest.kind !== 'verified-national-world-manifest' || !manifest.publicRuntimeManifest) blockers.push('Manifest is an offline geographic candidate');
  if (!descriptor.productionReady || !descriptor.collisionReady) blockers.push('Tile descriptor has no verified collision release');
  if (tile.kind !== 'verified-national-world-tile' || !tile.productionReady || !tile.collisionReady || !tile.roadSurfaceReady) blockers.push('Road and collision source acceptance is unresolved');
  if (tile.samples.some(sample => sample[5] === null)) blockers.push('Verified road surface heights are missing');
  return [...new Set(blockers)];
}
export function nationalSampleGeodetic(sample: NationalSample, surface: 'ground' | 'road' = 'ground'): Geodetic {
  const height = surface === 'road' ? sample[5] : sample[4];
  if (height === null) throw new Error('Verified road surface is unavailable');
  return { lon: sample[0], lat: sample[1], height };
}
export function assertNationalSeam(left: Readonly<NationalTileData>, right: Readonly<NationalTileData>): void {
  if (Math.abs(left.endChainage - right.startChainage) > 1e-4) throw new Error('National seam chainage mismatch');
  const a = left.samples.at(-1)!, b = right.samples[0]!;
  for (const surface of ['ground', 'road'] as const) {
    if (surface === 'road' && (a[5] === null || b[5] === null)) continue;
    const p = geodeticToEcef(nationalSampleGeodetic(a, surface)), q = geodeticToEcef(nationalSampleGeodetic(b, surface));
    if (Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) > .02) throw new Error(`National ${surface} seam mismatch`);
  }
}
function cancelled(signal?: AbortSignal): void { if (signal?.aborted) throw new DOMException('National package load cancelled', 'AbortError'); }
/** Bounded at the stream boundary, before JSON parsing or gzip expansion can retain excess bytes. */
export async function readBoundedBytes(stream: ReadableStream<Uint8Array>, expectedBytes: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  if (!positiveInteger(expectedBytes)) throw new Error('Invalid stream byte bound');
  cancelled(signal);
  const reader = stream.getReader(), output = new Uint8Array(expectedBytes);
  const abort = () => { void reader.cancel('National package load cancelled').catch(() => undefined); };
  signal?.addEventListener('abort', abort, { once: true });
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      cancelled(signal);
      if (done) break;
      if (offset + value.byteLength > expectedBytes) throw new Error('National package exceeds declared byte bound');
      output.set(value, offset); offset += value.byteLength;
    }
    if (offset !== expectedBytes) throw new Error('National package byte count mismatch');
    return output;
  } catch (error) {
    await reader.cancel(error).catch(() => undefined);
    throw error;
  } finally {
    signal?.removeEventListener('abort', abort); reader.releaseLock();
  }
}
export interface NationalReadOptions {
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  /** Independent safety ceiling even if an untrusted manifest declares a larger package. */
  maximumCompressedBytes?: number;
  maximumContentBytes?: number;
}
export async function readNationalPackage(descriptor: Readonly<NationalTileDescriptor>, manifest: Readonly<NationalManifest>, url: string, options: NationalReadOptions = {}): Promise<Readonly<NationalTileData>> {
  const maximumCompressedBytes = byteCeiling(options.maximumCompressedBytes, 8 * 1024 * 1024, 'maximumCompressedBytes');
  const maximumContentBytes = byteCeiling(options.maximumContentBytes, 32 * 1024 * 1024, 'maximumContentBytes');
  if (descriptor.bytes > maximumCompressedBytes || descriptor.contentBytes > maximumContentBytes) throw new Error('National package exceeds loader safety ceiling');
  const parsedUrl = new URL(url, 'https://national.invalid');
  if (!['http:', 'https:'].includes(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password) throw new Error('Invalid national package URL');
  cancelled(options.signal);
  const response = await (options.fetcher ?? fetch)(url, { signal: options.signal });
  if (!response.ok || !response.body) throw new Error(`National package unavailable (${response.status}): ${descriptor.id}`);
  const compressed = await readBoundedBytes(response.body, descriptor.bytes, options.signal);
  if (await sha256(compressed.buffer) !== descriptor.sha256) throw new Error(`National compressed checksum mismatch: ${descriptor.id}`);
  cancelled(options.signal);
  const expanded = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  const content = await readBoundedBytes(expanded, descriptor.contentBytes, options.signal);
  if (await sha256(content.buffer) !== descriptor.contentSha256) throw new Error(`National content checksum mismatch: ${descriptor.id}`);
  cancelled(options.signal);
  let value: unknown;
  try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(content)); } catch { throw new Error(`Malformed national package JSON: ${descriptor.id}`); }
  return parseNationalTile(value, descriptor, manifest);
}
