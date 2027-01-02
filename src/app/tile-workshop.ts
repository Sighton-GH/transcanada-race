import {trials as pack3} from '../trials/pack-3';
import {groundTier} from '../world/ground-tier';
import { unpack, type Parcel } from './tile-parcels';
import {events} from '../diagnostics/events';
/**
 * Prepares road tiles in a Web Worker: download, checks, decoding, earthworks, buildings, signs, trees and the
 * render buffers, so none of it holds up a frame. The worker (tile-workshop-host.ts) runs the very same installer
 * code as the page and sends back what it would have installed; the page then only creates colliders and buffers,
 * a few milliseconds at a time (world-streaming-pilot.ts, stageTile).
 *
 * The page can always do the work itself: every answer may be null (no worker, not ready yet, or it broke), which
 * means "do it here".
 */
import type { PreparedRoadMarkings } from '../render/pavement-paint';
import type { MarkingLine } from '../render/road-markings';
import type { SurfaceMesh } from '../render/world';
import type { Vec3 } from '../world/geodesy';
import type { NationalTileData } from '../world/national-data';
import type { SolidTrunk } from './tree-colliders';

/** One surface of a prepared tile, as the installer would have given it to the physics world and the renderer. */
export interface WorkshopSurface { kind: string; mesh: SurfaceMesh; uvs: readonly number[]; anchor: Vec3; solid: boolean }
export interface WorkshopTile { /** Milliseconds of the worker by step. */ timings?: Record<string, number>; surfaces: WorkshopSurface[]; trunks: SolidTrunk[]; /** The road's paint, when the request planned it. */ roadMarkings?: PreparedRoadMarkings }

/** The main line's lines over a tile, planned by the page in route coordinates and laid on the tile's pavement by the worker (render/pavement-paint.ts). */
export interface PlannedPaint { interval: readonly [number, number]; lines: readonly MarkingLine[] }

export type WorkshopRequest =
  | { type: 'open'; lengthM: number; pack3?:typeof pack3 }
  | { type: 'read' | 'prepare'; id: number; tileId: string; paint?: PlannedPaint; /** The level of ground detail. */ detail?: number }
  /** A tile the page prepared itself: the worker makes it too, for the ground of the tiles beside it. No answer. */
  | { type: 'stand'; id: number; tileId: string }
  /** Stop caring about a request: a tile it prepared, or is preparing, is let go. */
  | { type: 'release'; id: number };
export type WorkshopReply =
  | { type: 'ready' }
  | { type: 'broken'; message: string }
  /** A piece of the tile being prepared; the rest comes with 'done'. */
  | { type: 'part'; id: number; parcel: Parcel }
  | { type: 'done'; id: number; tile: NationalTileData | WorkshopTile }
  | { type: 'failed'; id: number; name: string; message: string };

