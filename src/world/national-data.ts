import { assertGeodetic, geodesicDistance, geodeticToEcef, LocalFrame } from './geodesy';
import type { Geodetic } from './geodesy';
import { HOPE_COLLISION_CAP_M, HOPE_SCORING_CHAINAGE_M, sha256 } from './route';
import { readBoundedBytes } from './bounded-bytes';

export const NATIONAL_SAMPLE_FIELDS = ['longitude', 'latitude', 'canonicalChainageMetres', 'groundCGVD2013Metres', 'groundWGS84EllipsoidalMetres', 'roadSurfaceWGS84EllipsoidalMetres'] as const;
export type NationalSample = readonly [number, number, number, number, number, number | null];
export type PilotSurfaceKind = 'road' | 'terrain' | 'shoulder';
export interface PilotSurface {
  kind: PilotSurfaceKind;
  positions: readonly number[];
  indices: readonly number[];
  uvs: readonly number[];
}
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
  kind: 'unverified-national-geographic-build-manifest' | 'verified-national-world-manifest' | 'development-national-world-manifest';
  pilotMeshSchema?: 2;
  fullRouteComplete: boolean;
  productionReady: boolean;
  publicRuntimeManifest: boolean;
  chapter?: {
    kind: 'hope-water-avenue';
    scoringChainageM: number;
    routeSha256: string;
    terrainSha256: string;
  };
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
  kind: 'unverified-geographic-build-tile' | 'verified-national-world-tile' | 'development-national-world-tile';
  pilotMeshSchema?: 2;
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
  pilotSurfaces?: readonly PilotSurface[];
  pilotRoadEdges?: { start: readonly number[]; end: readonly number[] };
  pilotMeshOrigin?: Geodetic;
  pilotShoulderEdges?: { start: readonly number[]; end: readonly number[] };
  [key: string]: unknown;
}
const HASH = /^[a-f0-9]{64}$/;
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const MANIFEST_KINDS = ['unverified-national-geographic-build-manifest', 'verified-national-world-manifest', 'development-national-world-manifest'] as const;
const TILE_KINDS = ['unverified-geographic-build-tile', 'verified-national-world-tile', 'development-national-world-tile'] as const;
const PILOT_SURFACE_KINDS = ['road', 'terrain', 'shoulder'] as const;
const DEVELOPMENT_MANIFEST_KIND = 'development-national-world-manifest';
const DEVELOPMENT_TILE_KIND = 'development-national-world-tile';
const MAXIMUM_PILOT_MESH_COORDINATE_METRES = 100000;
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
function finiteDenseNumericArray(value: unknown, label: string, tupleLength: number): number[] {
  if (!Array.isArray(value) || !denseArray(value) || value.length === 0 || value.length % tupleLength !== 0 || value.some(entry => !finite(entry))) throw new Error(`Invalid ${label}`);
  return value as number[];
}
function validatePilotSurface(input: unknown): void {
  const surface = record(input, 'national pilot surface');
  if (!textIn(surface.kind, PILOT_SURFACE_KINDS)) throw new Error('Invalid national pilot surface kind');
  const positions = finiteDenseNumericArray(surface.positions, 'national pilot surface positions', 3);
  if (positions.some(entry => Math.abs(entry) > MAXIMUM_PILOT_MESH_COORDINATE_METRES)) throw new Error('National pilot mesh coordinate exceeds the validated initial-frame range');
  const vertexCount = positions.length / 3;
  const indices = surface.indices;
  if (!Array.isArray(indices) || !denseArray(indices) || indices.length === 0 || indices.length % 3 !== 0) throw new Error('Invalid national pilot surface indices');
  for (const index of indices) if (!Number.isSafeInteger(index) || (index as number) < 0 || (index as number) >= vertexCount) throw new Error('National pilot surface index is outside the vertex bounds');
  for (let triangle = 0; triangle < indices.length; triangle += 3) {
    const a = indices[triangle], b = indices[triangle + 1], c = indices[triangle + 2];
    if (a === b || a === c || b === c) throw new Error('National pilot triangle reuses a vertex index');
  }
  const uvs = finiteDenseNumericArray(surface.uvs, 'national pilot surface UVs', 2);
  if (uvs.length !== vertexCount * 2) throw new Error('National pilot UV count does not match vertices');
}
function validatePilotSurfaces(value: unknown): Map<PilotSurfaceKind, Record<string, unknown>> {
  if (!Array.isArray(value) || !denseArray(value) || value.length !== PILOT_SURFACE_KINDS.length) throw new Error('National pilot tile must contain exactly one road, terrain and shoulder surface');
  const surfaces = new Map<PilotSurfaceKind, Record<string, unknown>>();
  for (const input of value) {
    const surface = record(input, 'national pilot surface');
    validatePilotSurface(surface);
    const kind = surface.kind as PilotSurfaceKind;
    if (surfaces.has(kind)) throw new Error('National pilot tile must contain exactly one road, terrain and shoulder surface');
    surfaces.set(kind, surface);
  }
  return surfaces;
}
function validatePilotMeshEdge(value: unknown, kind: string): readonly number[] {
  if (!Array.isArray(value) || !denseArray(value) || value.length !== 6 || value.some(entry => !finite(entry))) throw new Error(`Invalid national pilot ${kind} edge`);
  return value as readonly number[];
}
function validatePilotBoundaryEdge(positions: readonly number[], indices: readonly number[], left: number, right: number, kind: string): void {
  let incident = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!, b = indices[i + 1]!, c = indices[i + 2]!;
    if (!(a === left || b === left || c === left) || !(a === right || b === right || c === right)) continue;
    const other = a !== left && a !== right ? a : b !== left && b !== right ? b : c;
    const x = positions[right * 3]! - positions[left * 3]!, y = positions[right * 3 + 1]! - positions[left * 3 + 1]!;
    const z = positions[right * 3 + 2]! - positions[left * 3 + 2]!;
    const u = positions[other * 3]! - positions[left * 3]!, v = positions[other * 3 + 1]! - positions[left * 3 + 1]!;
    const w = positions[other * 3 + 2]! - positions[left * 3 + 2]!;
    if (!(Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) > 0)) {
      throw new Error(`National pilot ${kind} boundary edge has a degenerate triangle`);
    }
    incident++;
  }
  if (incident !== 1) throw new Error(`National pilot ${kind} edge is not a boundary of the mesh`);
}
function validatePilotMeshEdges(value: unknown, surface: Record<string, unknown>, kind: string): void {
  const edges = record(value, `national pilot ${kind} edges`);
  const start = validatePilotMeshEdge(edges.start, kind), end = validatePilotMeshEdge(edges.end, kind);
  const positions = surface.positions as readonly number[];
  if (positions.length < 12) throw new Error(`Invalid national pilot ${kind} strip for edge validation`);
  const endOffset = positions.length - 6;
  for (let component = 0; component < 6; component++) {
    if (!Object.is(start[component], positions[component]) || !Object.is(end[component], positions[endOffset + component])) throw new Error(`National pilot ${kind} edge does not match mesh vertices`);
  }
  const indices = surface.indices as readonly number[];
  validatePilotBoundaryEdge(positions, indices, 0, 1, kind);
  const count = positions.length / 3;
  validatePilotBoundaryEdge(positions, indices, count - 2, count - 1, kind);
}
function validatePilotMeshOrigin(value: unknown): void {
  const origin = record(value, 'national pilot mesh origin');
  if (!finite(origin.lat) || !finite(origin.lon) || !plausibleWorldHeight(origin.height)) throw new Error('Invalid national pilot mesh origin');
  assertGeodetic({ lat: origin.lat, lon: origin.lon, height: origin.height });
}
// Digest of the decompressed Ottawa-v2 alignment, before road height reconstruction.
export const HOPE_SOURCE_SHA256 = '5cfa562e30edce981d2b909962e6a5af2b80c46c087a585ef6bad9a4bda4138a';
export const HANDOFF_RETENTION_METRES = 32;
export const CHAPTER_SOURCE_BUDGET = 128 * 1024 ** 2;
const MAX_COMPRESSED_BYTES = 8 * 1024 ** 2;
const MAX_CONTENT_BYTES = 32 * 1024 ** 2;

