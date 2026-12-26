/**
 * The worker's side of the tile workshop (tile-workshop.ts). It opens the same streaming installer as the page,
 * over the same packages (loaded by its own section store as the car comes near them), with a physics world and a renderer that only write down what they are given. A tile stays
 * "installed" here while the page uses it, so the next tile joins its ground to it exactly as on the page.
 */
import { openRaceRoad } from '../race/open-race-road';
import type { SurfaceMesh } from '../render/world';
import { raceDriveFrame } from '../world/drive-frame';
import type { Vec3 } from '../world/geodesy';
import type { NationalTileData } from '../world/national-data';
import type { NationalInstalledTile } from '../world/national-streaming';
import type { PhysicsWorld } from './physics-world';
import { RaceSectionStore } from './race-section-store';
import type { WorkshopReply, WorkshopRequest, WorkshopSurface, WorkshopTile } from './tile-workshop';
import { prepareRenderBuffers } from './tile-render-buffers';
import type { SolidTrunk } from './tree-colliders';
import { WorldStreamingPilot, type JoinedRoad, type WorkshopParts } from './world-streaming-pilot';

/** Read tiles kept until they are prepared; more than the page ever has under way. */
const READ_TILES_KEPT = 6;

/** While a section is being loaded the page hears from the worker this often, so that it does not take it for dead. */
const BUSY_EVERY_MS = 3000;

/** The buffers of a prepared tile that are handed over rather than copied, each once. */
function buffersOf(value: unknown, found = new Set<ArrayBuffer>()): Set<ArrayBuffer> {
  if (ArrayBuffer.isView(value)) { if (value.buffer instanceof ArrayBuffer) found.add(value.buffer); } else if (Array.isArray(value)) {
    // Long plain lists are numbers.
    if (value.length && typeof value[0] === 'object') for (const item of value) buffersOf(item, found);
  } else if (value && typeof value === 'object') for (const item of Object.values(value)) buffersOf(item, found);
  return found;
}