/** The part of Worker used here (tests join client and host directly). */
export interface WorkshopPort {
  postMessage(message: WorkshopRequest): void;
  onmessage: ((event: MessageEvent<WorkshopReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  terminate(): void;
}
interface Waiting { /** What has come of the tile so far. */ readonly surfaces: WorkshopSurface[]; progress(): void; settle(reply: WorkshopReply | null): void }

/** A worker that has not answered a request for this long is given up. */
const SILENT_MS = 30_000;
/** Partial tile parcels prove progress, but never let a single request stay alive indefinitely. */
const MAX_TILE_MS = 90_000;
/** Opening reads all package headers; allow longer than an individual tile. */
const OPENING_MS = 90_000;

export class TileWorkshop {
  private state: 'opening' | 'ready' | 'broken' = 'opening';
  private readonly openingTimer: ReturnType<typeof setTimeout>;
  private readonly waiting = new Map<number, Waiting>();
  private nextId = 1;
  /** Tiles the page prepared itself, by the request that told the worker. */
  private readonly standing = new Map<string, number>();
  readonly counts = { read: 0, prepared: 0, here: 0 };
  constructor(private readonly port: WorkshopPort, lengthM: number) {
    port.onmessage = event => {
      const reply = event.data;
      if (reply.type === 'ready') { if (this.state === 'opening') { clearTimeout(this.openingTimer); this.state = 'ready'; } } else if (reply.type === 'broken') this.fail(reply.message);
      else {
        const waiting = this.waiting.get(reply.id); if (!waiting) return;
        if (reply.type === 'part') { unpack(waiting.surfaces, reply.parcel); waiting.progress(); return; }
        if (reply.type === 'done' && 'surfaces' in reply.tile && waiting.surfaces.length) reply.tile.surfaces = waiting.surfaces;
        waiting.settle(reply);
      }
    };
    port.onerror = event => { this.fail(event.message || 'The worker stopped'); };
    this.openingTimer = setTimeout(() => this.fail('no opening acknowledgement'), OPENING_MS);
    try { port.postMessage({ type: 'open', lengthM, pack3 }); }
    catch (error) { this.fail(String(error)); }
  }
  /** Null where workers are unavailable or the device has little memory to spare for a second copy of the road data. */
  static start(lengthM: number): TileWorkshop | null {
    const memoryGb = typeof navigator === 'undefined' ? undefined : (navigator as { deviceMemory?: number }).deviceMemory;
    if (typeof Worker === 'undefined' || (memoryGb !== undefined && memoryGb < 3)) return null;
    try {
      return new TileWorkshop(new Worker(new URL('./tile-workshop.worker.ts', import.meta.url), { type: 'module', name: 'road tiles' }) as unknown as WorkshopPort, lengthM);
    } catch (error) { console.warn('Road tiles are prepared on the page: no worker', error); return null; }
  }
  get ready(): boolean { return this.state === 'ready'; }
  get diagnostics() { return { state: this.state, waiting: this.waiting.size, ...this.counts }; }

  /** The tile's checked data without its raw surfaces, or null to read it on the page. */
  async read(tileId: string, signal: AbortSignal): Promise<NationalTileData | null> {
    const reply = await this.ask('read', tileId, signal);
    if (reply?.type !== 'done') return null;
    this.counts.read++;
    return reply.tile as NationalTileData;
  }
  /** The tile's finished surfaces, or null to prepare it on the page. Call `release` once when the tile goes. */
  async prepare(tileId: string, signal: AbortSignal, paint?: PlannedPaint): Promise<(WorkshopTile & { release(): void }) | null> {
    const reply = await this.ask('prepare', tileId, signal, paint).catch((error: unknown) => {
      if (signal.aborted) throw error;
      console.warn(`Tile ${tileId} could not be prepared in the worker; the page prepares it`, error);
      return null;
    });
    if (reply?.type !== 'done') { this.counts.here++; return null; }
    this.counts.prepared++;
    const { id } = reply;
    return { ...(reply.tile as WorkshopTile), release: () => { if (this.state === 'ready') this.control({ type: 'release', id }); } };
  }
  /** The page prepared this tile itself. Its ground is a neighbour the worker's next tiles have to meet. */
  stand(tileId: string): void {
    if (this.state === 'broken' || this.standing.has(tileId)) return;
    const id = this.nextId++;
    this.standing.set(tileId, id);
    this.control({ type: 'stand', id, tileId });
  }
  /** A tile given to `stand` has gone. */
  leave(tileId: string): void {
    const id = this.standing.get(tileId);
    if (id === undefined) return;
    this.standing.delete(tileId);
    this.control({ type: 'release', id });
  }
  /** Optional bookkeeping must never prevent collision startup, cancellation or retirement. A failed
   * control send makes the worker unsafe to reuse; terminate it and let the page prepare future tiles. */
  private control(message: Extract<WorkshopRequest, { type: 'stand' | 'release' }>): void {
    if (this.state === 'broken') return;
    try { this.port.postMessage(message); } catch (error) { this.fail(String(error)); }
  }
  private ask(type: 'read' | 'prepare', tileId: string, signal: AbortSignal, paint?: PlannedPaint): Promise<WorkshopReply | null> {
    if (signal.aborted) return Promise.reject(new DOMException('Tile preparation cancelled', 'AbortError'));
    if (this.state !== 'ready') return Promise.resolve(null);
    const id = this.nextId++;
    const started=performance.now();
    events.record?.(type,tileId);
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const progress = () => { clearTimeout(timer); timer = setTimeout(() => this.fail(`no answer for ${SILENT_MS / 1000} s`), SILENT_MS); };
      const absoluteTimer = setTimeout(() => this.fail(`tile response exceeded ${MAX_TILE_MS / 1000} s`), MAX_TILE_MS);
      const finish = () => { clearTimeout(timer); clearTimeout(absoluteTimer); signal.removeEventListener('abort', cancel); this.waiting.delete(id); };
      const cancel = () => {
        finish();
        // The coordinator's read deadline is shorter than the worker's silence watchdog. Repeated expired reads must not keep reusing a silent worker.
        if(type==='read'&&(signal.reason as {name?:string}|undefined)?.name==='TimeoutError')this.fail('a road source read exceeded its attempt deadline');
        else this.control({ type: 'release', id });
        reject(new DOMException('Tile preparation cancelled', 'AbortError'));
      };
      progress();
      signal.addEventListener('abort', cancel, { once: true });
      this.waiting.set(id, { surfaces: [], progress, settle: reply => {
        finish();
        events.record?.(reply?.type==='done'?'loaded':'failed',[tileId,performance.now()-started]);
        if (reply?.type === 'failed') {
          // Keep the kind of failure: the coordinator repeats a download that failed for a passing reason.
          reject(reply.name === 'TypeError' ? new TypeError(reply.message) : reply.name === 'Error' ? new Error(reply.message) : new DOMException(reply.message, reply.name));
        } else resolve(reply);
      } });
      try {
        this.port.postMessage({ type, id, tileId, ...(groundTier() === 2 ? {} : { detail: groundTier() }), ...(paint ? { paint } : {}) });
      } catch (error) {
        // A clone/transport error can occur before the worker sees any request.
        // Release its timeout and abort listener, just as for a real reply.
        finish();
        events.record?.('failed',[tileId,performance.now()-started]);
        // A read request has no transferable geometry to clone. Its transport failed, not the road source.
        if(type==='read'){this.fail(String(error));resolve(null);}else reject(error);
      }
    });
  }
  private fail(message: string): void {
    if (this.state === 'broken') return;
    console.warn(`The road tile worker stopped (${message}); tiles are prepared on the page`);
    this.dispose();
  }
  dispose(): void {
    if (this.state === 'broken') return;
    this.state = 'broken';
    clearTimeout(this.openingTimer); this.standing.clear();
    try{this.port.terminate();}catch(error){console.warn('Road tile worker termination failed',error);}
    for (const entry of [...this.waiting.values()]) entry.settle(null);
  }
}
