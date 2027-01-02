import {tankHillClearSpans,tankHillRailBelow} from '../world/tank-hill';
import {frontage} from '../world/frontage';
import { sectionMeeting, type SectionMeeting } from '../world/section-meeting';
import { parkedCars } from '../world/parked-cars';
import {clearCover} from '../world/cover-clearance';
import {tileClocks} from './tile-workshop-timing';
import {stitchPlan} from '../world/junction-plan';
import {measureWater} from '../world/water-outline';
import {cutStructureBed} from "../world/structure-bed";
import {junction,junctionPaint} from "../world/junction";
import { inlandWater, clearStructures } from './inland-water';
import { pavedGround } from '../world/paved-ground';
import {pruneRoads} from '../world/road-cache';
import {settleVerges} from '../world/verge-clearance';
import {hangWires,roadsidePosts,signPosts} from '../world/roadside-damage';
import { fillTileForest } from '../render/look/forest-fill';
import { vergeStrips } from '../render/look/verge-strips';
import { NationalStreamingCoordinator, isPassingFailure } from '../world/national-streaming';
import type { NationalDemand, NationalInstallationContext, NationalInstaller, NationalOccupiedSpan, NationalReadiness, NationalStagedTile, NationalStreamingOptions } from '../world/national-streaming';
import { CHAPTER_SOURCE_BUDGET, HANDOFF_RETENTION_METRES, parseNationalManifest, type NationalManifest } from '../world/national-data';
import type { NationalTileData, NationalTileDescriptor, PilotSurfaceKind } from '../world/national-data';
import { LocalFrame, geodesicDistance } from '../world/geodesy';
import type { Geodetic, Vec3 } from '../world/geodesy';
import { readBoundedBytes } from '../world/bounded-bytes';
import type { WorldRoute } from '../world/route';
import { corridorGradingSteps, corridorStrips, fitUv, reshapeCarriageway, routeUndivided } from '../world/corridor-grading';
import { corridorGroundSteps, groundAcross, roadAcross, type CorridorGroundInput, type GroundNeighbour } from '../world/corridor-ground';
import { buildInterchangeTile, edgeLineBreaks, interchangePlans, rampOpeningAt } from '../world/interchanges';
import { buildLinkTile } from '../world/road-link-meshes';
import { mappedLaneMaterial } from '../world/road-link-material';
import { bankRails, type BankRail } from '../world/bank-rails';
import { hasRoadLinks, linkEdgeBreaks, linkOpenings, linkPavementAt, linkPlans, lowerRoadBeside } from '../world/road-links';
import { buildStructureTile, type OverpassApproach } from '../world/highway-structures';
import { carveRiverbeds, clearSpans, waterCrossingsFor, waterSurfacesForTile } from '../world/water-crossings';
import { riverSurfacesForTile, sceneryFor } from '../world/canyon-scenery';
import type { WaterCrossing } from '../world/corridor-spec';
import type { PreparedRoadMarkings, SurfaceMesh } from '../render/world';
import { layPaint } from '../render/pavement-paint';
import { partitionStreamedSurface, SURFACE_PARTITION_METRES, type RenderPartition } from '../render/mesh-geometry';
import type { GameRenderer } from '../render/renderer';
import type { PhysicsWorld } from './physics-world';
import { localTreeWater, placeTileTrees, trunkFor, vegetationForRoute } from '../render/roadside-trees';
import { SurfaceSampler } from '../world/surface-sampler';
import type { SolidTrunk } from './tree-colliders';
import { solidLand } from '../world/solid-land';
import { loadOsmRoadside, type OsmRoadside } from '../world/osm-roadside';
import { HOPE_HIGHWAY_1_OSM_ROADSIDE } from '../world/generated/hope-highway-1-osm-roadside';
import { OSM_ROADSIDE_BY_ROUTE } from '../world/osm-roadside-routes';
import { buildingMeshes, groundBuildingFoundationSteps, tileBuildingSteps, adjacentBuildingMasks, type BuildingFootprint, type PlacedBuilding } from '../world/roadside-buildings';
import { facadeSteps } from '../world/building-shapes';
import { facadeBytes } from '../world/facade-mesh';
import { roadSignsIn, signScreen } from '../world/road-signs';
import { signTileMeshes } from '../world/road-sign-meshes';
import { blendIntoJoin, cutPast, joinApron, joinedManifest, moveIntoFrame, sectionTileJoins, sectionTileReader, type PilotSection, type SectionTile } from './race-section-tiles';
import { JOIN_BLEND_M, joinOffset } from '../world/route-sections';
import { sectionJoinBend } from '../world/race-world';
import { groundCoverGroups } from '../world/ground-cover';
import { thinTileGround } from '../world/ground-thinning';
import { closeVergeEnds } from '../world/verge-ends';
import { landPlace } from '../world/land-place';
import { LandCells } from '../world/land-cells';
import { stallLimited, withoutWaiting } from '../world/steady-fetch';
import { LandUseMap, type LandUse } from '../world/land-use';
import { levelStationGround } from '../world/station-ground';
import { ferryBasin } from '../world/ferry-terminal';
import { edgeAprons } from '../world/edge-aprons';
import { LineBook, type LineSheet } from '../world/land-wires';
import { boundsAlong, stopOpenings, LAND_REACH_M, growLandPasses, terraceBuildings, growWoods, standsOnLand, bareGround, clearPastJoins, type SectionJoins } from './tile-land';
import type { TileWorkshop } from './tile-workshop';
import { solidPart, surfacePieces } from './surface-pieces';
export type { PilotSection } from './race-section-tiles';

