import { joinTerrain } from '../world/terrain-join';
import { NationalStreamingCoordinator } from '../world/national-streaming';
import type { NationalDemand, NationalInstaller, NationalOccupiedSpan, NationalReadiness, NationalStagedTile, NationalStreamingOptions } from '../world/national-streaming';
import { CHAPTER_SOURCE_BUDGET, HANDOFF_RETENTION_METRES, parseNationalManifest, type NationalManifest } from '../world/national-data';
import type { NationalTileData, NationalTileDescriptor, PilotSurfaceKind } from '../world/national-data';
import { LocalFrame, geodesicDistance } from '../world/geodesy';
import type { Geodetic, Vec3 } from '../world/geodesy';
import { readBoundedBytes } from '../world/bounded-bytes';
import type { WorldRoute } from '../world/route';
import { corridorGradingSteps, fitUv, reshapeCarriageway, routeUndivided } from '../world/corridor-grading';
import { buildInterchangeTile, cutTerrainForInterchanges, edgeLineBreaks, interchangePlans, rampOpeningAt } from '../world/interchanges';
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
import { buildingMeshes, placeTileBuildings, type PlacedBuilding } from '../world/roadside-buildings';

type PilotRenderer = Pick<GameRenderer, 'useStreamedSurfaces' | 'installStreamedSurface'> & Partial<Pick<GameRenderer, 'prepareStreamedRoadMarkings'>>;
type PhysicsSurface = ReturnType<PhysicsWorld['addSurface']>;
type PilotCoverageMode = 'fixed' | 'handoff';
const PREPARATION_SLICE_MS = 20;
/** Runtime earthworks for the estimated source corridor (see corridor-grading.ts). */
export interface PilotGrading {
  waterLevelLocal?: number;
  /** Where to build the opposite carriageway; defaults to the route's own rule. */
  opposite?: (chainage: number) => boolean;
  /** Rivers and sea under bridges; defaults to the route's corridor data. */
  waterCrossings?: readonly WaterCrossing[];
}
/** Surfaces graded at runtime beside the package's road, terrain and shoulder. */
type RuntimeSurfaceKind = 'barrier' | 'rail' | 'structure' | 'water-silty' | 'water-clear' | 'water-sea' | 'building' | 'roof';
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

