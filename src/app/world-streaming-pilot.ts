import { NationalStreamingCoordinator } from '../world/national-streaming';
import type { NationalInstaller, NationalStagedTile, NationalStreamingOptions } from '../world/national-streaming';
import { parseNationalManifest } from '../world/national-data';
import type { NationalTileData, NationalTileDescriptor, PilotSurfaceKind } from '../world/national-data';
import { readBoundedBytes } from '../world/bounded-bytes';
import type { WorldRoute } from '../world/route';
import type { SurfaceMesh } from '../render/world';
import type { GameRenderer } from '../render/renderer';
import type { PhysicsWorld } from './physics-world';

type PilotRenderer = Pick<GameRenderer, 'useStreamedSurfaces' | 'installStreamedSurface'>;
type PhysicsSurface = ReturnType<PhysicsWorld['addSurface']>;
interface PilotPayloadSurface {
  kind: PilotSurfaceKind;
  positions: readonly number[];
  indices: readonly number[];
  uvs: readonly number[];
}
interface PilotSurfaceLease {
  tileId: string;
  kind: PilotSurfaceKind;
  mesh: SurfaceMesh;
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
const PILOT_TILE_PATH = /^world\/stream-pilot\/tile-[a-f0-9]{64}\.json\.gz$/;
const SURFACE_KINDS: readonly PilotSurfaceKind[] = ['road', 'terrain', 'shoulder'];
/** Conservative bookkeeping inputs, not a heap measurement or performance claim. */
const ACCOUNTING_COLLISION_BVH_BYTES_PER_TRIANGLE = 128;
const ACCOUNTING_OBJECT_BYTES_PER_SURFACE = 4096;

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid ${label}`);
  return value as Record<string, unknown>;
}
function dense(value: readonly unknown[]): boolean {
  for (let index = 0; index < value.length; index++) if (!Object.hasOwn(value, index)) return false;
  return true;
}
function assertActive(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException('World streaming pilot cancelled', 'AbortError');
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
async function fetchPilotManifest(signal: AbortSignal): Promise<unknown> {
  assertActive(signal);
  const response = await fetch(PILOT_MANIFEST_URL, { cache: 'no-cache', signal, redirect: 'error', mode: 'same-origin' });
  if (!response.ok) throw new Error(`Streaming pilot manifest unavailable (${response.status})`);
  const bytes = await readBoundedResponse(response, signal);
  assertActive(signal);
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw new Error('Malformed streaming pilot manifest JSON'); }
}
function validatePilotManifest(value: unknown, route: WorldRoute, routeHash: string, terrainHash: string): void {
  const manifest = record(value, 'streaming pilot manifest');
  if (manifest.kind !== 'development-national-world-manifest' || manifest.pilotMeshSchema !== 1 || manifest.canonicalLengthMetres !== route.length || manifest.pilotRouteSha256 !== routeHash || manifest.pilotTerrainSha256 !== terrainHash) throw new Error('Streaming pilot manifest does not match this development route and terrain');
  if (!Array.isArray(manifest.tiles) || manifest.tiles.length !== 2) throw new Error('Streaming pilot requires exactly two tile descriptors');
  for (const input of manifest.tiles) {
    const tile = record(input, 'streaming pilot tile descriptor');
    if (typeof tile.path !== 'string' || !PILOT_TILE_PATH.test(tile.path) || tile.path !== `world/stream-pilot/tile-${tile.sha256}.json.gz`) throw new Error('Streaming pilot tile path must match its checksum in the fixed development namespace');
  }
}
function validatePayloadSurface(value: unknown): PilotPayloadSurface {
  const surface = record(value, 'streaming pilot surface') as unknown as PilotPayloadSurface;
  const positions = surface.positions, indices = surface.indices, uvs = surface.uvs;
  if (!SURFACE_KINDS.includes(surface.kind) || !Array.isArray(positions) || !Array.isArray(indices) || !Array.isArray(uvs) || !dense(positions) || !dense(indices) || !dense(uvs)) throw new Error('Invalid streaming pilot surface arrays');
  if (positions.length < 9 || positions.length % 3 || indices.length < 3 || indices.length % 3 || uvs.length !== positions.length / 3 * 2) throw new Error('Invalid streaming pilot surface dimensions');
  if (!positions.every(value => Number.isFinite(value) && Math.abs(value) <= 100000) || !uvs.every(Number.isFinite)) throw new Error('Invalid streaming pilot surface coordinates');
  const vertices = positions.length / 3;
  for (let index = 0; index < indices.length; index++) {
    if (!Number.isSafeInteger(indices[index]) || indices[index]! < 0 || indices[index]! >= vertices) throw new Error('Streaming pilot surface index is outside its vertex bounds');
    if (index % 3 === 2 && (indices[index] === indices[index - 1] || indices[index] === indices[index - 2] || indices[index - 1] === indices[index - 2])) throw new Error('Streaming pilot surface contains a degenerate triangle');
  }
  return surface;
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
function prepareSurfaces(tile: Readonly<NationalTileData>): PilotSurfaceLease[] {
  const payloads = tile.pilotSurfaces;
  if (!Array.isArray(payloads) || payloads.length !== SURFACE_KINDS.length || !dense(payloads)) throw new Error('Streaming pilot tile does not contain its three surfaces');
  const kinds = new Set<PilotSurfaceKind>();
  return payloads.map(input => {
    const payload = validatePayloadSurface(input);
    if (kinds.has(payload.kind)) throw new Error('Streaming pilot tile duplicates a surface kind');
    kinds.add(payload.kind);
    const mesh: SurfaceMesh = { positions: Float32Array.from(payload.positions), indices: Uint32Array.from(payload.indices) };
    if (!mesh.positions.every(Number.isFinite)) throw new Error('Streaming pilot mesh positions exceed Float32 range');
    const accounting = surfaceAccounting(mesh.positions.length, mesh.indices.length, payload.uvs.length);
    return { tileId: tile.id, kind: payload.kind, mesh, uvs: payload.uvs, collision: null, visualDispose: null, accountedBytes: accounting.totalBytes };
  });
}

/** Development-only two-tile collision/render installer. It never substitutes or restores legacy world surfaces. */
export class WorldStreamingPilot {
  private renderer: PilotRenderer | null;
  private disposed = false;
  private constructor(
    private readonly coordinator: NationalStreamingCoordinator,
    private readonly descriptors: readonly Readonly<NationalTileDescriptor>[],
    private readonly surfaces: readonly PilotSurfaceLease[],
    private readonly removeAbortListener: () => void,
    renderer: PilotRenderer,
    readonly seamM: number,
  ) { this.renderer = renderer; }

  static async install(route: WorldRoute, routeHash: string, terrainHash: string, physics: PhysicsWorld, renderer: PilotRenderer, signal: AbortSignal): Promise<WorldStreamingPilot> {
    assertActive(signal);
    let coordinator: NationalStreamingCoordinator | null = null;
    const abortStartup = () => {
      if (!coordinator) return;
      try { coordinator.dispose(); } catch (error) { console.warn('Streaming pilot startup disposal failed', error); }
    };
    signal.addEventListener('abort', abortStartup, { once: true });
    try {
      const manifestValue = await fetchPilotManifest(signal);
      validatePilotManifest(manifestValue, route, routeHash, terrainHash);
      const manifest = parseNationalManifest(manifestValue);
      if (manifest.kind !== 'development-national-world-manifest') throw new Error('Streaming pilot manifest kind changed during validation');
      const descriptors = new Map(manifest.tiles.map(tile => [tile.id, tile]));
      const committedSurfaces: PilotSurfaceLease[] = [];
      const installer: NationalInstaller = {
        prepare: async (tile, context) => {
          assertActive(signal);
          assertActive(context.signal);
          const descriptor = descriptors.get(tile.id);
          if (!descriptor) throw new Error(`Streaming pilot tile is missing its manifest descriptor: ${tile.id}`);
          const leases = prepareSurfaces(tile);
          assertActive(signal);
          assertActive(context.signal);
          const residentBytes = leases.reduce((sum, lease) => sum + lease.accountedBytes, 0);
          if (!Number.isSafeInteger(residentBytes) || residentBytes < 1 || residentBytes > context.maximumResidentBytes) throw new Error('Streaming pilot tile exceeds its installed byte accounting bound');
          const cleanups: Array<(() => void) | undefined> = [];
          const release = () => {
            const errors: unknown[] = [];
            for (let index = cleanups.length - 1; index >= 0; index--) {
              const cleanup = cleanups[index];
              if (!cleanup) continue;
              try { cleanup(); cleanups[index] = undefined; } catch (error) { errors.push(error); }
            }
            if (errors.length) throw new AggregateError(errors, 'Streaming pilot resource cleanup incomplete');
          };
          let commitAttempted = false;
          const stage: NationalStagedTile = {
            tileId: tile.id,
            sourceContentSha256: descriptor.contentSha256,
            residentBytes,
            commit: () => {
              if (commitAttempted) throw new Error(`Streaming pilot stage commit attempted twice: ${tile.id}`);
              commitAttempted = true;
              for (const lease of leases) {
                const collider = physics.addSurface(lease.mesh);
                lease.collision = collider;
                cleanups.push(() => {
                  if (!lease.collision) return;
                  physics.removeSurface(lease.collision);
                  lease.collision = null;
                });
                const disposeVisual = renderer.installStreamedSurface(tile.id, lease.kind, lease.mesh, lease.uvs);
                lease.visualDispose = disposeVisual;
                cleanups.push(() => {
                  if (!lease.visualDispose) return;
                  lease.visualDispose();
                  lease.visualDispose = null;
                });
              }
              committedSurfaces.push(...leases);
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
      const options: NationalStreamingOptions & { allowDevelopmentPilot: true } = {
        origin: route.frame.origin,
        resolveUrl: tile => '/' + tile.path,
        fetcher: (url, init) => fetch(url, { ...init, redirect: 'error', mode: 'same-origin' }),
        installer,
        allowDevelopmentPilot: true,
        maximumResidentTiles: 2,
        retentionMetres: route.length,
        sourceBudgetBytes: 128 * 1024 ** 2,
        installedBudgetBytes: 96 * 1024 ** 2,
        maximumInstalledBytesPerTile: 64 * 1024 ** 2,
      };
      assertActive(signal);
      coordinator = new NationalStreamingCoordinator(manifest, options);
      const readiness = await coordinator.prepareCoverage({ chainage: 0, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 });
      assertActive(signal);
      if (!readiness.ready) throw new Error(`Streaming pilot collision coverage is not ready; missing=${readiness.missingCollisionIds.join(',') || 'none'} blockers=${Object.entries(readiness.blockers).map(([id, reasons]) => `${id}:${reasons.join('|')}`).join(',') || 'none'}`);
      if (committedSurfaces.length !== SURFACE_KINDS.length * 2) throw new Error('Streaming pilot did not install every payload surface');
      return new WorldStreamingPilot(coordinator, manifest.tiles, committedSurfaces, () => signal.removeEventListener('abort', abortStartup), renderer, manifest.tiles[0]!.endChainage);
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
    this.renderer = null;
  }
  attachRenderer(renderer: PilotRenderer): void {
    if (this.disposed) throw new Error('World streaming pilot is disposed');
    this.detachRenderer();
    renderer.useStreamedSurfaces();
    try {
      for (const lease of this.surfaces) lease.visualDispose = renderer.installStreamedSurface(lease.tileId, lease.kind, lease.mesh, lease.uvs);
    } catch (error) {
      try { this.releaseVisuals(); } catch (cleanupError) { throw new AggregateError([error, cleanupError], 'Streaming pilot renderer attachment and cleanup failed'); }
      throw error;
    }
    this.renderer = renderer;
  }
  tileIdAt(chainage: number): string {
    if (!Number.isFinite(chainage)) return '';
    return (this.descriptors.find(tile => chainage >= tile.startChainage && chainage < tile.endChainage) ?? this.descriptors.at(-1))?.id ?? '';
  }
  diagnostics(chainage: number): { ids: string[]; seamM: number; currentTileId: string } {
    return { ids: this.coordinator.installedIds, seamM: this.seamM, currentTileId: this.tileIdAt(chainage) };
  }
  dispose(): void {
    if (this.disposed) return;
    this.removeAbortListener();
    this.coordinator.dispose();
    this.renderer = null;
    this.disposed = true;
  }
}