function validateHopeCoverage(m: NationalManifest): void {
  const chapter = m.chapter;
  if (m.kind !== 'verified-national-world-manifest' || m.pilotMeshSchema !== 2 ||
      m.fullRouteComplete || !m.productionReady || !m.publicRuntimeManifest ||
      chapter?.kind !== 'hope-water-avenue' || chapter.scoringChainageM !== HOPE_SCORING_CHAINAGE_M ||
      !digest(chapter.routeSha256) || !digest(chapter.terrainSha256) ||
      m.canonicalLengthMetres !== HOPE_COLLISION_CAP_M || m.candidateContentSha256 !== HOPE_SOURCE_SHA256 ||
      m.tileCount < 3) throw new Error('Invalid Hope streaming index');
  let end = 0, previousBytes = 0;
  for (const tile of m.tiles) {
    // At rest the retention window must never touch three tiles at once.
    if (end > 0 && tile.endChainage < HOPE_COLLISION_CAP_M &&
        tile.endChainage - end <= 2 * HANDOFF_RETENTION_METRES) throw new Error('Hope tile is too short for two-tile handoff');
    const sourceBytes = tile.bytes + 4 * tile.contentBytes;
    if (tile.startChainage !== end || !tile.collisionReady || !tile.productionReady ||
        tile.path !== `world/packages/hope-tile-${tile.sha256}.bin` ||
        tile.bytes > MAX_COMPRESSED_BYTES || tile.contentBytes > MAX_CONTENT_BYTES ||
        previousBytes + sourceBytes > CHAPTER_SOURCE_BUDGET) throw new Error('Invalid Hope tile coverage, path or budget');
    end = tile.endChainage;
    previousBytes = sourceBytes;
  }
  if (end !== HOPE_COLLISION_CAP_M) throw new Error('Incomplete Hope runout coverage');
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
  if (m.chapter !== undefined) {
    validateHopeCoverage(value as NationalManifest);
  } else if (m.kind === DEVELOPMENT_MANIFEST_KIND) {
    if (m.pilotMeshSchema !== 2) throw new Error('Invalid development national pilot mesh schema');
    if (m.fullRouteComplete || m.productionReady || m.publicRuntimeManifest || m.tiles.some(t => t.productionReady || t.collisionReady)) throw new Error('Development national pilot cannot assert production readiness');
  } else if (m.pilotMeshSchema !== undefined) throw new Error('National pilot mesh schema requires the development manifest kind');
  if (m.kind === 'unverified-national-geographic-build-manifest' && (m.productionReady || m.publicRuntimeManifest || m.fullRouteComplete || m.tiles.some(t => t.productionReady || t.collisionReady))) throw new Error('Unverified national build cannot assert production readiness');
  return freezeDeep(structuredClone(value)) as Readonly<NationalManifest>;
}
export function parseNationalTile(value: unknown, descriptor: Readonly<NationalTileDescriptor>, manifest: Readonly<NationalManifest>): Readonly<NationalTileData> {
  const t = record(value, 'national tile');
  if (t.schemaVersion !== 1 || !textIn(t.kind, TILE_KINDS) || typeof t.id !== 'string' || t.id !== descriptor.id || !digest(t.candidateContentSha256) || t.candidateContentSha256 !== manifest.candidateContentSha256 || !finite(t.startChainage) || !finite(t.endChainage) || Math.abs(t.startChainage - descriptor.startChainage) > 1e-4 || Math.abs(t.endChainage - descriptor.endChainage) > 1e-4 || !flag(t.fullRouteComplete) || !flag(t.productionReady) || !flag(t.collisionReady) || !flag(t.roadSurfaceReady) || typeof t.coordinateReferenceSystem !== 'string' || !t.coordinateReferenceSystem.includes('EPSG:4979') || typeof t.heightDatum !== 'string' || !t.heightDatum || !finite(t.maximumGeometrySpacingMetres) || t.maximumGeometrySpacingMetres <= 0 || t.maximumGeometrySpacingMetres > manifest.maximumGeometrySpacingMetres + 1e-6) throw new Error('National tile identity, datum or coverage mismatch');
  if (!Array.isArray(t.sampleFields) || !denseArray(t.sampleFields) || t.sampleFields.length !== NATIONAL_SAMPLE_FIELDS.length || t.sampleFields.some((f, i) => f !== NATIONAL_SAMPLE_FIELDS[i]) || !Array.isArray(t.samples) || !denseArray(t.samples) || t.samples.length !== descriptor.sampleCount || !Array.isArray(t.sourceSections) || !denseArray(t.sourceSections) || t.sourceSections.length !== descriptor.sourceSectionCount || !Array.isArray(t.blockers) || !denseArray(t.blockers) || t.blockers.some(v => typeof v !== 'string')) throw new Error('Invalid national tile schema');
  const hope = manifest.chapter !== undefined;
  if (hope && (t.kind !== 'verified-national-world-tile' || !t.productionReady || !t.collisionReady ||
      !t.roadSurfaceReady || t.blockers.length || t.startChainage !== descriptor.startChainage ||
      t.endChainage !== descriptor.endChainage)) throw new Error('Hope tile is missing verified collision coverage');
  const tolerance = hope ? 0 : 1e-4;
  let previous = -Infinity;
  for (let index = 0; index < t.samples.length; index++) {
    const sample: unknown = t.samples[index];
    if (!Array.isArray(sample) || sample.length !== 6 || !denseArray(sample)) throw new Error('Invalid national geographic sample');
    const [lon, lat, chainage, groundCGVD2013, ground, road] = sample;
    if (!finite(lon) || !finite(lat) || !finite(chainage) || !finite(groundCGVD2013) || !finite(ground) || !(road === null || finite(road))) throw new Error('Invalid national geographic sample');
    if (hope && road === null) throw new Error('Hope road surface height is missing');
    if (!plausibleWorldHeight(groundCGVD2013) || !plausibleWorldHeight(ground) || !(road === null || plausibleWorldHeight(road))) throw new Error('Implausible national world height');
    assertGeodetic({ lat, lon, height: ground });
    if (chainage <= previous || (index > 0 && chainage - previous > t.maximumGeometrySpacingMetres + .01) || (index === 0 && Math.abs(chainage - descriptor.startChainage) > tolerance) || (index === t.samples.length - 1 && Math.abs(chainage - descriptor.endChainage) > tolerance)) throw new Error('National sample spacing or chainage mismatch');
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
    if (typeof section.sourceId !== 'string' || !section.sourceId || !finite(startChainage) || !finite(endChainage) || endChainage <= startChainage || startChainage < descriptor.startChainage - tolerance || endChainage > descriptor.endChainage + tolerance) throw new Error('Invalid national source provenance');
    if (Math.abs(startChainage - coveredChainage) > tolerance) throw new Error('National source provenance coverage gap, overlap or ordering mismatch');
    coveredChainage = endChainage;
  }
  if (Math.abs(coveredChainage - descriptor.endChainage) > tolerance) throw new Error('National source provenance coverage gap, overlap or ordering mismatch');
  if ((manifest.kind === DEVELOPMENT_MANIFEST_KIND) !== (t.kind === DEVELOPMENT_TILE_KIND)) throw new Error('Development national pilot manifest/tile kind mismatch');
  if (t.kind === DEVELOPMENT_TILE_KIND || hope) {
    if (t.pilotMeshSchema !== 2 || manifest.pilotMeshSchema !== 2) throw new Error('Invalid development national pilot mesh schema');
    if (!hope && (t.fullRouteComplete || t.productionReady || t.collisionReady || t.roadSurfaceReady || descriptor.productionReady || descriptor.collisionReady)) throw new Error('Development national pilot cannot assert production readiness');
    validatePilotMeshOrigin(t.pilotMeshOrigin);
    const surfaces = validatePilotSurfaces(t.pilotSurfaces);
    validatePilotMeshEdges(t.pilotRoadEdges, surfaces.get('road')!, 'road');
    validatePilotMeshEdges(t.pilotShoulderEdges, surfaces.get('shoulder')!, 'shoulder');
  } else if (t.pilotMeshSchema !== undefined || t.pilotSurfaces !== undefined || t.pilotRoadEdges !== undefined || t.pilotShoulderEdges !== undefined || t.pilotMeshOrigin !== undefined) throw new Error('National pilot mesh fields require the development tile kind');
  if (t.kind === 'unverified-geographic-build-tile' && (t.productionReady || t.collisionReady || t.roadSurfaceReady || t.fullRouteComplete)) throw new Error('Unverified national tile cannot assert production readiness');
  if ((t.kind === 'verified-national-world-tile' && (manifest.kind !== 'verified-national-world-manifest' || !descriptor.productionReady || !descriptor.collisionReady)) || (t.productionReady && !descriptor.productionReady) || (t.collisionReady && !descriptor.collisionReady) || (t.roadSurfaceReady && (!descriptor.productionReady || !descriptor.collisionReady)) || (t.fullRouteComplete && !manifest.fullRouteComplete)) throw new Error('Verified national tile cannot promote an unverified manifest descriptor');
  // A fully separate candidate column may exist, but cannot fill a null road sample.
  if (t.reconstructionCandidates !== undefined) record(t.reconstructionCandidates, 'road reconstruction candidates');
  return freezeDeep(value) as Readonly<NationalTileData>;
}
export function nationalCollisionBlockers(manifest: Readonly<NationalManifest>, descriptor: Readonly<NationalTileDescriptor>, tile: Readonly<NationalTileData>, allowDevelopmentPilot = false): string[] {
  const blockers = [...tile.blockers];
  if (manifest.kind === DEVELOPMENT_MANIFEST_KIND) {
    if (!allowDevelopmentPilot) blockers.push('Development national pilot is disabled');
    if (tile.kind !== DEVELOPMENT_TILE_KIND) blockers.push('Development national pilot tile kind mismatch');
    if (tile.samples.some(sample => sample[5] === null)) blockers.push('Verified road surface heights are missing');
    return [...new Set(blockers)];
  }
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
  if (left.pilotMeshSchema === 2 || right.pilotMeshSchema === 2 || left.kind === DEVELOPMENT_TILE_KIND || right.kind === DEVELOPMENT_TILE_KIND) {
    if (left.kind !== right.kind) throw new Error('National development pilot seam kind mismatch');
    if (!left.pilotMeshOrigin || !right.pilotMeshOrigin) throw new Error('National development pilot seam has no mesh frame');
    const lFrame = new LocalFrame(left.pilotMeshOrigin), rFrame = new LocalFrame(right.pilotMeshOrigin);
    for (const [kind, l, r] of [
      ['road', left.pilotRoadEdges?.end, right.pilotRoadEdges?.start],
      ['shoulder', left.pilotShoulderEdges?.end, right.pilotShoulderEdges?.start],
    ] as const) {
      if (!l || !r) throw new Error(`National development pilot seam ${kind} edge mismatch`);
      for (let i = 0; i < 6; i += 3) {
        const p = lFrame.localToEcef({ x: l[i]!, y: l[i + 1]!, z: l[i + 2]! });
        const q = rFrame.localToEcef({ x: r[i]!, y: r[i + 1]!, z: r[i + 2]! });
        if (Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) > .002) throw new Error(`National development pilot seam ${kind} edge mismatch`);
      }
    }
  }
}
function cancelled(signal?: AbortSignal): void { if (signal?.aborted) throw new DOMException('National package load cancelled', 'AbortError'); }
export { readBoundedBytes };
export interface NationalReadOptions {
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  /** Independent safety ceiling even if an untrusted manifest declares a larger package. */
  maximumCompressedBytes?: number;
  maximumContentBytes?: number;
}
export async function readNationalPackage(descriptor: Readonly<NationalTileDescriptor>, manifest: Readonly<NationalManifest>, url: string, options: NationalReadOptions = {}): Promise<Readonly<NationalTileData>> {
  const maximumCompressedBytes = byteCeiling(options.maximumCompressedBytes, MAX_COMPRESSED_BYTES, 'maximumCompressedBytes');
  const maximumContentBytes = byteCeiling(options.maximumContentBytes, MAX_CONTENT_BYTES, 'maximumContentBytes');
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