async function yieldForPresentation(signal: AbortSignal): Promise<void> {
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
    else frame = window.requestAnimationFrame(() => { frame = window.requestAnimationFrame(queueTask); });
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
function validatePilotManifest(value: unknown, route: WorldRoute, routeHash: string, terrainHash: string, coverageMode: PilotCoverageMode): void {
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

function* prepareSurfaces(tile: Readonly<NationalTileData>, frame: LocalFrame, route: WorldRoute, grading?: PilotGrading, mark?: (phase: string) => void): Generator<void, PilotSurfaceLease[]> {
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
  for (const lease of leases) if (lease.kind === 'terrain') lease.groundCoordinates = lease.mesh.positions.length;
  mark?.('transform:end');
  if (!grading) return leases;
  yield;
  const terrain = leases.find(lease => lease.kind === 'terrain'), shoulder = leases.find(lease => lease.kind === 'shoulder');
  const road = leases.find(lease => lease.kind === 'road');
  if (!terrain || !shoulder || !road) return leases;
  const interval: readonly [number, number] = [tile.startChainage, tile.endChainage];
  const plans = interchangePlans(route).filter(p => p.toM >= interval[0] - 1500 && p.fromM <= interval[1] + 1500);
  if (plans.length) cutTerrainForInterchanges(route, terrain.mesh.positions, anchor, interval, plans);
  mark?.('interchange-cut:end');
  yield;
  const shaped = reshapeCarriageway({ route, anchor, interval: [tile.startChainage, tile.endChainage], road: road.mesh.positions, shoulder: shoulder.mesh.positions, undivided: routeUndivided(route) });
  if (![shaped.road, shaped.shoulder].every(p => p.every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES))) throw new Error('Shaped carriageway exceeds the installed coordinate bounds');
  road.mesh = { ...road.mesh, positions: shaped.road };
  shoulder.mesh = { ...shoulder.mesh, positions: shaped.shoulder };
  mark?.('reshape:end');
  const crossings = grading.waterCrossings ?? waterCrossingsFor(route.id);
  const graded = yield* corridorGradingSteps({ route, anchor, interval: [tile.startChainage, tile.endChainage], waterLevelLocal: grading.waterLevelLocal, clearSpans: clearSpans(crossings), undivided: routeUndivided(route),
    opposite: grading.opposite ?? (chainage => route.hasOppositeCarriageway(chainage)),
    openings: plans.length ? rampOpeningAt(route, plans) : undefined,
    terrain: { positions: terrain.mesh.positions, indices: terrain.mesh.indices, uvs: [...terrain.uvs] },
    shoulder: { positions: shoulder.mesh.positions, indices: shoulder.mesh.indices, uvs: [...shoulder.uvs] } });
  mark?.('grade:end');
  yield;
  carveRiverbeds(graded.terrain.positions, anchor, crossings, route, frame, [tile.startChainage, tile.endChainage]);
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
  // Bridge concrete (main-line decks, piers and abutments; interchange decks, piers and
  // abutments) is solid: it collides like the barriers, from either side.
  const structure = interchangeStructure ? joinSurfaces(graded.structure, interchangeStructure) : graded.structure;
  const runtime: Array<[RuntimeSurfaceKind, { positions: Float32Array; indices: Uint32Array; uvs: number[] }, boolean]> = [
    ['barrier', graded.barrier, false], ['rail', graded.rail, false], ['structure', structure, false],
    ...waterSurfacesOfTile(route, crossings, frame, anchor, [tile.startChainage, tile.endChainage]).map(w => [`water-${w.tone}`, w, true] as [RuntimeSurfaceKind, typeof w, boolean]),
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
function waterSurfacesOfTile(route: WorldRoute, crossings: readonly WaterCrossing[], frame: LocalFrame, anchor: Vec3, interval: readonly [number, number]): Array<{ tone: string; positions: Float32Array; indices: Uint32Array; uvs: number[] }> {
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
 * The OpenStreetMap roadside file of a route (water and buildings beside the Hope drive), or
 * null when the route has none or it cannot be read. Scenery only: a failure leaves the
 * modelled planting and no buildings, and is reported once.
 */
export async function roadsideFor(route: WorldRoute, worldFetch: typeof fetch): Promise<OsmRoadside | null> {
  if (route.id !== HOPE_HIGHWAY_1_OSM_ROADSIDE.routeId || !route.endsAtHope || !HOPE_HIGHWAY_1_OSM_ROADSIDE.available) return null;
  try { return await loadOsmRoadside(HOPE_HIGHWAY_1_OSM_ROADSIDE, worldFetch); } catch (error) {
    console.warn('OpenStreetMap roadside file unavailable; drawing the modelled planting without buildings', error);
    return null;
  }
}

/**
 * Places the buildings of a terrain tile once, on the final graded terrain, as their own wall
 * and roof surfaces (drawn and collided with). Returns them so the trees keep out of them.
 */
function placeTerrainBuildings(route: WorldRoute, leases: PilotSurfaceLease[], osm: OsmRoadside | null): PlacedBuilding[] {
  const terrain = leases.find(lease => lease.kind === 'terrain');
  if (!osm || !terrain?.mesh.interval || !vegetationForRoute(route)) return [];
  const buildings = placeTileBuildings({ route, osm, sampler: new SurfaceSampler([terrain.mesh], 48), anchor: terrain.anchor, interval: terrain.mesh.interval });
  if (!buildings.length) return buildings;
  const { walls, roofs } = buildingMeshes(buildings, terrain.anchor);
  for (const [kind, surface] of [['building', walls], ['roof', roofs]] as const) {
    if (!surface.indices.length) continue;
    if (!surface.positions.every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES)) throw new Error(`Roadside ${kind} exceeds the installed coordinate bounds`);
    leases.push({ tileId: terrain.tileId, kind, mesh: { positions: surface.positions, indices: surface.indices }, anchor: terrain.anchor, uvs: surface.uvs, collision: null, visualDispose: null,
      accountedBytes: surfaceAccounting(surface.positions.length, surface.indices.length, surface.uvs.length).totalBytes });
  }
  return buildings;
}

/**
 * Places the roadside trees of a terrain tile once, on the final graded terrain, out of mapped
 * water and away from the tile's buildings. The renderer draws `mesh.trees`; the solid ones
 * become trunk colliders near the player.
 */
function plantTerrainTrees(route: WorldRoute, leases: readonly PilotSurfaceLease[], grading?: PilotGrading, osm?: OsmRoadside | null, buildings?: readonly PlacedBuilding[]): SolidTrunk[] {
  const spec = vegetationForRoute(route), terrain = leases.find(lease => lease.kind === 'terrain');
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
  ) {}

  static async install(route: WorldRoute, routeHash: string, terrainHash: string, physics: PhysicsWorld, renderer: PilotRenderer, signal: AbortSignal, startupMark?: (phase: string) => void, coverageMode: PilotCoverageMode = 'fixed', chapterIndex?: Readonly<NationalManifest>, grading?: PilotGrading,
    /** Reads `/world/...` (a race leg maps it onto its own folder, see legWorldFetch). */
    worldFetch: typeof fetch = (input, init) => fetch(input, init)): Promise<WorldStreamingPilot> {
    assertActive(signal);
    let coordinator: NationalStreamingCoordinator | null = null;
    const abortStartup = () => {
      if (!coordinator) return;
      try { coordinator.dispose(); } catch (error) { console.warn('Streaming pilot startup disposal failed', error); }
    };
    signal.addEventListener('abort', abortStartup, { once: true });
    try {
      let manifest: Readonly<NationalManifest>;
      if (chapterIndex) {
        manifest = parseNationalManifest(chapterIndex);
        if (coverageMode !== 'handoff' || !route.data.chapterFinish || !manifest.chapter ||
            manifest.chapter.routeSha256 !== routeHash || manifest.chapter.terrainSha256 !== terrainHash ||
            manifest.canonicalLengthMetres !== route.length) throw new Error('Hope installation requires matching streamed coverage');
      } else {
        if (route.data.chapterFinish) throw new Error('Hope cannot use development collision');
        const manifestValue = await fetchPilotManifest(signal, worldFetch);
        validatePilotManifest(manifestValue, route, routeHash, terrainHash, coverageMode);
        manifest = parseNationalManifest(manifestValue);
        if (manifest.kind !== 'development-national-world-manifest') throw new Error('Streaming pilot manifest kind changed during validation');
      }
      startupMark?.('pilot-manifest-ready');
      const descriptors = new Map(manifest.tiles.map(tile => [tile.id, tile]));
      const committedSurfaces: PilotSurfaceLease[] = [];
      const committedTileIds = new Set<string>();
      const counts: InstallationCounts = { peakInstalledTiles: 0 };
      const meshOrigins = new Map<string, Geodetic>();
      const rendererRef: { current: PilotRenderer | null } = { current: renderer };
      const roadside = roadsideFor(route, worldFetch);
      const installer: NationalInstaller = {
        prepare: async (tile, context) => {
          assertActive(signal);
          assertActive(context.signal);
          const descriptor = descriptors.get(tile.id);
          if (!descriptor) throw new Error(`Streaming pilot tile is missing its manifest descriptor: ${tile.id}`);
          startupMark?.(`tile:${tile.id}:mesh:begin`);
          if (chapterIndex) checkChapterTile(tile, route);
          const markPreparation = startupMark ? (phase: string) => startupMark(`tile:${tile.id}:mesh:${phase}`) : undefined;
          const steps = prepareSurfaces(tile, context.frame, route, grading, markPreparation);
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
          const leases = step.value;
          markPreparation?.('surfaces:end');
          if (canYield && performance.now() - sliceStart >= PREPARATION_SLICE_MS) await yieldForPresentation(context.signal);
          assertActive(signal);
          assertActive(context.signal);
          const ground = leases.find(l => l.kind === 'terrain');
          if (ground?.groundCoordinates) for (const neighbour of committedSurfaces) {
            if (!neighbour.groundCoordinates || !neighbour.mesh.interval) continue;
            const [start,end] = neighbour.mesh.interval;
            if (end === tile.startChainage || start === tile.endChainage)
              joinTerrain(ground,neighbour,ground.groundCoordinates,neighbour.groundCoordinates);
          }
          markPreparation?.('join:end');
          const osm = await roadside;
          assertActive(signal);
          assertActive(context.signal);
          const buildings = placeTerrainBuildings(route, leases, osm);
          if (buildings.length && canYield) {
            markPreparation?.('buildings:end');
            await yieldForPresentation(context.signal);
            assertActive(signal);
          }
          const trunks = plantTerrainTrees(route, leases, grading, osm, buildings);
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
          assertActive(signal);
          assertActive(context.signal);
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
          };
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
        },
      };
      assertActive(signal);
      renderer.useStreamedSurfaces();
      assertActive(signal);
      const options: NationalStreamingOptions = {
        origin: route.frame.origin,
        resolveUrl: tile => '/' + tile.path,
        fetcher: (url, init) => worldFetch(url, { ...init, redirect: 'error', mode: 'same-origin' }),
        installer,
        allowDevelopmentPilot: !chapterIndex,
        // Hand-offs can include a trailing actor, the player and multiple
        // forward tiles. Keep the byte budgets enforced independently.
        maximumResidentTiles: coverageMode === 'handoff' ? 6 : 2,
        retentionMetres: coverageMode === 'handoff' ? HANDOFF_RETENTION_METRES : route.length,
        sourceBudgetBytes: CHAPTER_SOURCE_BUDGET,
        installedBudgetBytes: 96 * 1024 ** 2,
        // Preserve room for a second installed tile while staging its resources.
        maximumInstalledBytesPerTile: 48 * 1024 ** 2,
      };
      assertActive(signal);
      coordinator = new NationalStreamingCoordinator(manifest, options);
      startupMark?.('coverage:begin');
      const readiness = await coordinator.prepareCoverage({ chainage: 0, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 });
      assertActive(signal);
      if (!readiness.ready) throw new Error(`Streaming pilot collision coverage is not ready; missing=${readiness.missingCollisionIds.join(',') || 'none'} blockers=${Object.entries(readiness.blockers).map(([id, reasons]) => `${id}:${reasons.join('|')}`).join(',') || 'none'}`);
      if (committedSurfaces.filter(lease => (SURFACE_KINDS as readonly string[]).includes(lease.kind)).length !== SURFACE_KINDS.length * readiness.requiredTileIds.length) throw new Error('Streaming pilot did not install every payload surface');
      startupMark?.('coverage:end');
      return new WorldStreamingPilot(coordinator, manifest.tiles, committedSurfaces, meshOrigins, () => signal.removeEventListener('abort', abortStartup), rendererRef, manifest.tiles[0]!.endChainage, counts);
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
    return (this.descriptors.find(tile => chainage >= tile.startChainage && chainage < tile.endChainage) ?? this.descriptors.at(-1))?.id ?? '';
  }
  diagnostics(chainage: number) {
    const ids = this.coordinator.installedIds;
    return { ids, seamM: this.seamM, currentTileId: this.tileIdAt(chainage), meshOrigins: ids.map(id => ({...this.meshOrigins.get(id)!})), ...this.counts };
  }
  dispose(): void {
    if (this.disposed) return;
    this.removeAbortListener();
    this.coordinator.dispose();
    this.rendererRef.current = null;
    this.disposed = true;
  }
}
