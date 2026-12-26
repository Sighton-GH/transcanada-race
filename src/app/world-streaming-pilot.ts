import { NationalStreamingCoordinator, unlessStopped } from '../world/national-streaming';
import type { NationalDemand, NationalInstallationContext, NationalInstaller, NationalOccupiedSpan, NationalReadiness, NationalStagedTile, NationalStreamingOptions } from '../world/national-streaming';
import { CHAPTER_SOURCE_BUDGET, HANDOFF_RETENTION_METRES, parseNationalManifest, type NationalManifest } from '../world/national-data';
import type { NationalTileData, NationalTileDescriptor, PilotSurfaceKind } from '../world/national-data';
import { LocalFrame, geodesicDistance } from '../world/geodesy';
import { mapBack, mapInto, rigidFrame, type FrameLike } from '../world/drive-frame';
import type { Geodetic, Vec3 } from '../world/geodesy';
import { readBoundedBytes } from '../world/bounded-bytes';
import { WorldRoute } from '../world/route';
import { corridorGradingSteps, corridorStrips, fitUv, reshapeCarriageway, routeUndivided } from '../world/corridor-grading';
import { corridorGroundSteps, groundAcross, roadsAcrossAt, type CorridorGroundInput, type GroundNeighbour } from '../world/corridor-ground';
import { buildInterchangeTile, edgeLineBreaks, interchangePlans, rampOpeningAt } from '../world/interchanges';
import { buildStructureTile, type OverpassApproach } from '../world/highway-structures';
import { carveRiverbeds, clearSpans, waterCrossingsFor, waterSurfacesForTile } from '../world/water-crossings';
import { riverSurfacesForTile, sceneryFor } from '../world/canyon-scenery';
import type { WaterCrossing } from '../world/corridor-spec';
import type { PreparedRoadMarkings, SurfaceMesh } from '../render/world';
import { partitionStreamedSurface, SURFACE_PARTITION_METRES, type RenderPartition } from '../render/mesh-geometry';
import type { GameRenderer } from '../render/renderer';
import type { PhysicsWorld } from './physics-world';
import { localTreeWater, placeTileTrees, trunkFor, vegetationForRoute } from '../render/roadside-trees';
import { SurfaceSampler } from '../world/surface-sampler';
import type { SolidTrunk } from './tree-colliders';
import { loadOsmRoadside, type OsmRoadside } from '../world/osm-roadside';
import { HOPE_HIGHWAY_1_OSM_ROADSIDE } from '../world/generated/hope-highway-1-osm-roadside';
import { osmRoadsideFor } from '../world/osm-roadside-routes';
import { buildingMeshes, tileBuildingSteps, type PlacedBuilding } from '../world/roadside-buildings';
import { facadeSteps } from '../world/building-shapes';
import { facadeBytes } from '../world/facade-mesh';
import { roadSignsIn } from '../world/road-signs';
import { signTileMeshes } from '../world/road-sign-meshes';
import { blendIntoJoin, cutPast, eastmostLon, joinApron, loadedSections, joinStrips, moveIntoFrame, sectionTileReader, type PilotSection, type SectionSource, type SectionTile } from './race-section-tiles';
import { JOIN_BLEND_M, joinOffset } from '../world/route-sections';
import { pastSectionStart } from '../world/section-join-bend';
import { groundCoverGroups } from '../world/ground-cover';
import type { TileWorkshop } from './tile-workshop';
import { surfacePieces } from './surface-pieces';
export type { PilotSection } from './race-section-tiles';

type PilotRenderer = Pick<GameRenderer, 'useStreamedSurfaces' | 'installStreamedSurface'> & Partial<Pick<GameRenderer, 'prepareStreamedRoadMarkings' | 'stageStreamedSurface'>>;
type PhysicsSurface = ReturnType<PhysicsWorld['addSurface']>;
type PilotCoverageMode = 'fixed' | 'handoff';
const PREPARATION_SLICE_MS = 20;
/** Time one frame gives to creating the colliders and buffers of a tile that is ready. */
const STAGING_SLICE_MS = 4;
/** A package that runs on past the next section's start keeps this much road past the join (half a 12 m mesh row). */
const JOIN_OVERLAP_M = 6;
/** Runtime earthworks for the estimated source corridor (see corridor-grading.ts). */
export interface PilotGrading {
  waterLevelLocal?: number;
  /** Where to build the opposite carriageway; defaults to the route's own rule. */
  opposite?: (chainage: number) => boolean;
  /** Rivers and sea under bridges; defaults to the route's corridor data. */
  waterCrossings?: readonly WaterCrossing[];
  /** Coarse ground height in the route frame (the section's elevation grid), for the terrain apron. */
  ground?: (x: number, z: number) => number | undefined;
}
/** Surfaces graded at runtime beside the package's road, terrain and shoulder. */
type RuntimeSurfaceKind = 'barrier' | 'rail' | 'structure' | 'water-silty' | 'water-clear' | 'water-sea' | 'building' | 'roof' | 'sign' | 'sign-metal';
interface PilotSurfaceLease {
  groundCoordinates?: number;
  tileId: string;
  kind: PilotSurfaceKind | RuntimeSurfaceKind;
  /** Drawn but never collided with (water). */
  visualOnly?: boolean;
  mesh: SurfaceMesh;
  anchor: Vec3;
  uvs: readonly number[];
  collision: PhysicsSurface | null;
  visualDispose: (() => void) | null;
  accountedBytes: number;
  /** Terrain only: what the tiles beside this one need to meet its ground. */
  groundNeighbour?: GroundNeighbour;
}
interface PilotSurfaceAccounting {
  sharedMeshBytes: number;
  collisionBytes: number;
  renderConversionBytes: number;
  renderResidentBytes: number;
  renderIntermediateBytes: number;
  objectOverheadBytes: number;
  totalBytes: number;
}