type PilotRenderer = Pick<GameRenderer, 'useStreamedSurfaces' | 'installStreamedSurface'> & Partial<Pick<GameRenderer, 'planStreamedRoadMarkings' | 'prepareStreamedRoadMarkings' | 'stageStreamedSurface' | 'stageSteps'>>;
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
type RuntimeSurfaceKind = 'barrier' | 'rail' | 'structure' | 'shed-timber' | 'weathering-steel' | 'water-silty' | 'water-clear' | 'water-sea' | 'building' | 'roof' | 'sign' | 'sign-metal';
/** What an outside camera looks over or through (camera-solids.ts). */
const LOW_KINDS: ReadonlySet<string> = new Set<RuntimeSurfaceKind>(['barrier', 'rail', 'sign', 'sign-metal']);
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
  /** Terrain only: rails that wait for the land (bank-rails.ts). */
  bankRails?: readonly BankRail[];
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
/** A painted row in memory: an object with two short number arrays. */
const ACCOUNTING_PAINT_ROW_BYTES = 240;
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
  return Math.ceil((mesh.cards?.reduce((sum,p)=>sum+p.positions.byteLength+p.shape.byteLength+p.kind.byteLength+p.indices.byteLength,0)??0)*2 + arrays * 2 + uvs * 8 + drawn * 2 + mesh.indices.length / 3 * ACCOUNTING_COLLISION_BVH_BYTES_PER_TRIANGLE + ACCOUNTING_OBJECT_BYTES_PER_SURFACE);
}
/** The road's paint: its numbers on the page, once more on the graphics device, and its meshes. */
function markingBytes(paint: PreparedRoadMarkings): number {
  return [...paint.center, ...paint.edges, ...(paint.rumble ?? []), ...(paint.interchange?.white ?? []), ...(paint.interchange?.yellow ?? [])].reduce((sum, part) => sum + ACCOUNTING_OBJECT_BYTES_PER_SURFACE +
    [part.positions, part.normals, part.indices, part.uvs, part.colors].reduce((bytes, list) => bytes + (ArrayBuffer.isView(list) ? list.byteLength * 2 : list.length * 12), 0), 0);
}
function checkChapterTile(tile: Readonly<NationalTileData>, route: WorldRoute): void {
  // Baked tiles follow the published package; corridor corrections are applied afterwards.
  for (const [lon, lat, station, , , height] of tile.samples) {
    const expected = route.source.sample(station);
    if (height === null || Math.abs(expected.height - height) > .02 ||
        geodesicDistance(expected, {lon, lat}) > .02) throw new Error('Hope tile departs from the loaded route');
  }
  // Lower bound for the first route knot, then one pass over this tile only.
  let first = route.stationFrom(tile.startChainage);
  for (const section of tile.sourceSections) {
    while (first < route.stationCount && route.stationAt(first) < section.endChainage) {
      if (route.stationSource(first++) !== section.sourceId) throw new Error('Hope tile skips a route source transition');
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
  joins?: { before?: boolean; after?: boolean }; fromM?: number; toM?: number;
  /** Height of that section's ground, in this tile's own frame, where it is already installed. */
  across?: CorridorGroundInput['across'];
  meets?: CorridorGroundInput['meets'];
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
  const made = yield* corridorGroundSteps({ route, anchor, interval: groundInterval, opposite, undivided, ...(strips?{stations:strips.stations}:{}), shoulder: shoulder.mesh.positions, natural: terrain.mesh, coarse: grading.ground,
    meets: beside.meets, neighbours: beside.neighbours, joins: beside.joins, across: beside.across, roadsAcross: beside.roadsAcross,
    carve: positions => { carveRiverbeds(positions, anchor, crossings, route, frame, interval); } });
  const uvAt = fitUv(terrain.mesh.positions, terrain.uvs), groundUvs: number[] = [];
  for (let i = 0; i < made.positions.length; i += 3) groundUvs.push(...uvAt(made.positions[i]!, made.positions[i + 2]!));
  terrain.mesh = { ...terrain.mesh, positions: made.positions, indices: made.indices };
  terrain.uvs = groundUvs;
  terrain.groundCoordinates = made.positions.length;
  terrain.groundNeighbour = { route, interval: groundInterval, heights: made.heights, border: made.border };
  mark?.('ground:end');
  yield;
  const graded = yield* corridorGradingSteps({ route, anchor, interval: [tile.startChainage, tile.endChainage], clearSpans: [...clearSpans(crossings,route),...(route.data.tankHillModel?tankHillClearSpans(route):[])], undivided, opposite, ...(strips?{stations:strips.stations}:{}), runsOn: !!beside.joins?.after,
    medianPavement: medianPavement(route, interval, anchor),
    openings: roadsideOpenings(route, plans, interval), walled: (chainage, side) => lowerRoadBeside(route, chainage, side ? 1 : -1) !== undefined,
    roadBelow: (x, z, chainage) => tankHillRailBelow(route,x+anchor.x,z+anchor.z,chainage)||linkPavementAt(route, x + anchor.x, z + anchor.z, chainage, .8).some(h => h.y < route.sample(chainage).y - 3),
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
  const interchange = plans.length || linkPlans(route, interval[0], interval[1]).length ? addInterchanges(route, anchor, interval, plans, road, terrain, shoulder) : null;
  const interchangeStructure=interchange?.structure;
  mark?.('structure:end');
  yield;
  // Overpasses and the covered tunnel (highway-structures.ts): deck pavement joins the road,
  // earth cover and approach fills the terrain, concrete the structure and steel the rails.
  const extra = addHighwayStructures(route, anchor, interval, road, shoulder, terrain, made.approaches);
  if(terrain.groundCoordinates&&terrain.mesh.positions instanceof Float32Array&&(extra||plans.length||linkPlans(route,interval[0],interval[1]).length))settleVerges({positions:terrain.mesh.positions,indices:terrain.mesh.indices},terrain.groundCoordinates,[road.mesh,shoulder.mesh]);
  mark?.('highway-structures:end');
  yield;
  const berth = tile.startChainage === 0 ? ferryBasin(route, anchor, terrain.mesh.positions) : undefined;
  addAprons([road, shoulder], terrain, interchangeStructure ? [interchangeStructure] : [], runsOn(route, anchor, interval));
  const material = mappedLaneMaterial(route, anchor, interval, shoulder.mesh);
  if (material) {
    const before = surfaceAccounting(shoulder.mesh.positions.length, shoulder.mesh.indices.length, shoulder.uvs.length).totalBytes;
    shoulder.mesh = { ...shoulder.mesh, indices: material.gravel.indices };
    shoulder.accountedBytes += surfaceAccounting(shoulder.mesh.positions.length, shoulder.mesh.indices.length, shoulder.uvs.length).totalBytes - before;
    const base = road.mesh.positions.length / 3;
    const positions = new Float32Array(road.mesh.positions.length + material.asphalt.positions.length);
    positions.set(road.mesh.positions); positions.set(material.asphalt.positions, road.mesh.positions.length);
    const indices = new Uint32Array(road.mesh.indices.length + material.asphalt.indices.length);
    indices.set(road.mesh.indices); indices.set(Array.from(material.asphalt.indices, i => i + base), road.mesh.indices.length);
    const old = surfaceAccounting(road.mesh.positions.length, road.mesh.indices.length, road.uvs.length).totalBytes;
    road.mesh = { ...road.mesh, positions, indices };
    road.uvs = [...road.uvs, ...material.asphalt.uvs];
    road.accountedBytes += surfaceAccounting(positions.length, indices.length, road.uvs.length).totalBytes - old;
  }
  mark?.('aprons:end');
  yield;
  // Bridge concrete (main-line decks, piers and abutments; interchange decks, piers and
  // abutments) is solid: it collides like the barriers, from either side.
  let structure = interchangeStructure ? joinSurfaces(graded.structure, interchangeStructure) : graded.structure;
  if (extra?.structure.indices.length) structure = joinSurfaces(structure, extra.structure);
  if (structure.positions.length > 24000) structure = compactSurface(structure);
  cutStructureBed(terrain.mesh.positions,structure);
  let rail = extra?.steel.indices.length ? joinSurfaces(graded.rail, extra.steel) : graded.rail;
  if(interchange?.pedestrianRail)rail=joinSurfaces(rail,interchange.pedestrianRail);
  const runtime: Array<[RuntimeSurfaceKind, { positions: Float32Array; indices: Uint32Array; uvs: number[]; solid?: Uint32Array }, boolean]> = [
    ['barrier', graded.barrier, false], ['rail', rail, false], ['structure', structure, false],
    ...(extra?.timber.indices.length?[['shed-timber',extra.timber,false] as [RuntimeSurfaceKind,typeof extra.timber,boolean]]:[]),
    ...waterSurfacesOfTile(route, crossings, frame, anchor, [tile.startChainage, tile.endChainage], berth).map(w => [`water-${w.tone}`, w, true] as [RuntimeSurfaceKind, typeof w, boolean]),
  ];
  if(interchange?.weatheringSteel)runtime.push(['weathering-steel',interchange.weatheringSteel,false]);
  for (const [kind, surface, visualOnly] of runtime) {
    if (!surface.indices.length || leases.some(lease => lease.kind === kind)) continue;
    if (!surface.positions.every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES)) throw new Error(`Corridor ${kind} exceeds the installed coordinate bounds`);
    leases.push({ tileId: tile.id, kind, visualOnly, mesh: { positions: surface.positions, indices: surface.indices, ...(surface.solid ? { solid: surface.solid } : {}) }, anchor, uvs: surface.uvs, collision: null, visualDispose: null,
      accountedBytes: surfaceAccounting(surface.positions.length, surface.indices.length, surface.uvs.length).totalBytes });
  }
  return leases;
}

/** Water under bridges (water-crossings.ts) and rivers beside the road (canyon-scenery.ts), one surface per tone. */
function waterSurfacesOfTile(route: WorldRoute, crossings: readonly WaterCrossing[], frame: LocalFrame, anchor: Vec3, interval: readonly [number, number], berth?: ReturnType<typeof ferryBasin>): Array<{ tone: string; positions: Float32Array; indices: Uint32Array; uvs: number[] }> {
  const scenery = sceneryFor(route.id);
  const all = [...(berth ? [berth] : []), ...waterSurfacesForTile(crossings, interval, route, frame, anchor), ...(scenery ? riverSurfacesForTile(scenery, route, frame, anchor, interval) : [])];
  const byTone = new Map<string, { positions: Float32Array; indices: Uint32Array; uvs: number[] }>();
  for (const surface of all) { const had = byTone.get(surface.tone); byTone.set(surface.tone, had ? joinSurfaces(had, surface) : surface); }
  return [...byTone.entries()].map(([tone, surface]) => ({ tone, ...surface }));
}

/** Joins two surfaces with the same vertex layout. */
type Part = { positions: Float32Array; indices: Uint32Array; uvs: readonly number[]; solid?: Uint32Array };
function joinSurfaces(a: Part, b: Part): { positions: Float32Array; indices: Uint32Array; uvs: number[]; solid?: Uint32Array } {
  const positions = new Float32Array(a.positions.length + b.positions.length), base = a.positions.length / 3;
  positions.set(a.positions); positions.set(b.positions, a.positions.length);
  const after = (first: Uint32Array, then: Uint32Array) => { const out = new Uint32Array(first.length + then.length); out.set(first); for (let i = 0; i < then.length; i++) out[first.length + i] = then[i]! + base; return out; };
  return { positions, indices: after(a.indices, b.indices), uvs: [...a.uvs, ...b.uvs], ...(a.solid || b.solid ? { solid: after(a.solid ?? a.indices, b.solid ?? b.indices) } : {}) };
}

/** Press the median below a descending ramp and keep the barriers off it. */
function medianPavement(route: WorldRoute, interval: readonly [number, number], anchor: {x:number;y:number;z:number}) {
  const ramps = linkPlans(route, interval[0] - 30, interval[1] + 30).flatMap(p => p.links.filter(l => l.spec.median));
  if (!ramps.length) return undefined;
  return (s: number, x: number, z: number, margin: number) => {
    if (!ramps.some(r => s >= r.fromM - margin && s <= r.toM + margin)) return undefined;
    const hits = linkPavementAt(route, x + anchor.x, z + anchor.z, s, margin).filter(h => h.plan.spec.median);
    if (hits.length) return Math.min(...hits.map(h => h.y)) - anchor.y;
    return undefined;
  };
}

/** Where the highway's own verge and guardrail give way to a ramp or side road near a tile. */
function roadsideOpenings(route: WorldRoute, plans: ReturnType<typeof interchangePlans>, interval: readonly [number, number]): ((chainage: number, side: 0 | 1) => boolean) | undefined {
  const modelled = plans.length ? rampOpeningAt(route, plans) : undefined, spans = linkOpenings(route, interval[0] - 300, interval[1] + 300);
  spans.push(...stopOpenings(route, boundsAlong(route, interval, 500)));
  return spans.length ? (chainage, side) => (modelled?.(chainage, side) ?? false) || spans.some(s => s.side === side && chainage >= s.fromM && chainage <= s.toM) : modelled;
}

/**
 * Ramps and crossroad pavement join the road surface, their earthworks the terrain, and the ramp
 * paint rides along as road overlays. Returns the bridge concrete, which joins the tile's
 * structure surface (drawn and collided with it).
 */
function addInterchanges(route: WorldRoute, anchor: Vec3, interval: readonly [number, number], plans: Parameters<typeof buildInterchangeTile>[0]['plans'], road: PilotSurfaceLease, terrain: PilotSurfaceLease, shoulder: PilotSurfaceLease): {structure:ReturnType<typeof buildLinkTile>['structure']|null;weatheringSteel?:ReturnType<typeof buildLinkTile>['weatheringSteel'];pedestrianRail?:ReturnType<typeof buildLinkTile>['pedestrianRail']} {
  // Real ramps and roads where they are mapped (road-links.ts), the modelled diamonds elsewhere.
  const pieces = (plans?.length ? buildInterchangeTile : buildLinkTile)({ route, anchor, interval, plans, ...(terrain.groundCoordinates ? { groundCoordinates: terrain.groundCoordinates } : {}), terrain: { positions: terrain.mesh.positions, indices: terrain.mesh.indices } });
  const finite = (p: Float32Array) => p.every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES);
  if (![pieces.road, pieces.skirts, pieces.structure,...(pieces.weatheringSteel?[pieces.weatheringSteel]:[]),...(pieces.pedestrianRail?[pieces.pedestrianRail]:[])].every(piece => finite(piece.positions)) || !pieces.paint.every(line => line.rows.every(r => [...r.left, ...r.right].every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES)))) throw new Error('Interchange geometry exceeds the installed coordinate bounds');
  const append = (lease: PilotSurfaceLease, extra: { positions: Float32Array; indices: Uint32Array }, uvs: readonly number[]) => {
    if (!extra.indices.length) return;
    const base = lease.mesh.positions.length / 3, positions = new Float32Array(lease.mesh.positions.length + extra.positions.length);
    positions.set(lease.mesh.positions); positions.set(extra.positions, lease.mesh.positions.length);
    const indices = new Uint32Array(lease.mesh.indices.length + extra.indices.length);
    indices.set(lease.mesh.indices); indices.set(Array.from(extra.indices, i => i + base), lease.mesh.indices.length);
    lease.mesh = { ...lease.mesh, positions, indices };
    lease.uvs = [...lease.uvs, ...uvs];
  };
  // Slopes that hung over a ramp were collapsed.
  if (terrain.mesh.indices.some((v, i, all) => i % 3 === 0 && v === all[i + 1])) { const kept: number[] = [], own = terrain.mesh.indices; for (let i = 0; i + 2 < own.length; i += 3) if (own[i] !== own[i + 1]) kept.push(own[i]!, own[i + 1]!, own[i + 2]!); terrain.mesh = { ...terrain.mesh, indices: Uint32Array.from(kept) }; }
  // Its own object: with no ramp pavement to append, `road.mesh` stays the same one and would end up holding itself.
  const paint = { ...road.mesh };
  // Side-road slopes at a mouth can overlap the last strip of
  // through pavement, especially where the highway is banked.
  const highway = new SurfaceSampler([road.mesh, shoulder.mesh], 12);
  const bank = pieces.skirts.positions;
  for (let i = 0; i < bank.length; i += 3) {
    const x = bank[i]!, z = bank[i + 2]!, y = bank[i + 1]!;
    // Leave room for the triangle spanning the edge as well as its vertices.
    const h = highway.sample(x, z, y - 4.5, y - .003) ??
      highway.sample(x + .6, z, y - 4.5, y - .03) ?? highway.sample(x - .6, z, y - 4.5, y - .03) ??
      highway.sample(x, z + .6, y - 4.5, y - .03) ?? highway.sample(x, z - .6, y - 4.5, y - .03);
    if (h && y > h.height + .003) bank[i + 1] = h.height - .085;
  }
  if(pieces.rails?.length)terrain.bankRails=pieces.rails;
  const cut=junction(pieces.road,[road.mesh,shoulder.mesh]);
  const side={mesh:cut,uvs:cut.uvs as readonly number[]};
  stitchPlan([road,shoulder,side],pieces.structure,pieces.skirts);
  append(road,side.mesh,side.uvs);
  const uvAt = fitUv(terrain.mesh.positions, terrain.uvs), skirtUvs: number[] = [];
  for (let i = 0; i < pieces.skirts.positions.length; i += 3) skirtUvs.push(...uvAt(pieces.skirts.positions[i]!, pieces.skirts.positions[i + 2]!));
  append(terrain, pieces.skirts, skirtUvs);
  road.mesh.overlays = { ...(paint !== road.mesh ? { paintSurface: paint } : {}), paint: junctionPaint(pieces.paint,road.mesh), edgeBreaks: plans?.length ? edgeLineBreaks(route, plans) : linkEdgeBreaks(route, interval[0], interval[1]) };
  // Draped paint, at most three vertices a source row (interchange-markings.ts; measured 1.8 to 2.1): its rows as
  // objects, the strips built from them and the buffers drawn. Paint is not solid, so it has no collision copy.
  const paintRows = pieces.paint.reduce((sum, line) => sum + line.rows.length, 0), strips = surfaceAccounting(paintRows * 3 * 3, paintRows * 6, paintRows * 3 * 2);
  const overlayBytes = paintRows * ACCOUNTING_PAINT_ROW_BYTES + strips.renderConversionBytes + strips.renderResidentBytes + strips.renderIntermediateBytes;
  road.accountedBytes = surfaceAccounting(road.mesh.positions.length, road.mesh.indices.length, road.uvs.length).totalBytes + overlayBytes;
  terrain.accountedBytes = surfaceAccounting(terrain.mesh.positions.length, terrain.mesh.indices.length, terrain.uvs.length).totalBytes;
  return {structure:pieces.structure.indices.length?pieces.structure:null,weatheringSteel:pieces.weatheringSteel,pedestrianRail:pieces.pedestrianRail};
}

/**
 * Overpass and tunnel pieces of a tile (src/world/highway-structures.ts): deck pavement is
 * appended to the road surface and earth to the terrain; returns the concrete and steel.
 */
function addHighwayStructures(route: WorldRoute, anchor: Vec3, interval: readonly [number, number], road: PilotSurfaceLease, shoulder:PilotSurfaceLease, terrain: PilotSurfaceLease, approaches?: ReadonlyMap<string, OverpassApproach>): { structure: { positions: Float32Array; indices: Uint32Array; uvs: number[] }; steel: { positions: Float32Array; indices: Uint32Array; uvs: number[] };timber:{positions:Float32Array;indices:Uint32Array;uvs:number[]} } | null {
  const pieces = buildStructureTile({ route, anchor, interval, approaches, terrain: { positions: terrain.mesh.positions, indices: terrain.mesh.indices } });
  if (!pieces.structure.indices.length && !pieces.ground.indices.length && !pieces.road.indices.length && !pieces.steel.indices.length&&!pieces.timber.indices.length) return null;
  const finite = (p: Float32Array) => p.every(n => Number.isFinite(n) && Math.abs(n) <= MAXIMUM_INSTALLED_VERTEX_OFFSET_METRES);
  if (![pieces.road, pieces.ground, pieces.structure, pieces.steel,pieces.timber].every(piece => finite(piece.positions))) throw new Error('Highway structure geometry exceeds the installed coordinate bounds');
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
  const cut=junction(pieces.road,[road.mesh,shoulder.mesh]);
  const deck={mesh:cut,uvs:cut.uvs as readonly number[]};
  stitchPlan([road,shoulder,deck],undefined,pieces.ground);
  append(road,deck.mesh,deck.uvs);
  const uvAt = fitUv(terrain.mesh.positions, terrain.uvs), groundUvs: number[] = [];
  for (let i = 0; i < pieces.ground.positions.length; i += 3) groundUvs.push(...uvAt(pieces.ground.positions[i]!, pieces.ground.positions[i + 2]!));
  append(terrain, pieces.ground, groundUvs);
  return { structure: pieces.structure, steel: pieces.steel,timber:pieces.timber };
}

/** Keep dense junctions within the same tile budget. Nothing references
 * folded-away verges. Shared corners use one vertex, with UV seams intact. */
function compactSurface(surface: { positions: Float32Array; indices: Uint32Array; uvs: number[] }) {
  const { positions: p, indices, uvs } = surface;
  const map = new Map<string, number>(), remap = new Int32Array(p.length / 3).fill(-1);
  const points: number[] = [], texture: number[] = [];
  const next = indices.map(v => {
    if (remap[v]! >= 0) return remap[v]!;
    const x = p[v * 3]!, y = p[v * 3 + 1]!, z = p[v * 3 + 2]!, u = uvs[v * 2]!, w = uvs[v * 2 + 1]!;
    const key = [x, y, z, Math.fround(u), Math.fround(w)].join(',');
    let index = map.get(key);
    if (index === undefined) {
      index = points.length / 3; map.set(key, index); points.push(x, y, z); texture.push(u, w);
    }
    return remap[v] = index;
  });
  return { positions: Float32Array.from(points), indices: next, uvs: texture };
}

/** Whether a point just past a tile's end lies on our own pavement, which the next tile carries on. */
function runsOn(route: WorldRoute, anchor: Readonly<{ x: number; z: number }>, [from, to]: readonly [number, number]): (x: number, z: number) => boolean {
  const ends = [from, to].filter(s => s > 1 && s < route.length - 1).map(s => { const p = route.sample(s); return { s, p, sin: Math.sin(p.heading), cos: Math.cos(p.heading), half: p.width / 2 + 1 }; });
  return (x, z) => ends.some(({ p, sin, cos, half, s }) => {
    const dx = x + anchor.x - p.x, dz = z + anchor.z - p.z, along = (dx * sin + dz * cos) * (s === to ? 1 : -1);
    return along > 0 && along < 1.5 && Math.abs(dx * cos - dz * sin) < half;
  });
}
/** Slopes the ground up to every open edge that is left beside the pavement (src/world/edge-aprons.ts). */
function addAprons(sheets: readonly PilotSurfaceLease[], terrain: PilotSurfaceLease, walls: Parameters<typeof edgeAprons>[2], goesOn: Parameters<typeof edgeAprons>[3]): void {
  const aprons = edgeAprons(sheets.map(lease => lease.mesh), terrain.mesh, walls, goesOn); if (!aprons.indices.length) return;
  const uvAt = fitUv(terrain.mesh.positions, terrain.uvs), uvs: number[] = [];
  for (let i = 0; i < aprons.positions.length; i += 3) uvs.push(...uvAt(aprons.positions[i]!, aprons.positions[i + 2]!));
  let joined = joinSurfaces({ positions: terrain.mesh.positions, indices: Uint32Array.from(terrain.mesh.indices), uvs: terrain.uvs }, { ...aprons, uvs });
  if (joined.positions.length > 90000) joined = compactSurface(joined);
  terrain.mesh = { ...terrain.mesh, positions: joined.positions, indices: joined.indices }; terrain.uvs = joined.uvs;
  terrain.accountedBytes = surfaceAccounting(joined.positions.length, joined.indices.length, joined.uvs.length).totalBytes;
}

/** The rails on the high banks of side roads, where nothing that the land shows begins behind them. */
function layBankRails(route: WorldRoute, leases: PilotSurfaceLease[], use: LandUse | null, endM = Infinity): void {
  const ground = leases.find(lease => lease.kind === 'terrain'), rails = ground?.bankRails?.filter(r => endM >= route.length || route.project(r.to[0], r.to[2]).chainage < endM);
  if (!ground || !rails?.length) return;
  delete ground.bankRails;
  const made = bankRails(route, rails, ground.anchor, use); if (!made) return;
  const surface = { ...made, uvs: [...made.uvs] }, lease = leases.find(l => l.kind === 'structure'), joined = lease ? joinSurfaces({ positions: lease.mesh.positions as Float32Array, indices: Uint32Array.from(lease.mesh.indices), uvs: lease.uvs, ...(lease.mesh.solid ? { solid: Uint32Array.from(lease.mesh.solid) } : {}) }, surface) : surface;
  const accountedBytes = surfaceAccounting(joined.positions.length, joined.indices.length, joined.uvs.length).totalBytes;
  if (lease) Object.assign(lease, { mesh: { ...lease.mesh, positions: joined.positions, indices: joined.indices, ...('solid' in joined && joined.solid ? { solid: joined.solid } : {}) }, uvs: joined.uvs, accountedBytes });
  else leases.push({ tileId: ground.tileId, kind: 'structure', visualOnly: false, mesh: { positions: joined.positions, indices: joined.indices }, anchor: ground.anchor, uvs: joined.uvs, collision: null, visualDispose: null, accountedBytes });
}

/** Longest a road tile waits for the scenery that stands on it: the road matters more, and goes on without. */
const SCENERY_WAIT_MS = 12_000;
/** Keep optional scenery requests from repeatedly delaying tile preparation during an outage. */
const SCENERY_RETRY_MS = 30_000;
/**
 * One lazy, shared OpenStreetMap roadside load per route/section. Cache success and
 * permanent package failures, but allow later tiles to retry a passing outage.
 * Tiles prepared without scenery stay valid until they are ordinarily rebuilt.
 */
export function lazyRoadsideFor(route: WorldRoute, worldFetch: typeof fetch): () => Promise<OsmRoadside | null> {
  const index = OSM_ROADSIDE_BY_ROUTE[route.id];
  if (!index?.available || (route.id === HOPE_HIGHWAY_1_OSM_ROADSIDE.routeId && !route.endsAtHope)) return () => Promise.resolve(null);
  let started: Promise<OsmRoadside | null> | undefined, retryAfter = Infinity, warned = false;
  return () => {
    if (!started || performance.now() >= retryAfter) {
      // A new request owns the cache until it settles; adjacent tiles share it.
      retryAfter = Infinity;
      started = loadOsmRoadside(index, stallLimited(worldFetch, SCENERY_WAIT_MS)).catch(error => {
        if (isPassingFailure(error)) retryAfter = performance.now() + SCENERY_RETRY_MS;
        if (!warned) {
          warned = true;
          console.warn('OpenStreetMap roadside file unavailable; drawing the modelled planting without buildings', error);
        }
        return null;
      });
    }
    return started;
  };
}

/**
 * Places the buildings of a terrain tile once, on the final graded terrain, as solid wall and
 * roof surfaces; the walls carry what is drawn (`facades`). Returns them so the trees keep out.
 */
async function placeTerrainBuildings(route: WorldRoute, leases: PilotSurfaceLease[], osm: OsmRoadside | null, slice?: { signal: AbortSignal; tileSignal: AbortSignal }, use?:LandUse|null, finishGround?: (buildings:readonly PlacedBuilding[])=>void,seamGround?:import('../world/roadside-buildings').SeamGround): Promise<PlacedBuilding[]> {
  const terrain = leases.find(lease => lease.kind === 'terrain');
  if (!osm || !terrain?.mesh.interval || !vegetationForRoute(route)) { finishGround?.([]); return []; }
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
  let buildings = await run(tileBuildingSteps({ route, osm, sampler: new SurfaceSampler([terrain.mesh], 48), anchor: terrain.anchor, interval: terrain.mesh.interval,seamGround }));
  // Land/water refinement needs the accepted footprints for its protected
  // setbacks, but the facade and solid foundations need the finished ground.
  if(finishGround){
    finishGround(buildings);
    buildings=await run(groundBuildingFoundationSteps(buildings,new SurfaceSampler([terrain.mesh],48),terrain.anchor));
  }
  if (!buildings.length) return buildings;
  if(use)for(const b of buildings)if((b.roadM??Infinity)<=60){b.frontage=frontage(b,(x,z)=>use.at(x,z));b.region=use.region(b.ring[0].x,b.ring[0].z)??undefined;}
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
    leases.push({ tileId: terrain.tileId, kind, visualOnly: kind === 'sign', mesh: { positions: surface.positions, indices: surface.indices, ...(kind === 'sign' ? { signPanels: faces.panels } : {signFrames: metal.frames, /* Posts on the ground are bodies of their own (sign-posts.ts). */ solid: metal.gantries}) },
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
function plantTerrainTrees(route: WorldRoute, leases: readonly PilotSurfaceLease[], grading?: PilotGrading, osm?: OsmRoadside | null, buildings?: readonly BuildingFootprint[], joined = false, use: LandUse | null = null, sampler?:SurfaceSampler): SolidTrunk[] {
  const spec = vegetationForRoute(route), terrain = leases.find(lease => lease.kind === 'terrain');
  // A joined race route draws exactly the installer's trees, so a section without planting has none.
  if (!spec && joined && terrain) terrain.mesh = { ...terrain.mesh, trees: [], forest: new Float32Array(0), verge: new Float32Array(0) };
  if (!spec || !terrain?.mesh.interval) return [];
  const interval = terrain.mesh.interval;
  // No tree stands between a driver and a road sign.
  const hidesSign = signScreen(route, interval[0], interval[1]);
  const ground = { route, spec, sampler: sampler??new SurfaceSampler([terrain.mesh], 48), anchor: terrain.anchor, interval, osm, buildings,
    inLocalWater: localTreeWater(route, grading?.waterLevelLocal, interval) };
  const trees = placeTileTrees(ground).filter(tree => {
    if (!standsOnLand(use, tree)) return false;
    const at = route.sample(tree.station);
    return !hidesSign(tree.station, (tree.x - at.x) * Math.cos(at.heading) - (tree.z - at.z) * Math.sin(at.heading), Math.min(4, tree.heightM * .2));
  });
  terrain.mesh = { ...terrain.mesh, trees, forest: fillTileForest({ ...ground, standsHere: tree => standsOnLand(use, tree) }), verge: vergeStrips(ground, bareGround(use)) };
  return trees.flatMap(tree => trunkFor(tree) ?? []);
}

interface InstallationCounts {
  peakInstalledTiles: number;
  peakCoverage?: { ids: string[]; installedTileId: string; atMs: number; pins: NationalStreamingCoordinator['coveragePins'] };
}

/** Tiles held at most where there is plenty of memory: the 10 km view of the highest quality, and the road behind the car. */
const ROOMY_TILES = 8;
/**
 * How much road may be in memory: eight tiles (about 17 km) on a computer that reports 8 GB or more, six where it
 * reports less or nothing, or four on a phone or tablet and on devices that report little memory. Safari and Firefox
 * report none, so a touch screen without a mouse counts as a phone. How much of it is used follows the render distance.
 */
export function roadMemory(device: { deviceMemory?: number; maxTouchPoints?: number } | undefined = typeof navigator === 'undefined' ? undefined : navigator,
  coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches): { tiles: number; installedBytes: number } {
  const small = (device?.deviceMemory !== undefined && device.deviceMemory <= 4) || (coarse && (device?.maxTouchPoints ?? 0) > 0);
  if (small) return { tiles: 4, installedBytes: 160 * 1024 ** 2 };
  return (device?.deviceMemory ?? 0) >= 8 ? { tiles: ROOMY_TILES, installedBytes: 320 * 1024 ** 2 } : { tiles: 6, installedBytes: 256 * 1024 ** 2 };
}
type InstallArguments = [route: WorldRoute, routeHash: string, terrainHash: string, physics: PhysicsWorld, renderer: PilotRenderer, signal: AbortSignal, startupMark?: (phase: string) => void, coverageMode?: PilotCoverageMode, chapterIndex?: Readonly<NationalManifest>, grading?: PilotGrading, worldFetch?: typeof fetch, sections?: readonly PilotSection[], startWorkshop?: () => TileWorkshop | null];
/** Call between small pieces of work: it lets the screen draw once `sliceMs` have gone into them. */
function paced(sliceMs: number, ...signals: AbortSignal[]): () => Promise<void> {
  let sliceStart = performance.now();
  return async () => {
    for(const signal of signals)if(signal.aborted)assertActive(signal);
    if (performance.now() - sliceStart < sliceMs) return;
    await yieldForPresentation(signals[0]!, 1);
    signals.forEach(assertActive);
    sliceStart = performance.now();
  };
}
const ROUTE_ORIGIN: Readonly<Vec3> = { x: 0, y: 0, z: 0 };
/** Lays a road tile's paint on the page, with a pause for the screen wherever `pace` wants one. */
async function paintHere(target: PilotRenderer, { mesh, anchor }: PilotSurfaceLease, pace: () => Promise<void>): Promise<PreparedRoadMarkings | undefined> {
  if (!target.planStreamedRoadMarkings || !mesh.interval) return target.prepareStreamedRoadMarkings?.(mesh, anchor);
  const lines = target.planStreamedRoadMarkings(mesh.interval, anchor);
  if (!lines) return undefined;
  const steps = layPaint(lines, mesh);
  for (;;) { const step = steps.next(); if (step.done) return step.value; await pace(); }
}
/** What the tile worker needs of the installer (tile-workshop-host.ts). */
export interface WorkshopParts {
  installer: NationalInstaller;
  frame: LocalFrame;
  descriptors: ReadonlyMap<string, Readonly<NationalTileDescriptor>>;
  readTile(descriptor: Readonly<NationalTileDescriptor>, signal: AbortSignal): Promise<Readonly<NationalTileData>>;
}

type MadeTile = Awaited<ReturnType<TileWorkshop['prepare']>>;
interface ForeseenTile { readonly id: string; readonly startChainage: number; readonly endChainage: number }
/** Tiles the worker prepares before the road is asked for. Each is handed over once, or let go. */
export class Foreseen {
  private readonly tiles = new Map<string, { made: Promise<MadeTile>; stop: AbortController }>();
  constructor(private readonly ask: (tile: ForeseenTile, signal: AbortSignal) => Promise<MadeTile> | undefined) {}
  /** Prepares these and lets go of the others. */
  keep(wanted: readonly ForeseenTile[]): void {
    for (const [id, { made, stop }] of [...this.tiles]) if (!wanted.some(tile => tile.id === id)) {
      this.tiles.delete(id); stop.abort(); void made.then(tile => tile?.release());
    }
    for (const tile of wanted) if (!this.tiles.has(tile.id)) {
      const stop = new AbortController(), made = this.ask(tile, stop.signal);
      if (made) this.tiles.set(tile.id, { stop, made: made.catch(() => null) });
    }
  }
  take(id: string, signal?: AbortSignal): Promise<MadeTile> | undefined {
    const tile = this.tiles.get(id); this.tiles.delete(id);
    if (!tile || !signal) return tile?.made;
    // Ownership moves from speculative demand to the actual collision stage. Until the worker's
    // result reaches that stage, its cancellation must still release the speculative request.
    return new Promise((resolve, reject) => {
      let cancelled = false;
      const cancel = () => {
        cancelled = true;
        signal.removeEventListener('abort', cancel);
        tile.stop.abort();
        reject(new DOMException('Tile preparation cancelled', 'AbortError'));
      };
      if (signal.aborted) cancel(); else signal.addEventListener('abort', cancel, { once: true });
      void tile.made.then(made => {
        signal.removeEventListener('abort', cancel);
        if (cancelled) made?.release(); else resolve(made);
      }).catch(error => console.warn('Could not release superseded speculative tile', error));
    });
  }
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
    private readonly foreseen: Foreseen,
  ) {}

  get roads(){return this.descriptors;}
  static install(...args: InstallArguments): Promise<WorldStreamingPilot> {
    return WorldStreamingPilot.build(null, ...args) as Promise<WorldStreamingPilot>;
  }
  /** The same installer over a joined race route's packages, without a streaming window of its own: the tile worker's. */
  static workshop(route: WorldRoute, physics: PhysicsWorld, renderer: PilotRenderer, sections: readonly PilotSection[]): Promise<WorkshopParts> {
    return WorldStreamingPilot.build(parts => parts, route, '', '', physics, renderer, new AbortController().signal, undefined, 'handoff', undefined, {}, undefined, sections) as Promise<WorkshopParts>;
  }
  private static async build(adopt: ((parts: WorkshopParts) => WorkshopParts) | null, route: WorldRoute, routeHash: string, terrainHash: string, physics: PhysicsWorld, renderer: PilotRenderer, signal: AbortSignal, startupMark?: (phase: string) => void, coverageMode: PilotCoverageMode = 'fixed', chapterIndex?: Readonly<NationalManifest>, grading?: PilotGrading,
    /** Reads `/world/...` (a race leg maps it onto its own folder, see legWorldFetch). */
    worldFetch: typeof fetch = (input, init) => fetch(input, init),
    /** A joined race route (route.sections): each section's package, read from its own folder. */
    sections?: readonly PilotSection[],
    /** Prepares tiles off the page once the first road is in (tile-workshop.ts). */
    startWorkshop?: () => TileWorkshop | null): Promise<WorldStreamingPilot | WorkshopParts> {
    assertActive(signal);
    if (!adopt) physics.pavedGround = pavedGround(route);
    let coordinator: NationalStreamingCoordinator | null = null;
    const abortStartup = () => {
      if (!coordinator) return;
      try { coordinator.dispose(); } catch (error) { console.warn('Streaming pilot startup disposal failed', error); }
    };
    signal.addEventListener('abort', abortStartup, { once: true });
    try {
      let manifest: Readonly<NationalManifest>;
      let sectionTiles: Map<string, SectionTile> | undefined;
      const localTiles = new WeakMap<object, { tile: Readonly<NationalTileData>; source: SectionTile }>();
      if (sections?.length) {
        if (chapterIndex || coverageMode !== 'handoff' || sections.length !== route.sections.length) throw new Error('A joined race route streams every section in handoff mode');
        const manifests: Readonly<NationalManifest>[] = [];
        for (const section of sections) {
          const value = await fetchPilotManifest(signal, section.fetch);
          validatePilotManifest(value, section.route, section.routeSha256, section.terrainSha256, coverageMode);
          manifests.push(parseNationalManifest(value));
        }
        ({ manifest, tiles: sectionTiles } = joinedManifest(sections, manifests, route.length));
      } else if (chapterIndex) {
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
      /** Ground of the tiles prepared so far and not yet released, for the tiles beside them. */
      const groundOfTiles = new Map<string, GroundNeighbour>();
      /** The power lines of the same tiles: a line goes on from one into the next. */
      const lineBook = new LineBook();
      const committedTileIds = new Set<string>();
      const counts: InstallationCounts = { peakInstalledTiles: 0 };
      const meshOrigins = new Map<string, Geodetic>();
      const rendererRef: { current: PilotRenderer | null } = { current: renderer };
      // Scenery only: each file is fetched when the first tile of its section needs it.
      const roadsideNow = lazyRoadsideFor(route, worldFetch);
      // A joined race route reads each section's roadside file from that section's folder.
      const sectionRoadside = new Map((sections ?? []).map(section => [section, lazyRoadsideFor(section.route, section.fetch)] as const));
      const sectionLand = new Map((sections ?? []).map(section => [section, new LandUseMap(new LandCells(section.route.id, stallLimited(section.fetch, SCENERY_WAIT_MS)))] as const));
      let workshop: TileWorkshop | null = null;
      const releaseGround = (id:string, ground: GroundNeighbour | undefined, lineSheet: LineSheet | undefined) => () => {
        if (ground && groundOfTiles.get(id) === ground) groundOfTiles.delete(id);
        lineBook.close(id, lineSheet);
        workshop?.leave(id);
      };
      /** The last step of an installation: everything a prepared tile puts into the world, held back until its commit. */
      const stageTile = async (source: Readonly<NationalTileData>, descriptor: Readonly<NationalTileDescriptor>, leases: PilotSurfaceLease[], trunks: SolidTrunk[], residentBytes: number, context: NationalInstallationContext,
        railPartitions?: RenderPartition[], roadMarkings?: PreparedRoadMarkings, released?: () => void): Promise<NationalStagedTile> => {
        // Cleanup callbacks live as long as the installed tile. Do not capture
        // the decoded source package or its raw surfaces in those callbacks.
        const tile = { id: source.id, pilotMeshOrigin: source.pilotMeshOrigin };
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
          const pace = paced(STAGING_SLICE_MS, context.signal, signal);
          try {
            // The ground goes last: its trees show at once.
            for (const lease of [...leases].sort((a, b) => Number(a.kind === 'terrain') - Number(b.kind === 'terrain'))) {
              const target = rendererRef.current, colliders: PhysicsSurface[] = [], entry: { colliders: PhysicsSurface[]; target: PilotRenderer | null; show?: () => void } = { colliders, target };
              ahead.set(lease, entry);
              const solid = lease.visualOnly ? null : solidPart(lease.mesh, lease.uvs);
              if (solid) for (const part of surfacePieces(solid)) {
                startupMark?.(`tile:${tile.id}:${lease.kind}:collision:begin`);
                const collider = physics.stageSurface(part, lease.anchor, lease.kind === 'terrain');
                if(lease.kind==='building')physics.registerBuilding?.(collider,part,lease.anchor,lease.mesh.facades);
                colliders.push(collider); cleanups.push(() => physics.removeSurface(collider));
                startupMark?.(`tile:${tile.id}:${lease.kind}:collision:end`);
                await pace();
              }
              if (!target?.stageStreamedSurface) continue;
              if (lease.kind === 'road') roadMarkings ??= await paintHere(target, lease, pace);
              await pace();
              startupMark?.(`tile:${tile.id}:${lease.kind}:visual:begin`);
              const args: Parameters<GameRenderer['installStreamedSurface']> = [tile.id, lease.kind, lease.mesh, lease.uvs, lease.anchor, lease.kind === 'rail' ? railPartitions : undefined, lease.kind === 'road' ? roadMarkings : undefined];
              // Piece by piece, with a turn for the frame between them: the ground of a tile in one go held it up for 20 to 40 ms.
              const visual = target.stageSteps ? await target.stageSteps(pace, ...args) : target.stageStreamedSurface(...args);
              startupMark?.(`tile:${tile.id}:${lease.kind}:visual:end`);
              // The renderer was replaced meanwhile: its successor draws the tile at the commit.
              if (!visual) { assertActive(context.signal); continue; }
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
              if (lease.mesh.inland && physics.water) cleanups.push(physics.water.add(lease.mesh.inland, lease.anchor));
              if (lease.kind.startsWith('water-') && physics.water) cleanups.push(physics.water.add(lease.mesh, lease.anchor));
              const ready = ahead.get(lease);
              if (ready) {
                for (const collider of ready.colliders) {
                  physics.enableSurface(collider);
                  if (lease.kind === 'shoulder') physics.shoulders?.add(collider);
                  if (LOW_KINDS.has(lease.kind)) physics.low?.add(collider); else if (lease.kind === 'roof') physics.lids?.add(collider);
                }
                if (ready.target === visualTarget) { ready.show?.(); continue; }
                // The renderer was replaced meanwhile: its successor draws the tile, the colliders stay.
                lease.visualDispose = visualTarget?.installStreamedSurface(tile.id, lease.kind, lease.mesh, lease.uvs, lease.anchor) ?? null;
                cleanups.push(() => { lease.visualDispose?.(); lease.visualDispose = null; });
                continue;
              }
              startupMark?.(`tile:${tile.id}:${lease.kind}:collision:begin`);
              lease.collision = lease.visualOnly || !solidPart(lease.mesh, lease.uvs) ? null : physics.addSurface(lease.mesh, lease.anchor, lease.kind === 'terrain', lease.uvs);
              if(lease.kind==='building'&&lease.collision)physics.registerBuilding?.(lease.collision,lease.mesh,lease.anchor,lease.mesh.facades);
              if (lease.kind === 'shoulder' && lease.collision) physics.shoulders?.add(lease.collision);
              if (lease.collision && LOW_KINDS.has(lease.kind)) physics.low?.add(lease.collision); else if (lease.collision && lease.kind === 'roof') physics.lids?.add(lease.collision);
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
            const posts:SolidTrunk[]=leases.flatMap(l=>l.mesh.things?roadsidePosts(l.mesh.things,l.anchor):[]);
            for(const l of leases)if(l.mesh.things)cleanups.push(hangWires(l.mesh.things));
            const faces=leases.find(l=>l.kind==='sign'), metal=leases.find(l=>l.kind==='sign-metal');
            if(faces && metal?.mesh.signFrames)posts.push(...signPosts(faces.mesh.positions,metal.mesh.positions,metal.mesh.signFrames,metal.anchor));
            if (treeField && (trunks.length||posts.length)) {
              treeField.addTile(tile.id, [...trunks,...posts]);
              cleanups.push(() => treeField.removeTile(tile.id));
            }
            // In the worker these calls only populate the outgoing message. No GPU or
            // Rapier resources exist there. Retain just the join data until release.
            if (adopt) {
              published = true;
              return { tileId: tile.id, sourceContentSha256: descriptor.contentSha256, residentBytes, dispose: released ?? (() => undefined) };
            }
            const landField = (physics as Partial<PhysicsWorld>).land, ground = leases.find(lease => lease.kind === 'terrain')?.mesh;
            if (landField && ground?.solidLand) {
              const cars = ground.things?.parked?.length ? parkedCars(tile.id, ground.things.parked, ground.solidLand.things, ground.solidLand.up) : [];
              landField.addTile(tile.id, ground.forest, ground.solidLand, new Set(cars.map(car => car.solid)));
              cleanups.push(() => landField.removeTile(tile.id));
              if (cars.length) { const field = (physics as Partial<PhysicsWorld>).parked; field?.addTile(tile.id, cars, route); cleanups.push(() => field?.removeTile(tile.id)); }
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
      const readHere = sectionTiles ? sectionTileReader(sectionTiles, localTiles, sections) : undefined;
      // The page knows the whole route's rows, the worker has the pavement: the lines are planned here and laid there.
      const askWorkshop = (tile: { readonly id: string; readonly startChainage: number; readonly endChainage: number }, stop: AbortSignal) => {
        const interval = [tile.startChainage, tile.endChainage] as const, lines = workshop?.ready ? rendererRef.current?.planStreamedRoadMarkings?.(interval, ROUTE_ORIGIN) : undefined;
        return workshop?.prepare(tile.id, stop, lines && { interval, lines });
      };
      const foreseen = new Foreseen(askWorkshop);
      signal.addEventListener('abort', () => { foreseen.keep([]); }, { once: true });
      const installer: NationalInstaller = {
        prepare: async (tile, context) => {
          assertActive(signal);
          assertActive(context.signal);
          const descriptor = descriptors.get(tile.id);
          if (!descriptor) throw new Error(`Streaming pilot tile is missing its manifest descriptor: ${tile.id}`);
          const made = await foreseen.take(tile.id, context.signal) ?? await askWorkshop(tile, context.signal);
          if (made) {
            const leases = made.surfaces.map(({ kind, mesh, uvs, anchor, solid }): PilotSurfaceLease => ({ tileId: tile.id, kind: kind as PilotSurfaceLease['kind'], visualOnly: !solid, mesh, uvs, anchor, collision: null, visualDispose: null,
              accountedBytes: kind === 'building' || kind === 'roof' ? buildingAccounting(mesh, mesh.facades ?? []) : residentSurfaceBytes(mesh, uvs.length) }));
            try { assertActive(signal); assertActive(context.signal); } catch (error) { made.release(); throw error; }
            return stageTile(tile, descriptor, leases, made.trunks, leases.reduce((sum, lease) => sum + lease.accountedBytes, 0) + (made.roadMarkings ? markingBytes(made.roadMarkings) : 0), context, undefined, made.roadMarkings, made.release);
          }
          // Read by the worker, which then could not prepare it: read again here, with its raw surfaces.
          if (readHere && !localTiles.has(tile)) tile = await readHere(descriptor, manifest, '', { signal: context.signal });
          startupMark?.(`tile:${tile.id}:mesh:begin`);
          if (chapterIndex) checkChapterTile(tile, route);
          const clock=tileClocks.get(context.signal);
          const markPreparation = startupMark||clock ? (phase: string) => {
            clock?.mark(phase);startupMark?.(`tile:${tile.id}:mesh:${phase}`);
          } : undefined;
          // A joined race route prepares each tile as its own package would, in its package's frame.
          const own = sectionTiles ? localTiles.get(tile) : undefined;
          if (sectionTiles && !own) throw new Error(`Race route tile was not read from its section: ${tile.id}`);
          const ownRoute = own?.source.section.route ?? route, ownFrame = own ? ownRoute.frame : context.frame;
          const ownGrading = own ? (own.source.section.grading ?? grading) : grading;
          const section_ = own?.source.section, sectionAt = section_ ? sections!.indexOf(section_) : 0;
          const beside: GroundBeside = { neighbours: [...groundOfTiles.values()] };
          if (section_) {
            const next = sections![sectionAt + 1], previous = sections![sectionAt - 1], toOwn = context.frame.transformTo(ownFrame);
            const placedAt = (of: PilotSection | undefined, atM: number) => of && [...groundOfTiles.values()].find(g => g.route === of.route && g.placed && Math.abs(g.interval[atM === of.startM ? 0 : 1] + of.offsetM - atM) < 1)?.placed;
            beside.fromM = section_.startM - section_.offsetM;
            if (next) beside.toM = section_.endM - section_.offsetM;
            beside.joins = sectionTileJoins(tile, section_, previous, next);
            const tilesAt = (atM: number) => [...descriptors.values()].filter(t => Math.abs(t.startChainage - atM) < 1 || Math.abs(t.endChainage - atM) < 1).map(t => t.endChainage - t.startChainage);
            beside.meets = { ...(beside.joins.before ? { before: sectionMeeting(previous!, section_, section_, tilesAt(section_.startM)) } : {}), ...(beside.joins.after ? { after: sectionMeeting(section_, next!, section_, tilesAt(section_.endM)) } : {}) };
            // The start of a section is bent onto the end of the one before it (blendIntoJoin).
            const bend = (from: PilotSection, to: PilotSection) => { const join = sectionJoinBend(from.route, to.startM - from.offsetM, to.route, to.startM - to.offsetM); return (p: { x: number; z: number }, chainage: number, lateral = 0, heading = 0) => joinOffset(join, p, chainage, lateral, heading); };
            const moved = (p: Vec3, d: Vec3): Vec3 => ({ x: p.x + d.x, y: p.y + d.y, z: p.z + d.z });
            beside.roadsAcross = [
              ...(beside.joins.before ? [roadAcross(previous!.route, section_.startM - previous!.offsetM - 80, section_.startM - previous!.offsetM, previous!.route.frame.transformTo(ownFrame))] : []),
              ...(beside.joins.after ? [roadAcross(next!.route, section_.endM - next!.offsetM, section_.endM - next!.offsetM + 80, next!.route.frame.transformTo(ownFrame), (p, s) => moved(p, bend(section_, next!)(p, s)))] : []),
            ];
            const back = beside.joins.before ? placedAt(previous, section_.startM) : undefined, on = beside.joins.after ? placedAt(next, section_.endM) : undefined;
            /** On the other section's side of the join. */
            const beyond = (meeting: SectionMeeting) => (x: number, z: number, y: number) => { const line = meeting.line(x, z, y); return line.near ? line.past > .02 : meeting.past(x, z) > .5; };
            if (back) {
              const at = bend(previous!, section_);
              beside.across = { before: groundAcross(back, toOwn, beyond(beside.meets.before!), (x, z) => { const p = ownRoute.project(x, z, JOIN_BLEND_M / 2, JOIN_BLEND_M + 1500); return p.chainage < JOIN_BLEND_M ? at({ x, z }, p.chainage, p.lateral, p.sample.heading) : undefined; }) };
            } else if (on) beside.across = { after: groundAcross(on, toOwn, beyond(beside.meets.after!)) };
          }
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
            if (section.endM < route.length && local.endChainage > section.endM - section.offsetM + 1e-6)
              // Keep half a mesh row past the join, so the two packages' pavements overlap there instead of leaving a gap.
              leases = cutPast(leases, ownRoute, section.endM - section.offsetM + JOIN_OVERLAP_M, local.endChainage);
            const ground = leases.find(l => l.kind === 'terrain');
            const scenery = sceneryFor(ownRoute.id);
            if (ground) ground.mesh = { ...ground.mesh, groundCover: groundCoverGroups(scenery, ownRoute, ground.mesh.positions, ground.mesh.indices, ground.anchor, [local.startChainage, local.endChainage]) };
            const osm = await withoutWaiting(sectionRoadside.get(section)?.() ?? Promise.resolve(null), SCENERY_WAIT_MS);
            assertActive(signal);
            assertActive(context.signal);
            // The mapped land: keeps the trees off fields, streets and water, and grows what stands beyond them.
            const bounds = ground && boundsAlong(ownRoute, [local.startChainage, local.endChainage], LAND_REACH_M), use = bounds ? await withoutWaiting(sectionLand.get(section)!.read(bounds.x0, bounds.z0, bounds.x1, bounds.z1), SCENERY_WAIT_MS) : null;
            assertActive(signal);
            assertActive(context.signal);
            layBankRails(ownRoute, leases, use, section.endM - section.offsetM);
            if (ground && use) {
              // Clip inland sheets to the final bed below. Only the sea lacks mapped shores.
              if (use.cells.length) leases = leases.filter(lease => !lease.kind.startsWith('water-') || lease.kind === 'water-sea');

              terraceBuildings(ownRoute, ground, osm, [local.startChainage, local.endChainage], leases.find(lease => lease.kind === 'road'),use);
            }
            clock?.mark('terraces');
            if (ground) levelStationGround(ownRoute, ground, [local.startChainage, local.endChainage]);
            if (ground) thinTileGround(ground);
            if (ground && hasRoadLinks(ownRoute)) closeVergeEnds(ground, leases.filter(l => l.kind === 'road' || l.kind === 'shoulder').map(l => l.mesh));
            clock?.mark('verges');
            const finishGround=ground&&use?.cells.length?(buildings:readonly PlacedBuilding[])=>{
              inlandWater(ownRoute, ground, use, buildings, local.startChainage, local.endChainage, beside.meets);
              clock?.mark('water');
            }:undefined;
            const seamGround={boundaries:[...(local.startChainage>section.startM-section.offsetM+1?[local.startChainage]:[]),...(local.endChainage<section.endM-section.offsetM-1?[local.endChainage]:[])],coarse:ownGrading?.ground};
            const buildings = await placeTerrainBuildings(ownRoute, leases, osm, canYield ? { signal, tileSignal: context.signal } : undefined,use,finishGround,seamGround);
            clock?.mark('facades');
            if(!finishGround)clock?.mark('water');
            if (buildings.length && canYield) {
              markPreparation?.('buildings:end');
              await yieldForPresentation(context.signal);
              assertActive(signal);
            }
            const plantingSampler=ground&&osm?new SurfaceSampler([ground.mesh],48):undefined;
            const adjacent=ground&&osm&&plantingSampler?adjacentBuildingMasks(ownRoute,osm,plantingSampler,ground.anchor,[local.startChainage,local.endChainage],seamGround.boundaries):[];
            const buildingMasks=adjacent.length?[...buildings,...adjacent]:buildings;
            placeTerrainSigns(ownRoute, leases);
            trunks = plantTerrainTrees(ownRoute, leases, ownGrading, osm, buildingMasks, true, use,plantingSampler);
            clock?.mark('trees');
            const joins: SectionJoins = { ...(beside.joins?.before ? { before: section.startM - section.offsetM } : {}), ...(beside.joins?.after ? { after: section.endM - section.offsetM } : {}) };
            if (ground) trunks = clearPastJoins(ownRoute, ground, trunks, [local.startChainage, local.endChainage], joins);
            if (ground && use) {
              const woods = growWoods(ownRoute, ground, use, buildingMasks, [local.startChainage, local.endChainage], section.offsetM, joins);
              ground.mesh = { ...ground.mesh, trees: [...(ground.mesh.trees ?? []), ...woods] };
            clock?.mark('woods');
              await growLandPasses(ownRoute, ground, use, buildings, [local.startChainage, local.endChainage], section.offsetM, joins, { book: lineBook, sheet: lineBook.open(tile.id, ownRoute.id) },context.signal,buildingMasks);
            }
            const index = sections!.indexOf(section), before = sections![index - 1], road = leases.find(lease => lease.kind === 'road');
            // The start of a section is bent onto the end of the one before it (src/world/route-sections.ts).
            const joinBend = before ? sectionJoinBend(before.route, section.startM - before.offsetM, ownRoute, section.startM - section.offsetM) : undefined;
            if (joinBend && local.startChainage < section.startM - section.offsetM + JOIN_BLEND_M) trunks = blendIntoJoin(leases, trunks, ownRoute, joinBend);
            trunks = moveIntoFrame(leases, trunks, ownFrame.transformTo(context.frame));
            if(ground)clearCover(ground,leases);
            if (ground?.mesh.inland) clearStructures(ground, leases);
            if(ground&&use&&import.meta.env?.VITE_WATER_AUDIT)measureWater(ownRoute.id,ground,use,tile.id,context.frame.transformTo(ownFrame));
            if (ground) ground.mesh.land = landPlace(sections!.indexOf(section) + 1, context.frame.transformTo(ownFrame));
            if (ground && madeGround) madeGround.placed = { positions: ground.mesh.positions, indices: ground.mesh.indices, anchor: ground.anchor, ...(ground.mesh.inland ? { water: ground.mesh.inland } : {}) };
            if (before && road && local.startChainage <= section.startM - section.offsetM + 1e-6) {
              // The first tile of a section carries an apron under the join with the section before it.
              const apron = joinApron({ route: before.route, atM: Math.min(before.route.length, section.startM - before.offsetM), toFrame: before.route.frame.transformTo(context.frame) },
                { route: ownRoute, atM: section.startM - section.offsetM, toFrame: ownFrame.transformTo(context.frame), bend: joinBend }, road.anchor, road.mesh);
              const base = road.mesh.positions.length / 3, positions = new Float32Array(road.mesh.positions.length + apron.positions.length);
              positions.set(road.mesh.positions); positions.set(apron.positions, road.mesh.positions.length);
              const indices = new Uint32Array(road.mesh.indices.length + apron.indices.length);
              indices.set(road.mesh.indices); indices.set(Array.from(apron.indices, i => i + base), road.mesh.indices.length);
              road.mesh = { ...road.mesh, positions, indices };
              road.uvs = [...road.uvs, ...apron.uvs];
            }
            for (const lease of leases) {
              if (lease.mesh.interval) lease.mesh = { ...lease.mesh, interval: [tile.startChainage, tile.endChainage] };
              const breaks = lease.mesh.overlays?.edgeBreaks;
              if (breaks?.length) lease.mesh = { ...lease.mesh, overlays: { ...lease.mesh.overlays, edgeBreaks: breaks.map(b => ({ ...b, fromM: b.fromM + section.offsetM, toM: b.toM + section.offsetM })) } };
              lease.accountedBytes = lease.kind === 'building' || lease.kind === 'roof' ? buildingAccounting(lease.mesh, lease.mesh.facades ?? []) : surfaceAccounting(lease.mesh.positions.length, lease.mesh.indices.length, lease.uvs.length).totalBytes;
            }
          } else {
            const osm = await roadsideNow();
            assertActive(signal);
            layBankRails(route, leases, null);
            assertActive(context.signal);
            const buildings = await placeTerrainBuildings(route, leases, osm, canYield ? { signal, tileSignal: context.signal } : undefined);
            if (buildings.length && canYield) {
              markPreparation?.('buildings:end');
              await yieldForPresentation(context.signal);
              assertActive(signal);
            }
            placeTerrainSigns(route, leases);
            trunks = plantTerrainTrees(route, leases, grading, osm, buildings);
          }
          // Last of all: an index by place holds only while nothing moves.
          for (const lease of leases) if (lease.kind === 'terrain') {
            const { forest, solids } = lease.mesh;
            lease.mesh = { ...lease.mesh, solids: undefined, solidLand: solidLand(forest, solids?.close, solids?.things, solids?.up) };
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
            if (road && visualTarget) {
              startupMark?.(`tile:${tile.id}:road:markings:begin`);
              roadMarkings = await paintHere(visualTarget, road, paced(PREPARATION_SLICE_MS, context.signal, signal));
              startupMark?.(`tile:${tile.id}:road:markings:end`);
              if (roadMarkings) {
                // Account for the staged numeric arrays and their installed vertex buffers.
                residentBytes += markingBytes(roadMarkings);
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
            for (const id of groundOfTiles.keys()) { if (groundOfTiles.size <= ROOMY_TILES) break; groundOfTiles.delete(id); }
          }
          workshop?.stand(tile.id);
          return stageTile(tile, descriptor, leases, trunks, residentBytes, context, railPartitions, roadMarkings,
            releaseGround(tile.id, madeGround, lineBook.sheet(tile.id)));
        },
      };
      if (adopt) {
        if (!readHere) throw new Error('The tile workshop prepares the tiles of a joined race route');
        return adopt({ installer, frame: route.frame, descriptors, readTile: (descriptor, stop) => readHere(descriptor, manifest, '', { signal: stop }) });
      }
      assertActive(signal);
      renderer.useStreamedSurfaces();
      assertActive(signal);
      const options: NationalStreamingOptions = {
        origin: route.frame.origin,
        resolveUrl: tile => '/' + tile.path,
        fetcher: (url, init) => worldFetch(url, { ...init, redirect: 'error', mode: 'same-origin' }),
        ...(readHere ? { readTile: async (descriptor, from, url, read) => await workshop?.read(descriptor.id, read.signal) ?? readHere(descriptor, from, url, read), sectionJoins: route.sections.slice(1).map(section => section.startM) } : {}),
        installer,
        allowDevelopmentPilot: !chapterIndex,
        // Hand-offs can include a trailing actor, the player and multiple
        // forward tiles. Keep the byte budgets enforced independently.
        maximumResidentTiles: coverageMode === 'handoff' ? roadMemory().tiles : 2,
        retentionMetres: coverageMode === 'handoff' ? HANDOFF_RETENTION_METRES : route.length,
        sourceBudgetBytes: CHAPTER_SOURCE_BUDGET,
        installedBudgetBytes: roadMemory().installedBytes,
        // Room for four installed tiles while a fifth is staged under its per-tile bound.
        // The densest stretch (Vancouver at km 25, without the worker) takes 60.3 MB: its houses 21.6, its ground 20.7, its pavement 12.5.
        maximumInstalledBytesPerTile: 64 * 1024 ** 2,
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
      if (sectionTiles && typeof caches !== 'undefined') void pruneRoads(manifest.tiles).catch(() => undefined);
      workshop = startWorkshop?.() ?? null;
      for (const id of committedTileIds) workshop?.stand(id);
      if (workshop) { const started = workshop; signal.addEventListener('abort', () => { started.dispose(); }, { once: true }); }
      return new WorldStreamingPilot(coordinator, manifest.tiles, committedSurfaces, meshOrigins, () => signal.removeEventListener('abort', abortStartup), rendererRef, manifest.tiles[0]!.endChainage, counts, workshop, foreseen);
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
  installedBeyond(demand: NationalDemand, untilM: number, direction: 1|-1 = 1): boolean { return this.coordinator.installedBeyond(demand, untilM, direction); }
  resetCoverage(): void { this.coordinator.clear(); }
  /** Has the worker prepare road that the drive is about to go back to, while the picture still shows something else. An empty demand lets it go. */
  foresee(demand: NationalDemand | null): void {
    const kept = new Set(this.coordinator.keptIds);
    this.foreseen.keep(demand && this.tileWorkshop?.ready ? this.coordinator.required(demand).filter(tile => !kept.has(tile.id)) : []);
  }
  /** Lets every car off the road and keeps what is installed of the road asked for next; without any of that, everything goes. */
  releaseCoverage(next: NationalDemand): void {
    const installed = new Set(this.coordinator.installedIds);
    if (this.coordinator.required(next).some(tile => installed.has(tile.id))) this.coordinator.setOccupiedCollisionSpans([]); else this.coordinator.clear();
  }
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