export class TileWorkshopHost {
  private opened: Promise<WorkshopParts> | null = null;
  private store: RaceSectionStore | null = null;
  private busy: ReturnType<typeof setInterval> | null = null;
  private readonly tiles = new Map<string, NationalTileData>();
  private readonly prepared = new Map<number, NationalInstalledTile>();
  private readonly running = new Map<number, AbortController>();
  /** Tiles of the page's own making still to be made here. */
  private standing = 0;
  private capture: { surfaces: WorkshopSurface[]; solids: Set<SurfaceMesh>; trunks: SolidTrunk[] } | null = null;
  /** One preparation at a time, in the order asked: each joins the ground of those before it. */
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly post: (reply: WorkshopReply, transfer: Transferable[]) => void, private readonly fetcher: typeof fetch = (input, init) => fetch(input, init)) {}

  receive(request: WorkshopRequest): void {
    if (request.type === 'open') {
      this.opened = this.open();
      // Ready once the tiles that stand on the page are known here: the next one joins its ground to theirs.
      this.opened.then(async () => { while (this.standing) await this.queue; this.post({ type: 'ready' }, []); }).catch((error: unknown) => { this.post({ type: 'broken', message: String(error) }, []); });
      return;
    }
    if (request.type === 'near') { this.store?.near(request.progressM, request.speedMps, request.keep); this.tellBusy(); return; }
    if (request.type === 'stand') {
      const { id, tileId } = request, controller = new AbortController();
      this.running.set(id, controller);
      this.standing++;
      // Without it the next tile meets the ground beside it less exactly; nothing else depends on it.
      this.queue = this.queue.then(() => this.install(id, tileId, controller.signal)).catch(() => undefined).then(() => { this.standing--; this.running.delete(id); });
      return;
    }
    if (request.type === 'release') {
      this.running.get(request.id)?.abort();
      const installed = this.prepared.get(request.id);
      this.prepared.delete(request.id);
      installed?.dispose();
      return;
    }
    const { id, tileId } = request, controller = new AbortController();
    this.running.set(id, controller);
    this.tellBusy();
    const work = request.type === 'load' ? this.opened!.then(() => this.store!.ready(tileId)).then(() => null) : request.type === 'read' ? this.read(tileId, controller.signal).then(tile => { const { pilotSurfaces: _raw, ...light } = tile; return light as NationalTileData; })
      : (this.queue = this.queue.then(() => this.prepare(id, tileId, controller.signal)));
    void Promise.resolve(work as Promise<NationalTileData | WorkshopTile | null>).then(tile => {
      this.post({ type: 'done', id, tile }, request.type === 'prepare' ? [...buffersOf(tile)] : []);
    }, (error: unknown) => {
      const known = error instanceof Error || error instanceof DOMException;
      this.post({ type: 'failed', id, name: known ? error.name : 'Error', message: known ? error.message : String(error) }, []);
    }).finally(() => { this.running.delete(id); });
    this.queue = this.queue.catch(() => undefined);
  }

  /** Says now and then that a section is being loaded, for as long as one is, and whether something of it is arriving. */
  private tellBusy(): void {
    if (this.busy !== null) return;
    const say = () => {
      if (this.store?.arriving) this.post({ type: 'busy' }, []); else if (this.store?.busy) this.post({ type: 'alive' }, []); else return false;
      return true;
    };
    say();
    this.busy = setInterval(() => {
      if (say()) return;
      if (this.busy !== null) clearInterval(this.busy);
      this.busy = null;
    }, BUSY_EVERY_MS);
  }
  private async open(): Promise<WorkshopParts> {
    const opened = await openRaceRoad(this.fetcher), store = this.store = new RaceSectionStore(opened, this.fetcher);
    // The joined route itself is not needed here (each tile is prepared in its own package), only its size and frame.
    const road: JoinedRoad = { length: opened.index.lengthM, frame: raceDriveFrame(), sections: opened.index.sections };
    const physics = {
      addSurface: (mesh: SurfaceMesh) => { this.capture?.solids.add(mesh); return {}; }, removeSurface: () => undefined,
      trees: { addTile: (_id: string, trunks: SolidTrunk[]) => { this.capture?.trunks.push(...trunks); }, removeTile: () => undefined },
    } as unknown as PhysicsWorld;
    const renderer = {
      useStreamedSurfaces: () => undefined,
      installStreamedSurface: (_id: string, kind: string, mesh: SurfaceMesh, uvs: readonly number[], anchor?: Readonly<Vec3>) => {
        this.capture?.surfaces.push({ kind, mesh, uvs, anchor: { x: anchor?.x ?? 0, y: anchor?.y ?? 0, z: anchor?.z ?? 0 }, solid: this.capture.solids.has(mesh) });
        return () => undefined;
      },
    };
    return WorldStreamingPilot.workshop(road, physics, renderer, store);
  }
  private async read(tileId: string, signal: AbortSignal): Promise<NationalTileData> {
    const parts = await this.opened!, descriptor = parts.descriptors.get(tileId);
    if (!descriptor) throw new Error(`Unknown road tile ${tileId}`);
    const tile = await parts.readTile(descriptor, signal);
    this.tiles.delete(tileId); this.tiles.set(tileId, tile);
    for (const old of [...this.tiles.keys()].slice(0, -READ_TILES_KEPT)) this.tiles.delete(old);
    return tile;
  }
  /** Prepares a tile and keeps it as installed until its request is released; returns what it would have installed. */
  private async install(id: number, tileId: string, signal: AbortSignal) {
    const parts = await this.opened!;
    const abandon = () => { if (signal.aborted) throw new DOMException('Tile preparation cancelled', 'AbortError'); };
    abandon();
    const tile = this.tiles.get(tileId) ?? await this.read(tileId, signal);
    const stage = await parts.installer.prepare(tile, { frame: parts.frame, generation: 0, signal, maximumResidentBytes: Number.MAX_SAFE_INTEGER });
    const capture = this.capture = { surfaces: [] as WorkshopSurface[], solids: new Set<SurfaceMesh>(), trunks: [] as SolidTrunk[] };
    let installed: NationalInstalledTile;
    try { installed = stage.commit(); } catch (error) { stage.discard(); throw error; } finally { this.capture = null; }
    this.tiles.delete(tileId);
    if (signal.aborted) { installed.dispose(); abandon(); }
    this.prepared.set(id, installed);
    return capture;
  }
  private async prepare(id: number, tileId: string, signal: AbortSignal): Promise<WorkshopTile> {
    const capture = await this.install(id, tileId, signal);
    const facades = capture.surfaces.some(surface => 'facades' in surface.mesh);
    // Copies go to the page: the arrays kept here may still be read by the next tile's joins.
    const surfaces = capture.surfaces.map(surface => structuredClone(surface));
    for (const surface of surfaces) if (!facades || (surface.kind !== 'building' && surface.kind !== 'roof')) prepareRenderBuffers(surface);
    return { surfaces, trunks: capture.trunks };
  }
}