const PILOT_MANIFEST_URL = '/world/stream-pilot/manifest.json';
const MAXIMUM_PILOT_MANIFEST_BYTES = 64 * 1024;
const PILOT_TILE_PATH = /^world\/stream-pilot\/tile-[a-f0-9]{64}\.bin$/;
const SURFACE_KINDS: readonly PilotSurfaceKind[] = ['road', 'terrain', 'shoulder'];
const MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES = 100_000;
// Every integer in this range is representable in the runtime's Float32 transforms.
const MAXIMUM_SURFACE_ANCHOR_METRES = 2 ** 24;
/** Conservative bookkeeping inputs, not a heap measurement or performance claim. */
const ACCOUNTING_COLLISION_BVH_BYTES_PER_TRIANGLE = 128;
const ACCOUNTING_OBJECT_BYTES_PER_SURFACE = 4096;

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid ${label}`);
  return value as Record<string, unknown>;
}
function assertActive(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException('World streaming pilot cancelled', 'AbortError');
}

async function yieldForPresentation(signal: AbortSignal, frames: 1 | 2 = 2): Promise<void> {
  if (typeof window === 'undefined') return;
  assertActive(signal);
  await new Promise<void>(resolve => {
    let frame: number | undefined;
    let timer: number | undefined;
    const finish = () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      if (timer !== undefined) window.clearTimeout(timer);
      window.document.removeEventListener('visibilitychange', onVisibilityChange);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const queueTask = () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      frame = undefined;
      timer ??= window.setTimeout(finish, 0);
    };
    const onVisibilityChange = () => { if (window.document.hidden) queueTask(); };
    signal.addEventListener('abort', finish, { once: true });
    window.document.addEventListener('visibilitychange', onVisibilityChange);
    if (window.document.hidden) queueTask();
    // Let a render iteration run before scheduling synchronous tile installation.
    else frame = window.requestAnimationFrame(frames === 1 ? queueTask : () => { frame = window.requestAnimationFrame(queueTask); });
  });
  assertActive(signal);
}

async function readBoundedResponse(response: Response, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.body) throw new Error('Streaming pilot manifest response body is unavailable');
  const contentLength = response.headers.has('content-encoding') ? null : response.headers.get('content-length');
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) throw new Error('Streaming pilot manifest has an invalid Content-Length');
    const expectedBytes = Number(contentLength);
    if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 1 || expectedBytes > MAXIMUM_PILOT_MANIFEST_BYTES) throw new Error('Streaming pilot manifest exceeds its byte bound');
    return readBoundedBytes(response.body, expectedBytes, signal);
  }
  const reader = response.body.getReader();
  const abort = () => { void reader.cancel('World streaming pilot cancelled').catch(() => undefined); };
  signal.addEventListener('abort', abort, { once: true });
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      assertActive(signal);
      if (done) break;
      total += value.byteLength;
      if (total > MAXIMUM_PILOT_MANIFEST_BYTES) throw new Error('Streaming pilot manifest exceeds its byte bound');
      chunks.push(value);
    }
    if (!total) throw new Error('Streaming pilot manifest response body is empty');
    const output = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.byteLength; }
    return output;
  } catch (error) {
    void reader.cancel(error).catch(() => undefined);
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
    reader.releaseLock();
  }
}
async function fetchPilotManifest(signal: AbortSignal, fetcher: typeof fetch): Promise<unknown> {
  assertActive(signal);
  const response = await fetcher(PILOT_MANIFEST_URL, { cache: 'no-cache', signal, redirect: 'error', mode: 'same-origin' });
  if (!response.ok) throw new Error(`Streaming pilot manifest unavailable (${response.status})`);
  const bytes = await readBoundedResponse(response, signal);
  assertActive(signal);
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw new Error('Malformed streaming pilot manifest JSON'); }
}
export function validatePilotManifest(value: unknown, route: WorldRoute, routeHash: string, terrainHash: string, coverageMode: PilotCoverageMode): void {
  const manifest = record(value, 'streaming pilot manifest');
  if (manifest.kind !== 'development-national-world-manifest' || manifest.pilotMeshSchema !== 2 || manifest.canonicalLengthMetres !== route.length || manifest.pilotRouteSha256 !== routeHash || manifest.pilotTerrainSha256 !== terrainHash) throw new Error('Streaming pilot manifest does not match this development route and terrain');
  if (route.data.nationalChainageOffsetMetres !== undefined && route.data.nationalChainageOffsetMetres !== manifest.nationalChainageOffsetMetres) throw new Error('Streaming pilot manifest does not match this national chainage offset');
  if (!Array.isArray(manifest.tiles) || (coverageMode === 'fixed' ? manifest.tiles.length !== 2 : manifest.tiles.length < 3)) {
    const required = coverageMode === 'handoff' ? 'at least 3' : '2';
    throw new Error(`Streaming pilot requires ${required} tile descriptors in ${coverageMode} mode`);
  }
  for (const input of manifest.tiles) {
    const tile = record(input, 'streaming pilot tile descriptor');
    if (typeof tile.path !== 'string' || !PILOT_TILE_PATH.test(tile.path) || tile.path !== `world/stream-pilot/tile-${tile.sha256}.bin`) throw new Error('Streaming pilot tile path must match its checksum in the fixed development namespace');
  }
}
function surfaceAccounting(positionsLength: number, indicesLength: number, uvLength: number): PilotSurfaceAccounting {
  const triangles = indicesLength / 3;
  const sharedMeshBytes = positionsLength * 4 + indicesLength * 4;
  const collisionBytes = positionsLength * 4 + indicesLength * 4 + triangles * ACCOUNTING_COLLISION_BVH_BYTES_PER_TRIANGLE;
  const renderConversionBytes = (positionsLength + indicesLength + uvLength) * 8;
  const renderResidentBytes = positionsLength * 4 * 2 + indicesLength * 4 + uvLength * 4;
  const renderIntermediateBytes = (positionsLength * 2 + indicesLength + uvLength) * 8;
  const totalBytes = sharedMeshBytes + collisionBytes + renderConversionBytes + renderResidentBytes + renderIntermediateBytes + ACCOUNTING_OBJECT_BYTES_PER_SURFACE;
  if (!Number.isSafeInteger(totalBytes)) throw new Error('Streaming pilot surface accounting overflow');
  return { sharedMeshBytes, collisionBytes, renderConversionBytes, renderResidentBytes, renderIntermediateBytes, objectOverheadBytes: ACCOUNTING_OBJECT_BYTES_PER_SURFACE, totalBytes };
}
/** A building surface is solid as given and drawn from its facades' own buffers (kept in memory and on the GPU). */
function buildingAccounting(surface: Pick<SurfaceMesh, 'positions' | 'indices'>, facades: Parameters<typeof facadeBytes>[0]): number {
  const { sharedMeshBytes, collisionBytes, objectOverheadBytes } = surfaceAccounting(surface.positions.length, surface.indices.length, 0);
  return sharedMeshBytes + collisionBytes + 2 * facadeBytes(facades) + objectOverheadBytes * (1 + facades.length);
}
/** Bytes a surface prepared in the worker keeps: its arrays, what is drawn (on the page and on the GPU) and its collision tree. */
function residentSurfaceBytes(mesh: SurfaceMesh, uvs: number): number {
  const parts = [...(mesh.prepared?.surface ?? []), ...Object.values(mesh.prepared?.cover ?? {}).flat()];
  const drawn = parts.reduce((sum, part) => sum + [part.positions, part.normals, part.uvs, part.colors, part.indices].reduce((bytes, list) => bytes + (ArrayBuffer.isView(list) ? list.byteLength : list.length * 8), 0), 0);
  const arrays = mesh.positions.byteLength + mesh.indices.byteLength;
  return Math.ceil(arrays * 2 + uvs * 8 + drawn * 2 + mesh.indices.length / 3 * ACCOUNTING_COLLISION_BVH_BYTES_PER_TRIANGLE + ACCOUNTING_OBJECT_BYTES_PER_SURFACE);
}
function checkChapterTile(tile: Readonly<NationalTileData>, route: WorldRoute): void {
  // Baked tiles follow the published package; corridor corrections are applied afterwards.
  for (const [lon, lat, station, , , height] of tile.samples) {
    const expected = route.source.sample(station);
    if (height === null || Math.abs(expected.height - height) > .02 ||
        geodesicDistance(expected, {lon, lat}) > .02) throw new Error('Hope tile departs from the loaded route');
  }
  // Lower bound for the first route knot, then one pass over this tile only.
  let first = 0, last = route.points.length;
  while (first < last) {
    const mid = (first + last) >>> 1;
    if (route.points[mid]!.chainage < tile.startChainage) first = mid + 1;
    else last = mid;
  }
  for (const section of tile.sourceSections) {
    while (first < route.points.length && route.points[first]!.chainage < section.endChainage) {
      if (route.points[first++]!.sourceId !== section.sourceId) throw new Error('Hope tile skips a route source transition');
    }
    if (route.sample(section.startChainage).sourceId !== section.sourceId) {
      throw new Error('Hope tile source does not match the loaded route');
    }
  }
}

/** What a tile's ground is told about the tiles beside it. */
interface GroundBeside {
  neighbours?: readonly GroundNeighbour[];
  /** Another section's package goes on before / after this tile; the ground stops at the join (own chainage). */
  joins?: CorridorGroundInput['joins']; fromM?: number; toM?: number;
  /** Height of that section's ground, in this tile's own frame, where it is already installed. */
  across?: CorridorGroundInput['across'];
  roadsAcross?: CorridorGroundInput['roadsAcross'];
}
function* prepareSurfaces(tile: Readonly<NationalTileData>, frame: LocalFrame, route: WorldRoute, grading?: PilotGrading, mark?: (phase: string) => void, beside: GroundBeside = {}): Generator<void, PilotSurfaceLease[]> {
  const { pilotSurfaces: payloads, pilotMeshOrigin: origin } = tile;
  if (!payloads || !origin) throw new Error('Streaming pilot tile does not contain framed surfaces');
  const midpoint = route.source.sample((tile.startChainage + tile.endChainage) / 2);
  if (Math.abs(origin.lat - midpoint.lat) > 1e-9 || Math.abs(origin.lon - midpoint.lon) > 1e-9 || Math.abs(origin.height - midpoint.height) > .001) {
    throw new Error('Streaming pilot mesh origin does not match the source route midpoint');
  }
  const { matrix: m, translation: t } = new LocalFrame(origin).transformTo(frame);
  const snap = (value: number) => Math.round(value / SURFACE_PARTITION_METRES) * SURFACE_PARTITION_METRES;
  const anchor = { x: snap(t.x), y: snap(t.y), z: snap(t.z) };
  if (![anchor.x, anchor.y, anchor.z].every(n => Number.isInteger(n) && Math.abs(n) <= MAXIMUM_SURFACE_ANCHOR_METRES)) {
    throw new Error('Streaming pilot mesh anchor exceeds the installed coordinate bounds');
  }
  // Subtract the anchor in double precision before storing vertex offsets.
  const tx = t.x - anchor.x, ty = t.y - anchor.y, tz = t.z - anchor.z;
  const leases: PilotSurfaceLease[] = payloads.map(payload => {
    const positions = new Float32Array(payload.positions.length);
    for (let i = 0; i < positions.length; i += 3) {
      const x = payload.positions[i]!, y = payload.positions[i + 1]!, z = payload.positions[i + 2]!;
      positions[i] = m[0] * x + m[1] * y + m[2] * z + tx;
      positions[i + 1] = m[3] * x + m[4] * y + m[5] * z + ty;
      positions[i + 2] = m[6] * x + m[7] * y + m[8] * z + tz;
    }
    if (!positions.every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES)) throw new Error('Streaming pilot mesh exceeds the installed coordinate bounds');
    const mesh: SurfaceMesh = { positions, indices: Uint32Array.from(payload.indices) };
    if (payload.kind !== 'shoulder') mesh.interval = [tile.startChainage, tile.endChainage];
    const accounting = surfaceAccounting(mesh.positions.length, mesh.indices.length, payload.uvs.length);
    return { tileId: tile.id, kind: payload.kind, mesh, anchor, uvs: payload.uvs, collision: null, visualDispose: null, accountedBytes: accounting.totalBytes };
  });
  mark?.('transform:end');
  if (!grading) return leases;
  yield;
  const terrain = leases.find(lease => lease.kind === 'terrain'), shoulder = leases.find(lease => lease.kind === 'shoulder');
  const road = leases.find(lease => lease.kind === 'road');
  if (!terrain || !shoulder || !road) return leases;
  const interval: readonly [number, number] = [tile.startChainage, tile.endChainage];
  const plans = interchangePlans(route).filter(p => p.toM >= interval[0] - 1500 && p.fromM <= interval[1] + 1500);
  const carriageway = { route, anchor, interval, road: road.mesh.positions, shoulder: shoulder.mesh.positions, undivided: routeUndivided(route) };
  const strips = corridorStrips(carriageway);
  if (strips) for (const [lease, strip] of [[road, strips.road], [shoulder, strips.shoulder]] as const) {
    lease.mesh = { ...lease.mesh, positions: strip.positions, indices: strip.indices };
    lease.uvs = strip.uvs;
    lease.accountedBytes = surfaceAccounting(strip.positions.length, strip.indices.length, strip.uvs.length).totalBytes;
  }
  // A package without one row per source station keeps its own rows, moved to the cross-section.
  const shaped = strips ? { road: strips.road.positions, shoulder: strips.shoulder.positions } : reshapeCarriageway(carriageway);
  if (![shaped.road, shaped.shoulder].every(p => p.every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES))) throw new Error('Shaped carriageway exceeds the installed coordinate bounds');
  road.mesh = { ...road.mesh, positions: shaped.road };
  shoulder.mesh = { ...shoulder.mesh, positions: shaped.shoulder };
  mark?.('reshape:end');
  const crossings = grading.waterCrossings ?? waterCrossingsFor(route.id);
  const opposite = grading.opposite ?? ((chainage: number) => route.hasOppositeCarriageway(chainage)), undivided = routeUndivided(route);
  // One closed surface under and around everything (corridor-ground.ts), in place of the package's strip.
  const groundInterval: readonly [number, number] = [Math.max(interval[0], beside.fromM ?? -Infinity), Math.min(interval[1], beside.toM ?? Infinity)];
  const made = yield* corridorGroundSteps({ route, anchor, interval: groundInterval, opposite, undivided, shoulder: shoulder.mesh.positions, natural: terrain.mesh, coarse: grading.ground,
    neighbours: beside.neighbours, joins: beside.joins, across: beside.across, roadsAcross: beside.roadsAcross,
    carve: positions => { carveRiverbeds(positions, anchor, crossings, route, frame, interval); } });
  const uvAt = fitUv(terrain.mesh.positions, terrain.uvs), groundUvs: number[] = [];
  for (let i = 0; i < made.positions.length; i += 3) groundUvs.push(...uvAt(made.positions[i]!, made.positions[i + 2]!));
  terrain.mesh = { ...terrain.mesh, positions: made.positions, indices: made.indices };
  terrain.uvs = groundUvs;
  terrain.groundCoordinates = made.positions.length;
  terrain.groundNeighbour = { route, interval: groundInterval, heights: made.heights, border: made.border };
  mark?.('ground:end');
  yield;
  const graded = yield* corridorGradingSteps({ route, anchor, interval: [tile.startChainage, tile.endChainage], clearSpans: clearSpans(crossings), undivided, opposite,
    openings: plans.length ? rampOpeningAt(route, plans) : undefined,
    terrain: { positions: terrain.mesh.positions, indices: terrain.mesh.indices, uvs: [...terrain.uvs] },
    shoulder: { positions: shoulder.mesh.positions, indices: shoulder.mesh.indices, uvs: [...shoulder.uvs] } });
  mark?.('grade:end');
  yield;
  for (const [lease, surface] of [[terrain, graded.terrain], [shoulder, graded.shoulder]] as const) {
    if (!surface.positions.every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES)) throw new Error('Graded corridor exceeds the installed coordinate bounds');
    lease.mesh = { ...lease.mesh, positions: surface.positions, indices: surface.indices };
    lease.uvs = surface.uvs;
    lease.accountedBytes = surfaceAccounting(surface.positions.length, surface.indices.length, surface.uvs.length).totalBytes;
  }
  if (graded.opposite.indices.length) {
    const other = graded.opposite;
    if (!other.positions.every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES)) throw new Error('Opposite carriageway exceeds the installed coordinate bounds');
    const base = road.mesh.positions.length / 3;
    const positions = new Float32Array(road.mesh.positions.length + other.positions.length);
    positions.set(road.mesh.positions); positions.set(other.positions, road.mesh.positions.length);
    const indices = new Uint32Array(road.mesh.indices.length + other.indices.length);
    indices.set(road.mesh.indices); indices.set(Array.from(other.indices, i => i + base), road.mesh.indices.length);
    road.mesh = { ...road.mesh, positions, indices };
    road.uvs = [...road.uvs, ...other.uvs];
    road.accountedBytes = surfaceAccounting(positions.length, indices.length, road.uvs.length).totalBytes;
  }
  yield;
  const interchangeStructure = plans.length ? addInterchanges(route, anchor, interval, plans, road, terrain) : null;
  mark?.('structure:end');
  yield;
  // Overpasses and the covered tunnel (highway-structures.ts): deck pavement joins the road,
  // earth cover and approach fills the terrain, concrete the structure and steel the rails.
  const extra = addHighwayStructures(route, anchor, interval, road, terrain, made.approaches);
  mark?.('highway-structures:end');
  yield;
  // Bridge concrete (main-line decks, piers and abutments; interchange decks, piers and
  // abutments) is solid: it collides like the barriers, from either side.
  let structure = interchangeStructure ? joinSurfaces(graded.structure, interchangeStructure) : graded.structure;
  if (extra?.structure.indices.length) structure = joinSurfaces(structure, extra.structure);
  const rail = extra?.steel.indices.length ? joinSurfaces(graded.rail, extra.steel) : graded.rail;
  const runtime: Array<[RuntimeSurfaceKind, { positions: Float32Array; indices: Uint32Array; uvs: number[] }, boolean]> = [
    ['barrier', graded.barrier, false], ['rail', rail, false], ['structure', structure, false],
    ...[...waterSurfacesOfTile(route, crossings, frame, anchor, [tile.startChainage, tile.endChainage]), ...made.water].map(w => [`water-${w.tone}`, w, true] as [RuntimeSurfaceKind, typeof w, boolean]),
  ];
  for (const [kind, surface, visualOnly] of runtime) {
    if (!surface.indices.length || leases.some(lease => lease.kind === kind)) continue;
    if (!surface.positions.every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES)) throw new Error(`Corridor ${kind} exceeds the installed coordinate bounds`);
    leases.push({ tileId: tile.id, kind, visualOnly, mesh: { positions: surface.positions, indices: surface.indices }, anchor, uvs: surface.uvs, collision: null, visualDispose: null,
      accountedBytes: surfaceAccounting(surface.positions.length, surface.indices.length, surface.uvs.length).totalBytes });
  }
  return leases;
}

/** Water under bridges (water-crossings.ts) and rivers beside the road (canyon-scenery.ts), one surface per tone. */
function waterSurfacesOfTile(route: WorldRoute, crossings: readonly WaterCrossing[], frame: FrameLike, anchor: Vec3, interval: readonly [number, number]): Array<{ tone: string; positions: Float32Array; indices: Uint32Array; uvs: number[] }> {
  const scenery = sceneryFor(route.id);
  const all = [...waterSurfacesForTile(crossings, interval, route, frame, anchor), ...(scenery ? riverSurfacesForTile(scenery, route, frame, anchor, interval) : [])];
  const byTone = new Map<string, { positions: Float32Array; indices: Uint32Array; uvs: number[] }>();
  for (const surface of all) { const had = byTone.get(surface.tone); byTone.set(surface.tone, had ? joinSurfaces(had, surface) : surface); }
  return [...byTone.entries()].map(([tone, surface]) => ({ tone, ...surface }));
}

/** Joins two surfaces with the same vertex layout. */
function joinSurfaces(a: { positions: Float32Array; indices: Uint32Array; uvs: readonly number[] }, b: { positions: Float32Array; indices: Uint32Array; uvs: readonly number[] }): { positions: Float32Array; indices: Uint32Array; uvs: number[] } {
  const positions = new Float32Array(a.positions.length + b.positions.length), base = a.positions.length / 3;
  positions.set(a.positions); positions.set(b.positions, a.positions.length);
  const indices = new Uint32Array(a.indices.length + b.indices.length);
  indices.set(a.indices); indices.set(Array.from(b.indices, i => i + base), a.indices.length);
  return { positions, indices, uvs: [...a.uvs, ...b.uvs] };
}

/**
 * Ramps and crossroad pavement join the road surface, their earthworks the terrain, and the ramp
 * paint rides along as road overlays. Returns the bridge concrete, which joins the tile's
 * structure surface (drawn and collided with it).
 */
function addInterchanges(route: WorldRoute, anchor: Vec3, interval: readonly [number, number], plans: Parameters<typeof buildInterchangeTile>[0]['plans'], road: PilotSurfaceLease, terrain: PilotSurfaceLease): { positions: Float32Array; indices: Uint32Array; uvs: number[] } | null {
  const pieces = buildInterchangeTile({ route, anchor, interval, plans, terrain: { positions: terrain.mesh.positions, indices: terrain.mesh.indices } });
  const finite = (p: Float32Array) => p.every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES);
  if (![pieces.road, pieces.skirts, pieces.structure].every(piece => finite(piece.positions)) || !pieces.paint.every(line => line.rows.every(r => [...r.left, ...r.right].every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES)))) throw new Error('Interchange geometry exceeds the installed coordinate bounds');
  const append = (lease: PilotSurfaceLease, extra: { positions: Float32Array; indices: Uint32Array }, uvs: readonly number[]) => {
    if (!extra.indices.length) return;
    const base = lease.mesh.positions.length / 3, positions = new Float32Array(lease.mesh.positions.length + extra.positions.length);
    positions.set(lease.mesh.positions); positions.set(extra.positions, lease.mesh.positions.length);
    const indices = new Uint32Array(lease.mesh.indices.length + extra.indices.length);
    indices.set(lease.mesh.indices); indices.set(Array.from(extra.indices, i => i + base), lease.mesh.indices.length);
    lease.mesh = { ...lease.mesh, positions, indices };
    lease.uvs = [...lease.uvs, ...uvs];
  };
  const paint = road.mesh;
  append(road, pieces.road, pieces.road.uvs);
  const uvAt = fitUv(terrain.mesh.positions, terrain.uvs), skirtUvs: number[] = [];
  for (let i = 0; i < pieces.skirts.positions.length; i += 3) skirtUvs.push(...uvAt(pieces.skirts.positions[i]!, pieces.skirts.positions[i + 2]!));
  append(terrain, pieces.skirts, skirtUvs);
  road.mesh.overlays = { paintSurface: paint, paint: pieces.paint, edgeBreaks: edgeLineBreaks(route, plans ?? []) };
  // Draped paint: about four vertices a source row once cut at the pavement's triangle edges.
  const paintRows = pieces.paint.reduce((sum, line) => sum + line.rows.length, 0);
  const overlayBytes = surfaceAccounting(paintRows * 8 * 3, paintRows * 4 * 6, paintRows * 8 * 2).totalBytes;
  road.accountedBytes = surfaceAccounting(road.mesh.positions.length, road.mesh.indices.length, road.uvs.length).totalBytes + overlayBytes;
  terrain.accountedBytes = surfaceAccounting(terrain.mesh.positions.length, terrain.mesh.indices.length, terrain.uvs.length).totalBytes;
  return pieces.structure.indices.length ? pieces.structure : null;
}

/**
 * Overpass and tunnel pieces of a tile (src/world/highway-structures.ts): deck pavement is
 * appended to the road surface and earth to the terrain; returns the concrete and steel.
 */
function addHighwayStructures(route: WorldRoute, anchor: Vec3, interval: readonly [number, number], road: PilotSurfaceLease, terrain: PilotSurfaceLease, approaches?: ReadonlyMap<string, OverpassApproach>): { structure: { positions: Float32Array; indices: Uint32Array; uvs: number[] }; steel: { positions: Float32Array; indices: Uint32Array; uvs: number[] } } | null {
  const pieces = buildStructureTile({ route, anchor, interval, approaches, terrain: { positions: terrain.mesh.positions, indices: terrain.mesh.indices } });
  if (!pieces.structure.indices.length && !pieces.ground.indices.length && !pieces.road.indices.length && !pieces.steel.indices.length) return null;
  const finite = (p: Float32Array) => p.every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES);
  if (![pieces.road, pieces.ground, pieces.structure, pieces.steel].every(piece => finite(piece.positions))) throw new Error('Highway structure geometry exceeds the installed coordinate bounds');
  const append = (lease: PilotSurfaceLease, extra: { positions: Float32Array; indices: Uint32Array }, uvs: readonly number[]) => {
    if (!extra.indices.length) return;
    const base = lease.mesh.positions.length / 3, positions = new Float32Array(lease.mesh.positions.length + extra.positions.length);
    positions.set(lease.mesh.positions); positions.set(extra.positions, lease.mesh.positions.length);
    const indices = new Uint32Array(lease.mesh.indices.length + extra.indices.length);
    indices.set(lease.mesh.indices); indices.set(Array.from(extra.indices, i => i + base), lease.mesh.indices.length);
    lease.mesh = { ...lease.mesh, positions, indices };
    lease.uvs = [...lease.uvs, ...uvs];
    lease.accountedBytes += surfaceAccounting(extra.positions.length, extra.indices.length, uvs.length).totalBytes;
  };
  append(road, pieces.road, pieces.road.uvs);
  const uvAt = fitUv(terrain.mesh.positions, terrain.uvs), groundUvs: number[] = [];
  for (let i = 0; i < pieces.ground.positions.length; i += 3) groundUvs.push(...uvAt(pieces.ground.positions[i]!, pieces.ground.positions[i + 2]!));
  append(terrain, pieces.ground, groundUvs);
  return { structure: pieces.structure, steel: pieces.steel };
}

/**
 * The OpenStreetMap roadside file of a route (water and buildings beside the road), or
 * null when the route has none or it cannot be read. Scenery only: a failure leaves the
 * modelled planting and no buildings, and is reported once.
 */
export async function roadsideFor(route: WorldRoute, worldFetch: typeof fetch): Promise<OsmRoadside | null> {
  const index = osmRoadsideFor(route.id);
  if (!index?.available || (route.id === HOPE_HIGHWAY_1_OSM_ROADSIDE.routeId && !route.endsAtHope)) return null;
  try { return await loadOsmRoadside(index, worldFetch); } catch (error) {
    console.warn('OpenStreetMap roadside file unavailable; drawing the modelled planting without buildings', error);
    return null;
  }
}

/**
 * Places the buildings of a terrain tile once, on the final graded terrain, as solid wall and
 * roof surfaces; the walls carry what is drawn (`facades`). Returns them so the trees keep out.
 */
async function placeTerrainBuildings(route: WorldRoute, leases: PilotSurfaceLease[], osm: OsmRoadside | null, slice?: { signal: AbortSignal; tileSignal: AbortSignal }): Promise<PlacedBuilding[]> {
  const terrain = leases.find(lease => lease.kind === 'terrain');
  if (!osm || !terrain?.mesh.interval || !vegetationForRoute(route)) return [];
  // A metro tile holds several hundred footprints: hand the frame back every PREPARATION_SLICE_MS.
  let sliceStart = slice ? performance.now() : 0;
  const run = async <T>(steps: Generator<void, T, void>): Promise<T> => {
    let step = steps.next();
    while (!step.done) {
      if (slice && performance.now() - sliceStart >= PREPARATION_SLICE_MS) {
        await yieldForPresentation(slice.tileSignal);
        assertActive(slice.signal);
        assertActive(slice.tileSignal);
        sliceStart = performance.now();
      }
      step = steps.next();
    }
    return step.value;
  };
  const buildings = await run(tileBuildingSteps({ route, osm, sampler: new SurfaceSampler([terrain.mesh], 48), anchor: terrain.anchor, interval: terrain.mesh.interval }));
  if (!buildings.length) return buildings;
  const facades = await run(facadeSteps(buildings, terrain.anchor));
  const { walls, roofs } = buildingMeshes(buildings, terrain.anchor);
  for (const [kind, surface] of [['building', walls], ['roof', roofs]] as const) {
    if (!surface.indices.length) continue;
    if (!surface.positions.every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES)) throw new Error(`Roadside ${kind} exceeds the installed coordinate bounds`);
    leases.push({ tileId: terrain.tileId, kind, mesh: { positions: surface.positions, indices: surface.indices, ...(kind === 'building' ? { facades } : {}) }, anchor: terrain.anchor, uvs: surface.uvs, collision: null, visualDispose: null,
      accountedBytes: buildingAccounting(surface, kind === 'building' ? facades : []) });
  }
  return buildings;
}

/**
 * Places the road signs of a terrain tile once, on the final graded terrain
 * (src/world/road-signs.ts): the lettered faces (drawn only) and their galvanised backs, posts
 * and cantilevers (drawn and collided with).
 */
function placeTerrainSigns(route: WorldRoute, leases: PilotSurfaceLease[]): number {
  const terrain = leases.find(lease => lease.kind === 'terrain');
  if (!terrain?.mesh.interval) return 0;
  const signs = roadSignsIn(route, terrain.mesh.interval[0], terrain.mesh.interval[1]);
  if (!signs.length) return 0;
  const { faces, metal, placed } = signTileMeshes({ route, signs, sampler: new SurfaceSampler([terrain.mesh], 48), anchor: terrain.anchor });
  for (const [kind, surface] of [['sign', faces], ['sign-metal', metal]] as const) {
    if (!surface.indices.length) continue;
    if (!surface.positions.every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES)) throw new Error(`Road ${kind} exceeds the installed coordinate bounds`);
    leases.push({ tileId: terrain.tileId, kind, visualOnly: kind === 'sign', mesh: { positions: surface.positions, indices: surface.indices, ...(kind === 'sign' ? { signPanels: faces.panels } : {}) },
      anchor: terrain.anchor, uvs: surface.uvs, collision: null, visualDispose: null,
      accountedBytes: surfaceAccounting(surface.positions.length, surface.indices.length, surface.uvs.length).totalBytes });
  }
  return placed;
}

/**
 * Places the roadside trees of a terrain tile once, on the final graded terrain, out of mapped
 * water and away from the tile's buildings. The renderer draws `mesh.trees`; the solid ones
 * become trunk colliders near the player.
 */
function plantTerrainTrees(route: WorldRoute, leases: readonly PilotSurfaceLease[], grading?: PilotGrading, osm?: OsmRoadside | null, buildings?: readonly PlacedBuilding[], joined = false): SolidTrunk[] {
  const spec = vegetationForRoute(route), terrain = leases.find(lease => lease.kind === 'terrain');
  // A joined race route draws exactly the installer's trees, so a section without planting has none.
  if (!spec && joined && terrain) terrain.mesh = { ...terrain.mesh, trees: [] };
  if (!spec || !terrain?.mesh.interval) return [];
  const interval = terrain.mesh.interval;
  const trees = placeTileTrees({ route, spec, sampler: new SurfaceSampler([terrain.mesh], 48), anchor: terrain.anchor, interval, osm, buildings,
    inLocalWater: localTreeWater(route, grading?.waterLevelLocal, interval) });
  terrain.mesh = { ...terrain.mesh, trees };
  return trees.flatMap(tree => trunkFor(tree) ?? []);
}

interface InstallationCounts {
  peakInstalledTiles: number;
  peakCoverage?: { ids: string[]; installedTileId: string; atMs: number; pins: NationalStreamingCoordinator['coveragePins'] };
}

/**
 * How much road stays in memory: six tiles (about 13 km), or four on a phone or tablet and on devices that report
 * little memory. Safari and Firefox report none, so a touch screen without a mouse counts as a phone.
 */
export function roadMemory(device: { deviceMemory?: number; maxTouchPoints?: number } | undefined = typeof navigator === 'undefined' ? undefined : navigator,
  coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches): { tiles: number; installedBytes: number } {
  const small = (device?.deviceMemory !== undefined && device.deviceMemory <= 4) || (coarse && (device?.maxTouchPoints ?? 0) > 0);
  return small ? { tiles: 4, installedBytes: 160 * 1024 ** 2 } : { tiles: 6, installedBytes: 256 * 1024 ** 2 };
}
type InstallArguments = [route: WorldRoute, routeHash: string, terrainHash: string, physics: PhysicsWorld, renderer: PilotRenderer, signal: AbortSignal, startupMark?: (phase: string) => void, coverageMode?: PilotCoverageMode, chapterIndex?: Readonly<NationalManifest>, grading?: PilotGrading, worldFetch?: typeof fetch, sections?: readonly PilotSection[] | SectionSource, startWorkshop?: () => TileWorkshop | null];
/** What streaming a joined race route asks of the route itself; everything else is asked of a tile's own section. */
export interface JoinedRoad { readonly length: number; readonly frame: FrameLike; readonly sections: { readonly length: number } }
/** What the tile worker needs of the installer (tile-workshop-host.ts). */
export interface WorkshopParts {
  installer: NationalInstaller;
  frame: FrameLike;
  descriptors: ReadonlyMap<string, Readonly<NationalTileDescriptor>>;
  readTile(descriptor: Readonly<NationalTileDescriptor>, signal: AbortSignal): Promise<Readonly<NationalTileData>>;
}

/** Shared tiled collision/render installer. Development data requires explicit opt-in. */
export class WorldStreamingPilot {
  private disposed = false;
  private constructor(
    private readonly coordinator: NationalStreamingCoordinator,
    private readonly descriptors: readonly Readonly<NationalTileDescriptor>[],
    private readonly surfaces: readonly PilotSurfaceLease[],
    private readonly meshOrigins: ReadonlyMap<string, Geodetic>,
    private readonly removeAbortListener: () => void,
    private readonly rendererRef: { current: PilotRenderer | null },
    readonly seamM: number,
    private readonly counts: InstallationCounts,
    private readonly tileWorkshop: TileWorkshop | null,
    private readonly sections: SectionSource | null,
    private readonly sectionsReady: (tileId: string, signal: AbortSignal) => Promise<void>,
  ) {}

  static install(...args: InstallArguments): Promise<WorldStreamingPilot> {
    return WorldStreamingPilot.build(null, ...args) as Promise<WorldStreamingPilot>;
  }
  /** The same installer over a joined race route's packages, without a streaming window of its own: the tile worker's. */
  static workshop(road: JoinedRoad, physics: PhysicsWorld, renderer: PilotRenderer, sections: readonly PilotSection[] | SectionSource): Promise<WorkshopParts> {
    return WorldStreamingPilot.build(parts => parts, road, '', '', physics, renderer, new AbortController().signal, undefined, 'handoff', undefined, {}, undefined, sections) as Promise<WorkshopParts>;
  }
  private static async build(adopt: ((parts: WorkshopParts) => WorkshopParts) | null, whole: JoinedRoad, routeHash: string, terrainHash: string, physics: PhysicsWorld, renderer: PilotRenderer, signal: AbortSignal, startupMark?: (phase: string) => void, coverageMode: PilotCoverageMode = 'fixed', chapterIndex?: Readonly<NationalManifest>, grading?: PilotGrading,
    /** Reads `/world/...` (a race leg maps it onto its own folder, see legWorldFetch). */
    worldFetch: typeof fetch = (input, init) => fetch(input, init),
    /** A joined race route (route.sections): each section's package, all in memory or loaded as they are needed. */
    sections?: readonly PilotSection[] | SectionSource,
    /** Prepares tiles off the page once the first road is in (tile-workshop.ts). */
    startWorkshop?: () => TileWorkshop | null): Promise<WorldStreamingPilot | WorkshopParts> {
    assertActive(signal);
    let coordinator: NationalStreamingCoordinator | null = null;
    const abortStartup = () => {
      if (!coordinator) return;
      try { coordinator.dispose(); } catch (error) { console.warn('Streaming pilot startup disposal failed', error); }
    };
    signal.addEventListener('abort', abortStartup, { once: true });
    /** A single package is prepared with its whole route; a joined race route's tiles with their own section's. */
    const single = (): WorldRoute => { if (whole instanceof WorldRoute) return whole; throw new Error('A single world package streams with its own route'); };
    try {
      let manifest: Readonly<NationalManifest>;
      let source: SectionSource | undefined;
      const localTiles = new WeakMap<object, { tile: Readonly<NationalTileData>; source: SectionTile }>();
      if (sections && !Array.isArray(sections)) {
        source = sections as SectionSource;
      } else if (Array.isArray(sections) && sections.length) {
        const all = sections as readonly PilotSection[], manifests: Readonly<NationalManifest>[] = [];
        for (const section of all) {
          const value = await fetchPilotManifest(signal, section.fetch);
          validatePilotManifest(value, section.route, section.routeSha256, section.terrainSha256, coverageMode);
          manifests.push(parseNationalManifest(value));
        }
        source = loadedSections(all, manifests, whole.length, section => roadsideFor(section.route, section.fetch));
      }
      if (source) {
        if (chapterIndex || coverageMode !== 'handoff' || source.places.length !== whole.sections.length) throw new Error('A joined race route streams every section in handoff mode');
        manifest = source.manifest;
      } else if (chapterIndex) {
        manifest = parseNationalManifest(chapterIndex);
        if (coverageMode !== 'handoff' || !single().data.chapterFinish || !manifest.chapter ||
            manifest.chapter.routeSha256 !== routeHash || manifest.chapter.terrainSha256 !== terrainHash ||
            manifest.canonicalLengthMetres !== whole.length) throw new Error('Hope installation requires matching streamed coverage');
      } else {
        if (single().data.chapterFinish) throw new Error('Hope cannot use development collision');
        const manifestValue = await fetchPilotManifest(signal, worldFetch);
        validatePilotManifest(manifestValue, single(), routeHash, terrainHash, coverageMode);
        manifest = parseNationalManifest(manifestValue);
        if (manifest.kind !== 'development-national-world-manifest') throw new Error('Streaming pilot manifest kind changed during validation');
      }
      startupMark?.('pilot-manifest-ready');
      const descriptors = new Map(manifest.tiles.map(tile => [tile.id, tile]));
      const committedSurfaces: PilotSurfaceLease[] = [];
      /** Ground of the tiles prepared so far and not yet released, for the tiles beside them. */
      const groundOfTiles = new Map<string, GroundNeighbour>();
      const committedTileIds = new Set<string>();
      const counts: InstallationCounts = { peakInstalledTiles: 0 };
      const meshOrigins = new Map<string, Geodetic>();
      const rendererRef: { current: PilotRenderer | null } = { current: renderer };
      // A joined race route reads each section's roadside file from that section's folder.
      const roadside = source ? null : roadsideFor(single(), worldFetch);
      let workshop: TileWorkshop | null = null;
      /** The last step of an installation: everything a prepared tile puts into the world, held back until its commit. */
      const stageTile = async (tile: Readonly<NationalTileData>, descriptor: Readonly<NationalTileDescriptor>, leases: PilotSurfaceLease[], trunks: SolidTrunk[], residentBytes: number, context: NationalInstallationContext,
        railPartitions?: RenderPartition[], roadMarkings?: PreparedRoadMarkings, released?: () => void): Promise<NationalStagedTile> => {
        const cleanups: Array<(() => void) | undefined> = [];
        let published = false;
        const release = () => {
          railPartitions = undefined;
          roadMarkings = undefined;
          const errors: unknown[] = [];
          for (let index = cleanups.length - 1; index >= 0; index--) {
            const cleanup = cleanups[index];
            if (!cleanup) continue;
            try { cleanup(); cleanups[index] = undefined; } catch (error) { errors.push(error); }
          }
          if (errors.length) throw new AggregateError(errors, 'Streaming pilot resource cleanup incomplete');
          if (published) {
            for (const lease of leases) {
              const index = committedSurfaces.indexOf(lease);
              if (index !== -1) committedSurfaces.splice(index, 1);
            }
            meshOrigins.delete(tile.id);
            committedTileIds.delete(tile.id);
            published = false;
          }
          released?.();
          released = undefined;
        };
        // In a browser the costly part goes in switched off, a few milliseconds a frame: the colliders and the
        // buffers of a large tile together take longer than several frames. The commit then only switches them on.
        const ahead = new Map<PilotSurfaceLease, { colliders: PhysicsSurface[]; target: PilotRenderer | null; show?: () => void }>();
        if (typeof window !== 'undefined' && typeof (physics as Partial<PhysicsWorld>).stageSurface === 'function') {
          let sliceStart = performance.now();
          const pace = async () => {
            if (performance.now() - sliceStart < STAGING_SLICE_MS) return;
            await yieldForPresentation(context.signal, 1);
            assertActive(signal);
            sliceStart = performance.now();
          };
          try {
            // The ground goes last: its trees show at once.
            for (const lease of [...leases].sort((a, b) => Number(a.kind === 'terrain') - Number(b.kind === 'terrain'))) {
              const target = rendererRef.current, colliders: PhysicsSurface[] = [], entry: { colliders: PhysicsSurface[]; target: PilotRenderer | null; show?: () => void } = { colliders, target };
              ahead.set(lease, entry);
              if (!lease.visualOnly) for (const part of surfacePieces(lease.mesh)) {
                startupMark?.(`tile:${tile.id}:${lease.kind}:collision:begin`);
                const collider = physics.stageSurface(part, lease.anchor, lease.kind === 'terrain');
                colliders.push(collider); cleanups.push(() => physics.removeSurface(collider));
                startupMark?.(`tile:${tile.id}:${lease.kind}:collision:end`);
                await pace();
              }
              if (!target?.stageStreamedSurface) continue;
              if (lease.kind === 'road' && !roadMarkings) roadMarkings = target.prepareStreamedRoadMarkings?.(lease.mesh, lease.anchor);
              await pace();
              startupMark?.(`tile:${tile.id}:${lease.kind}:visual:begin`);
              const visual = target.stageStreamedSurface(tile.id, lease.kind, lease.mesh, lease.uvs, lease.anchor, lease.kind === 'rail' ? railPartitions : undefined, lease.kind === 'road' ? roadMarkings : undefined);
              startupMark?.(`tile:${tile.id}:${lease.kind}:visual:end`);
              entry.show = visual.show; lease.visualDispose = visual.dispose;
              cleanups.push(() => { if (!lease.visualDispose) return; lease.visualDispose(); lease.visualDispose = null; });
              await pace();
            }
            assertActive(context.signal);
          } catch (error) { release(); throw error; }
        }
        let commitAttempted = false;
        const stage: NationalStagedTile = {
          tileId: tile.id,
          sourceContentSha256: descriptor.contentSha256,
          residentBytes,
          commit: () => {
            if (commitAttempted) throw new Error(`Streaming pilot stage commit attempted twice: ${tile.id}`);
            commitAttempted = true;
            const visualTarget = rendererRef.current;
            for (const lease of leases) {
              const ready = ahead.get(lease);
              if (ready) {
                for (const collider of ready.colliders) physics.enableSurface(collider);
                if (ready.target === visualTarget) { ready.show?.(); continue; }
                // The renderer was replaced meanwhile: its successor draws the tile, the colliders stay.
                lease.visualDispose = visualTarget?.installStreamedSurface(tile.id, lease.kind, lease.mesh, lease.uvs, lease.anchor) ?? null;
                cleanups.push(() => { lease.visualDispose?.(); lease.visualDispose = null; });
                continue;
              }
              startupMark?.(`tile:${tile.id}:${lease.kind}:collision:begin`);
              lease.collision = lease.visualOnly ? null : physics.addSurface(lease.mesh, lease.anchor, lease.kind === 'terrain');
              cleanups.push(() => {
                if (!lease.collision) return;
                physics.removeSurface(lease.collision);
                lease.collision = null;
              });
              startupMark?.(`tile:${tile.id}:${lease.kind}:collision:end`);
              if (visualTarget) {
                startupMark?.(`tile:${tile.id}:${lease.kind}:visual:begin`);
                lease.visualDispose = visualTarget.installStreamedSurface(tile.id, lease.kind, lease.mesh, lease.uvs, lease.anchor,
                  lease.kind === 'rail' ? railPartitions : undefined, lease.kind === 'road' ? roadMarkings : undefined);
                startupMark?.(`tile:${tile.id}:${lease.kind}:visual:end`);
              }
              cleanups.push(() => {
                if (!lease.visualDispose) return;
                lease.visualDispose();
                lease.visualDispose = null;
              });
            }
            railPartitions = undefined;
            roadMarkings = undefined;
            // Fakes in tests may stand in for the physics world without trees.
            const treeField = (physics as Partial<PhysicsWorld>).trees;
            if (treeField && trunks.length) {
              treeField.addTile(tile.id, trunks);
              cleanups.push(() => treeField.removeTile(tile.id));
            }
            committedSurfaces.push(...leases);
            meshOrigins.set(tile.id, tile.pilotMeshOrigin!);
            committedTileIds.add(tile.id);
            if (committedTileIds.size > counts.peakInstalledTiles) {
              counts.peakInstalledTiles = committedTileIds.size;
              if (startupMark && coordinator) counts.peakCoverage = {
                ids: [...committedTileIds], installedTileId: tile.id, atMs: performance.now(), pins: coordinator.coveragePins,
              };
            }
            published = true;
            return { tileId: tile.id, sourceContentSha256: descriptor.contentSha256, residentBytes, dispose: release };
          },
          discard: release,
        };
        return stage;
      };
      const readHere = source ? sectionTileReader(source, localTiles) : undefined;
      const here = {
        /** Prepares a tile in this thread. `letGo` lets go of what it is made from, once it leaves the road. */
        prepare: async (tile: Readonly<NationalTileData>, descriptor: Readonly<NationalTileDescriptor>, context: NationalInstallationContext, letGo: () => void): Promise<NationalStagedTile> => {
          // Read by the worker, which then could not prepare it: read again here, with its raw surfaces.
          if (readHere && !localTiles.has(tile)) tile = await readHere(descriptor, manifest, '', { signal: context.signal });
          startupMark?.(`tile:${tile.id}:mesh:begin`);
          if (chapterIndex) checkChapterTile(tile, single());
          const markPreparation = startupMark ? (phase: string) => startupMark(`tile:${tile.id}:mesh:${phase}`) : undefined;
          // A joined race route prepares each tile as its own package would, in its package's frame.
          const own = source ? localTiles.get(tile) : undefined;
          if (source && !own) throw new Error(`Race route tile was not read from its section: ${tile.id}`);
          const ownRoute = own?.source.section.route ?? single(), ownFrame = own ? ownRoute.packageFrame : rigidFrame(context.frame);
          const ownGrading = own ? (own.source.section.grading ?? grading) : grading;
          const section_ = own?.source.section, sectionAt = own?.source.index ?? 0;
          const beside: GroundBeside = {};
          if (section_) {
            const isFirst = sectionAt === 0, isLast = sectionAt === source!.places.length - 1;
            beside.joins = { before: !isFirst && tile.startChainage <= section_.startM + 1e-6, after: !isLast && tile.endChainage >= section_.endM - 1e-6 };
            const next = beside.joins.after ? await source!.section(sectionAt + 1) : undefined, previous = beside.joins.before ? await source!.section(sectionAt - 1) : undefined;
            assertActive(signal);
            assertActive(context.signal);
            // Beyond Banff the two sections' ground meets out to the sides as well, where the road turns at the join.
            const wideBefore = beside.joins.before && !!ownRoute.data.corridor, wideAfter = beside.joins.after && !!next!.route.data.corridor;
            if (wideBefore || wideAfter) beside.joins.wide = true;
            if (wideAfter) {
              const past = pastSectionStart(next!.route, section_.endM - next!.offsetM, source!.joinBend(sectionAt + 1)), to = ownFrame.transformTo(next!.route.packageFrame), { y } = ownRoute.sample(section_.endM - section_.offsetM);
              beside.joins.pastNext = (x, z) => { const p = to.point({ x, y, z }); return past(p.x, p.z); };
            }
            // The other section's ground stands where its own tile was moved to; back the way it came.
            const toOwn = (placed: NonNullable<GroundNeighbour['placed']>) => mapBack(context.frame, ownFrame, placed.eastmostLon);
            const placedAt = (of: PilotSection | undefined, atM: number) => of && [...groundOfTiles.values()].find(g => g.route === of.route && g.placed && Math.abs(g.interval[atM === of.startM ? 0 : 1] + of.offsetM - atM) < 1)?.placed;
            beside.fromM = section_.startM - section_.offsetM;
            if (!isLast) beside.toM = section_.endM - section_.offsetM;
            // The start of a section is bent onto the end of the one before it (blendIntoJoin).
            const bend = (to: number) => { const join = source!.joinBend(to)!; return (p: { x: number; z: number }, chainage: number, lateral = 0, heading = 0) => joinOffset(join, p, chainage, lateral, heading); };
            const moved = (p: Vec3, d: Vec3): Vec3 => ({ x: p.x + d.x, y: p.y + d.y, z: p.z + d.z });
            beside.roadsAcross = [
              ...(beside.joins.before ? roadsAcrossAt(previous!.route, section_.startM - previous!.offsetM - 80, section_.startM - previous!.offsetM, previous!.route.packageFrame.transformTo(ownFrame)) : []),
              ...(beside.joins.after ? roadsAcrossAt(next!.route, section_.endM - next!.offsetM, section_.endM - next!.offsetM + 80, next!.route.packageFrame.transformTo(ownFrame), (p, s, lateral, heading) => moved(p, bend(sectionAt + 1)(p, s, lateral, heading))) : []),
            ];
            const back = beside.joins.before ? placedAt(previous, section_.startM) : undefined, on = beside.joins.after ? placedAt(next, section_.endM) : undefined;
            /** On the other section's side of the join. */
            const beyond = (of: PilotSection, atM: number, sign: 1 | -1) => {
              const own = ownRoute.sample(atM - section_.offsetM), to = ownFrame.transformTo(of.route.packageFrame), at = atM - of.offsetM;
              return (x: number, z: number) => { const p = to.point({ x, y: own.y, z }); return (of.route.project(p.x, p.z, at, 1200).chainage - at) * sign > .5; };
            };
            if (back) {
              const at = bend(sectionAt);
              const theirs = beyond(previous!, section_.startM, -1), pastStart = wideBefore ? pastSectionStart(ownRoute, section_.startM - section_.offsetM) : undefined;
              beside.across = { before: groundAcross(back, toOwn(back), pastStart ? (x, z, fromX, fromZ) => theirs(x, z) || pastStart(fromX, fromZ) < 0 : theirs, (x, z) => { const p = ownRoute.project(x, z, JOIN_BLEND_M / 2, JOIN_BLEND_M + 1500); return p.chainage < JOIN_BLEND_M ? at({ x, z }, p.chainage, p.lateral, p.sample.heading) : undefined; }) };
            } else if (on) {
              const theirs = beyond(next!, section_.endM, 1), past = beside.joins.pastNext;
              beside.across = { after: groundAcross(on, toOwn(on), past ? (x, z, fromX, fromZ) => theirs(x, z) || past(fromX, fromZ) > .5 : theirs) };
            }
          }
          beside.neighbours = [...groundOfTiles.values()];
          const steps = prepareSurfaces(own?.tile ?? tile, ownFrame, ownRoute, ownGrading, markPreparation, beside);
          const canYield = !!grading && typeof window !== 'undefined';
          let sliceStart = canYield ? performance.now() : 0;
          let step = steps.next();
          while (!step.done) {
            if (canYield && performance.now() - sliceStart >= PREPARATION_SLICE_MS) {
              markPreparation?.('yield');
              await yieldForPresentation(context.signal);
              assertActive(signal);
              sliceStart = performance.now();
              markPreparation?.('resume');
            }
            step = steps.next();
          }
          let leases = step.value;
          const madeGround = leases.find(lease => lease.kind === 'terrain')?.groundNeighbour;
          markPreparation?.('surfaces:end');
          if (canYield && performance.now() - sliceStart >= PREPARATION_SLICE_MS) await yieldForPresentation(context.signal);
          assertActive(signal);
          assertActive(context.signal);
          let trunks: SolidTrunk[];
          if (own) {
            const { section } = own.source, local = own.tile;
            // A package that runs on past the next section's start (Hope's Water Avenue run-out) is cut at the join.
            if (section.endM < whole.length && local.endChainage > section.endM - section.offsetM + 1e-6)
              // Keep half a mesh row past the join, so the two packages' pavements overlap there instead of leaving a gap.
              leases = cutPast(leases, ownRoute, section.endM - section.offsetM + JOIN_OVERLAP_M, local.endChainage);
            const ground = leases.find(l => l.kind === 'terrain');
            const scenery = sceneryFor(ownRoute.id);
            if (scenery && ground) ground.mesh = { ...ground.mesh, groundCover: groundCoverGroups(scenery, ownRoute, ground.mesh.positions, ground.mesh.indices, ground.anchor, [local.startChainage, local.endChainage], vegetationForRoute(ownRoute)) };
            const osm = await source!.roadside(own.source.index);
            assertActive(signal);
            assertActive(context.signal);
            const buildings = await placeTerrainBuildings(ownRoute, leases, osm, canYield ? { signal, tileSignal: context.signal } : undefined);
            if (buildings.length && canYield) {
              markPreparation?.('buildings:end');
              await yieldForPresentation(context.signal);
              assertActive(signal);
            }
            placeTerrainSigns(ownRoute, leases);
            trunks = plantTerrainTrees(ownRoute, leases, ownGrading, osm, buildings, true);
            const road = leases.find(lease => lease.kind === 'road');
            // The start of a section is bent onto the end of the one before it (src/world/route-sections.ts).
            const joinBend = source!.joinBend(own.source.index);
            if (joinBend && local.startChainage < section.startM - section.offsetM + JOIN_BLEND_M) trunks = blendIntoJoin(leases, trunks, ownRoute, joinBend);
            const east = eastmostLon(leases, ownFrame), toFrame = mapInto(ownFrame, context.frame, east);
            trunks = moveIntoFrame(leases, trunks, toFrame);
            if (ground && madeGround) madeGround.placed = { positions: ground.mesh.positions, indices: ground.mesh.indices, anchor: ground.anchor, eastmostLon: east };
            if (own.source.index > 0 && road && local.startChainage <= section.startM - section.offsetM + 1e-6) {
              // The first tile of a section carries an apron under the join with the section before it.
              const before = await source!.section(own.source.index - 1);
              const beforeM = Math.min(before.route.length, section.startM - before.offsetM);
              const apron = joinApron({ route: before.route, atM: beforeM, toFrame: mapInto(before.route.packageFrame, context.frame, before.route.sample(beforeM).lon) },
                { route: ownRoute, atM: section.startM - section.offsetM, toFrame, bend: joinBend }, road.anchor, road.mesh);
              const strips = joinBend && ownRoute.data.corridor ? joinStrips({ route: ownRoute, atM: section.startM - section.offsetM, toFrame, bend: joinBend }, road.anchor, road.mesh) : [];
              for (const piece of [apron, ...strips]) {
                const base = road.mesh.positions.length / 3, positions = new Float32Array(road.mesh.positions.length + piece.positions.length);
                positions.set(road.mesh.positions); positions.set(piece.positions, road.mesh.positions.length);
                const indices = new Uint32Array(road.mesh.indices.length + piece.indices.length);
                indices.set(road.mesh.indices); indices.set(Array.from(piece.indices, i => i + base), road.mesh.indices.length);
                road.mesh = { ...road.mesh, positions, indices };
                road.uvs = [...road.uvs, ...piece.uvs];
              }
            }
            for (const lease of leases) {
              if (lease.mesh.interval) lease.mesh = { ...lease.mesh, interval: [tile.startChainage, tile.endChainage] };
              const breaks = lease.mesh.overlays?.edgeBreaks;
              if (breaks?.length) lease.mesh = { ...lease.mesh, overlays: { ...lease.mesh.overlays, edgeBreaks: breaks.map(b => ({ ...b, fromM: b.fromM + section.offsetM, toM: b.toM + section.offsetM })) } };
              lease.accountedBytes = lease.kind === 'building' || lease.kind === 'roof' ? buildingAccounting(lease.mesh, lease.mesh.facades ?? []) : surfaceAccounting(lease.mesh.positions.length, lease.mesh.indices.length, lease.uvs.length).totalBytes;
            }
          } else {
            const osm = await roadside;
            assertActive(signal);
            assertActive(context.signal);
            const buildings = await placeTerrainBuildings(ownRoute, leases, osm, canYield ? { signal, tileSignal: context.signal } : undefined);
            if (buildings.length && canYield) {
              markPreparation?.('buildings:end');
              await yieldForPresentation(context.signal);
              assertActive(signal);
            }
            placeTerrainSigns(ownRoute, leases);
            trunks = plantTerrainTrees(ownRoute, leases, grading, osm, buildings);
          }
          startupMark?.(`tile:${tile.id}:mesh:end`);
          let residentBytes = leases.reduce((sum, lease) => sum + lease.accountedBytes, 0);
          if (!Number.isSafeInteger(residentBytes) || residentBytes < 1 || residentBytes > context.maximumResidentBytes) throw new Error('Streaming pilot tile exceeds its installed byte accounting bound');
          let railPartitions: RenderPartition[] | undefined;
          let roadMarkings: PreparedRoadMarkings | undefined;
          if (canYield) {
            await yieldForPresentation(context.signal);
            assertActive(signal);
            const visualTarget = rendererRef.current;
            const road = leases.find(lease => lease.kind === 'road');
            if (road && visualTarget?.prepareStreamedRoadMarkings) {
              startupMark?.(`tile:${tile.id}:road:markings:begin`);
              roadMarkings = visualTarget.prepareStreamedRoadMarkings(road.mesh, road.anchor);
              startupMark?.(`tile:${tile.id}:road:markings:end`);
              if (roadMarkings) {
                // Account for the staged numeric arrays and their installed vertex buffers.
                for (const part of [...roadMarkings.center, ...roadMarkings.edges]) {
                  residentBytes += (part.positions.length + part.normals.length + part.indices.length + part.uvs.length + part.colors.length) * 12
                    + ACCOUNTING_OBJECT_BYTES_PER_SURFACE;
                }
                if (!Number.isSafeInteger(residentBytes) || residentBytes > context.maximumResidentBytes) throw new Error('Streamed road markings exceed the installed byte accounting bound');
                await yieldForPresentation(context.signal);
                assertActive(signal);
              }
            }
            const rail = rendererRef.current && leases.find(lease => lease.kind === 'rail');
            if (rail) {
              // Prepare CPU buffers under the tile reservation. Upload and publish with the colliders.
              startupMark?.(`tile:${tile.id}:rail:partition:begin`);
              railPartitions = partitionStreamedSurface('rail', rail.mesh.positions, rail.mesh.indices, rail.uvs);
              startupMark?.(`tile:${tile.id}:rail:partition:end`);
              await yieldForPresentation(context.signal);
            }
            startupMark?.(`tile:${tile.id}:install:ready`);
          }
          if (madeGround) {
            groundOfTiles.delete(tile.id); groundOfTiles.set(tile.id, madeGround);
            // Never more than the tiles that can be resident, whoever releases them.
            for (const id of groundOfTiles.keys()) { if (groundOfTiles.size <= 8) break; groundOfTiles.delete(id); }
          }
          workshop?.stand(tile.id);
          const id = tile.id;
          return stageTile(tile, descriptor, leases, trunks, residentBytes, context, railPartitions, roadMarkings,
            () => { if (madeGround && groundOfTiles.get(id) === madeGround) groundOfTiles.delete(id); workshop?.leave(id); letGo(); });
        },
      };
      const installer: NationalInstaller = {
        prepare: async (tile, context) => {
          assertActive(signal);
          assertActive(context.signal);
          const descriptor = descriptors.get(tile.id);
          if (!descriptor) throw new Error(`Streaming pilot tile is missing its manifest descriptor: ${tile.id}`);
          const made = await workshop?.prepare(tile.id, context.signal);
          if (made) {
            const leases = made.surfaces.map(({ kind, mesh, uvs, anchor, solid }): PilotSurfaceLease => ({ tileId: tile.id, kind: kind as PilotSurfaceLease['kind'], visualOnly: !solid, mesh, uvs, anchor, collision: null, visualDispose: null,
              accountedBytes: kind === 'building' || kind === 'roof' ? buildingAccounting(mesh, mesh.facades ?? []) : residentSurfaceBytes(mesh, uvs.length) }));
            try { assertActive(signal); assertActive(context.signal); } catch (error) { made.release(); throw error; }
            return stageTile(tile, descriptor, leases, made.trunks, leases.reduce((sum, lease) => sum + lease.accountedBytes, 0), context, undefined, undefined, made.release);
          }
          // The sections it is made from stay in memory until it leaves the road: the ground beside it joins its own.
          const letGo = source?.hold(tile.id) ?? (() => undefined);
          try { return await here.prepare(tile, descriptor, context, letGo); } catch (error) { letGo(); throw error; }
        },
      };
      if (adopt) {
        if (!readHere) throw new Error('The tile workshop prepares the tiles of a joined race route');
        return adopt({ installer, frame: whole.frame, descriptors, readTile: (descriptor, stop) => readHere(descriptor, manifest, '', { signal: stop }) });
      }
      assertActive(signal);
      renderer.useStreamedSurfaces();
      assertActive(signal);
      const sectionsReady = async (tileId: string, stop: AbortSignal) => { if (source && !await workshop?.load(tileId, stop)) await unlessStopped(source.ready(tileId), stop); };
      const options: NationalStreamingOptions = {
        origin: whole.frame.origin,
        frame: whole.frame,
        resolveUrl: tile => '/' + tile.path,
        fetcher: (url, init) => worldFetch(url, { ...init, redirect: 'error', mode: 'same-origin' }),
        ...(readHere ? { readTile: async (descriptor, from, url, read) => await workshop?.read(descriptor.id, read.signal) ?? readHere(descriptor, from, url, read), sectionJoins: source!.places.slice(1).map(section => section.startM),
          // The tile's section first, in the worker or here, however long that takes: only the tile's own download has a time limit.
          ready: (descriptor: Readonly<NationalTileDescriptor>, stop: AbortSignal) => sectionsReady(descriptor.id, stop) } : {}),
        installer,
        allowDevelopmentPilot: !chapterIndex,
        // Hand-offs can include a trailing actor, the player and multiple
        // forward tiles. Keep the byte budgets enforced independently.
        maximumResidentTiles: coverageMode === 'handoff' ? roadMemory().tiles : 2,
        retentionMetres: coverageMode === 'handoff' ? HANDOFF_RETENTION_METRES : whole.length,
        sourceBudgetBytes: CHAPTER_SOURCE_BUDGET,
        installedBudgetBytes: roadMemory().installedBytes,
        // Room for four installed tiles while a fifth is staged under its per-tile bound.
        maximumInstalledBytesPerTile: 48 * 1024 ** 2,
        // A dropped connection repairs itself while the car still has road ahead.
        retryDelaysMs: [250, 1000, 3000],
        readTimeoutMs: 12_000,
      };
      assertActive(signal);
      coordinator = new NationalStreamingCoordinator(manifest, options);
      startupMark?.('coverage:begin');
      const readiness = await coordinator.prepareCoverage({ chainage: 0, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 });
      assertActive(signal);
      if (!readiness.ready) throw new Error(`Streaming pilot collision coverage is not ready; missing=${readiness.missingCollisionIds.join(',') || 'none'} blockers=${Object.entries(readiness.blockers).map(([id, reasons]) => `${id}:${reasons.join('|')}`).join(',') || 'none'}`);
      if (committedSurfaces.filter(lease => (SURFACE_KINDS as readonly string[]).includes(lease.kind)).length !== SURFACE_KINDS.length * readiness.requiredTileIds.length) throw new Error('Streaming pilot did not install every payload surface');
      startupMark?.('coverage:end');
      workshop = startWorkshop?.() ?? null;
      for (const id of committedTileIds) workshop?.stand(id);
      if (workshop) { const started = workshop; signal.addEventListener('abort', () => { started.dispose(); }, { once: true }); }
      return new WorldStreamingPilot(coordinator, manifest.tiles, committedSurfaces, meshOrigins, () => signal.removeEventListener('abort', abortStartup), rendererRef, manifest.tiles[0]!.endChainage, counts, workshop, source ?? null, sectionsReady);
    } catch (error) {
      signal.removeEventListener('abort', abortStartup);
      let cleanupError: unknown;
      if (coordinator) {
        try { coordinator.dispose(); } catch (disposeError) { cleanupError = disposeError; }
      }
      if (cleanupError) throw new AggregateError([error, cleanupError], 'Streaming pilot installation and cleanup failed');
      throw error;
    }
  }

  prepareCoverage(demand: NationalDemand, retainIfInstalled?: NationalDemand): Promise<NationalReadiness> { return this.coordinator.prepareCoverage(demand, retainIfInstalled, true); }
  fitsOccupied(demand: NationalDemand): boolean { return this.coordinator.fitsOccupied(demand); }
  resetCoverage(): void { this.coordinator.clear(); }
  readiness(demand: NationalDemand): NationalReadiness { return this.coordinator.readiness(demand); }
  hasInstalledCollision(span: NationalOccupiedSpan): boolean { return this.coordinator.hasInstalledCollision(span); }
  setOccupiedCollisionSpans(spans: readonly NationalOccupiedSpan[]): void { this.coordinator.setOccupiedCollisionSpans(spans); }

  private releaseVisuals(): void {
    const errors: unknown[] = [];
    for (const lease of [...this.surfaces].reverse()) {
      if (!lease.visualDispose) continue;
      const dispose = lease.visualDispose;
      try { dispose(); lease.visualDispose = null; } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, 'Streaming pilot visual resource cleanup incomplete');
  }
  /** Detach only renderer-owned resources. Collision stays installed through graphics recovery. */
  detachRenderer(): void {
    if (this.disposed) return;
    this.releaseVisuals();
    this.rendererRef.current = null;
  }
  attachRenderer(renderer: PilotRenderer): void {
    if (this.disposed) throw new Error('World streaming pilot is disposed');
    this.detachRenderer();
    renderer.useStreamedSurfaces();
    try {
      for (const lease of this.surfaces) lease.visualDispose = renderer.installStreamedSurface(lease.tileId, lease.kind, lease.mesh, lease.uvs, lease.anchor);
    } catch (error) {
      try { this.releaseVisuals(); } catch (cleanupError) { throw new AggregateError([error, cleanupError], 'Streaming pilot renderer attachment and cleanup failed'); }
      throw error;
    }
    this.rendererRef.current = renderer;
  }
  tileIdAt(chainage: number): string {
    if (!Number.isFinite(chainage)) return '';
    const tiles = this.descriptors;
    let low = 0, high = tiles.length;
    while (low < high) { const mid = (low + high) >>> 1; if (tiles[mid]!.endChainage <= chainage) low = mid + 1; else high = mid; }
    return (tiles[low] && chainage >= tiles[low]!.startChainage ? tiles[low] : tiles.at(-1))?.id ?? '';
  }
  /** Where the car is, about once a second: loads the sections it reaches soon and, unless `keep`, drops those it has left. */
  near(progressM: number, speedMps: number, keep = false): void {
    if (this.tileWorkshop?.near(progressM, speedMps, keep)) { if (!keep) this.sections?.trim?.(progressM); } else this.sections?.near?.(progressM, speedMps, keep);
  }
  /** Whether a section of the road is being downloaded and getting on: worth waiting for however long it takes. */
  get sectionArriving(): boolean { return !!this.sections?.arriving || !!this.tileWorkshop?.arriving; }
  /** Resolves once the section at a chainage is loaded, so that a drive can be put there. */
  loadSectionsAt(chainage: number, signal: AbortSignal): Promise<void> { return this.sectionsReady(this.tileIdAt(chainage), signal); }
  diagnostics(chainage: number) {
    const ids = this.coordinator.installedIds;
    return { ids, seamM: this.seamM, currentTileId: this.tileIdAt(chainage), meshOrigins: ids.map(id => ({...this.meshOrigins.get(id)!})), ...this.counts, workshop: this.tileWorkshop?.diagnostics ?? null, overBudgetBytes: this.coordinator.overBudgetBytes };
  }
  dispose(): void {
    if (this.disposed) return;
    this.removeAbortListener();
    this.tileWorkshop?.dispose();
    this.coordinator.dispose();
    this.rendererRef.current = null;
    this.disposed = true;
  }
}
