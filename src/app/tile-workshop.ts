/**
 * Prepares road tiles in a Web Worker: download, checks, decoding, earthworks, buildings, signs, trees and the
 * render buffers, so none of it holds up a frame. The worker (tile-workshop-host.ts) runs the very same installer
 * code as the page and sends back what it would have installed; the page then only creates colliders and buffers,
 * a few milliseconds at a time (world-streaming-pilot.ts, stageTile).
 *
 * The page can always do the work itself: every answer may be null (no worker, not ready yet, or it broke), which
 * means "do it here".
 */
import type { SurfaceMesh } from '../render/world';
import type { Vec3 } from '../world/geodesy';
import type { NationalTileData } from '../world/national-data';
import { SectionUnavailableError } from './section-error';
import type { SolidTrunk } from './tree-colliders';

/** One surface of a prepared tile, as the installer would have given it to the physics world and the renderer. */
export interface WorkshopSurface { kind: string; mesh: SurfaceMesh; uvs: readonly number[]; anchor: Vec3; solid: boolean }
export interface WorkshopTile { surfaces: WorkshopSurface[]; trunks: SolidTrunk[] }

export type WorkshopRequest =
  | { type: 'open' }
  /** `load`: have the sections the tile is made from in memory. */
  | { type: 'load' | 'read' | 'prepare'; id: number; tileId: string }
  /** Where the car is, about once a second: the worker loads the sections ahead of it and drops those far behind. */
  | { type: 'near'; progressM: number; speedMps: number; keep: boolean }
  /** A tile the page prepared itself: the worker makes it too, for the ground of the tiles beside it. No answer. */
  | { type: 'stand'; id: number; tileId: string }
  /** Stop caring about a request: a tile it prepared, or is preparing, is let go. */
  | { type: 'release'; id: number };
export type WorkshopReply =
  | { type: 'ready' }
  | { type: 'broken'; message: string }
  /** Still at work on what was asked: a section is on its way. */
  | { type: 'busy' }
  /** The same, but nothing of the section has come for a while: its download is given up or repeated over there. */
  | { type: 'alive' }
  | { type: 'done'; id: number; tile: NationalTileData | WorkshopTile | null }
  | { type: 'failed'; id: number; name: string; message: string };

/** The part of Worker used here (tests join client and host directly). */
export interface WorkshopPort {
  postMessage(message: WorkshopRequest): void;
  onmessage: ((event: MessageEvent<WorkshopReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  terminate(): void;
}
interface Waiting { settle(reply: WorkshopReply | null): void; restart(): void }

/** A worker that has not answered a request, or said that it is loading, for this long is given up. */
const SILENT_MS = 30_000;
/** A worker that said this recently that it is busy is loading a section. */
const BUSY_MS = 10_000;

export class TileWorkshop {
  private state: 'opening' | 'ready' | 'broken' = 'opening';
  private readonly waiting = new Map<number, Waiting>();
  private nextId = 1;
  /** Tiles the page prepared itself, by the request that told the worker. */
  private readonly standing = new Map<string, number>();
  readonly counts = { read: 0, prepared: 0, here: 0 };
  private busyAtMs = -Infinity;
  constructor(private readonly port: WorkshopPort) {
    port.onmessage = event => {
      const reply = event.data;
      if (reply.type === 'busy' || reply.type === 'alive') {
        if (reply.type === 'busy') this.busyAtMs = performance.now();
        for (const entry of this.waiting.values()) entry.restart();
        return;
      }
      if (reply.type === 'ready') { if (this.state === 'opening') this.state = 'ready'; } else if (reply.type === 'broken') this.fail(reply.message);
      else this.waiting.get(reply.id)?.settle(reply);
    };
    port.onerror = event => { this.fail(event.message || 'The worker stopped'); };
    port.postMessage({ type: 'open' });
  }
  /** Null where workers are unavailable or the device has little memory to spare for a second copy of the road data. */
  static start(): TileWorkshop | null {
    const memoryGb = typeof navigator === 'undefined' ? undefined : (navigator as { deviceMemory?: number }).deviceMemory;
    if (typeof Worker === 'undefined' || (memoryGb !== undefined && memoryGb < 3)) return null;
    try {
      return new TileWorkshop(new Worker(new URL('./tile-workshop.worker.ts', import.meta.url), { type: 'module', name: 'road tiles' }) as unknown as WorkshopPort);
    } catch (error) { console.warn('Road tiles are prepared on the page: no worker', error); return null; }
  }
  get ready(): boolean { return this.state === 'ready'; }
  get diagnostics() { return { state: this.state, waiting: this.waiting.size, ...this.counts }; }

  /** Has the worker load the sections a tile is made from; false when the page has to do it. */
  async load(tileId: string, signal: AbortSignal): Promise<boolean> { return (await this.ask('load', tileId, signal))?.type === 'done'; }
  /** Tells the worker where the car is; false when the page has to look after the sections itself. */
  near(progressM: number, speedMps: number, keep: boolean): boolean {
    if (this.state !== 'ready') return false;
    this.port.postMessage({ type: 'near', progressM, speedMps, keep });
    return true;
  }
  /** Whether the worker is loading a section and getting on with it. */
  get arriving(): boolean { return this.state === 'ready' && performance.now() - this.busyAtMs < BUSY_MS; }
  /** The tile's checked data without its raw surfaces, or null to read it on the page. */
  async read(tileId: string, signal: AbortSignal): Promise<NationalTileData | null> {
    const reply = await this.ask('read', tileId, signal);
    if (reply?.type !== 'done') return null;
    this.counts.read++;
    return reply.tile as NationalTileData;
  }
  /** The tile's finished surfaces, or null to prepare it on the page. Call `release` once when the tile goes. */
  async prepare(tileId: string, signal: AbortSignal): Promise<(WorkshopTile & { release(): void }) | null> {
    const reply = await this.ask('prepare', tileId, signal).catch((error: unknown) => {
      if (signal.aborted) throw error;
      console.warn(`Tile ${tileId} could not be prepared in the worker; the page prepares it`, error);
      return null;
    });
    if (reply?.type !== 'done') { this.counts.here++; return null; }
    this.counts.prepared++;
    const { id } = reply;
    return { ...(reply.tile as WorkshopTile), release: () => { if (this.state === 'ready') this.port.postMessage({ type: 'release', id }); } };
  }
  /** The page prepared this tile itself. Its ground is a neighbour the worker's next tiles have to meet. */
  stand(tileId: string): void {
    if (this.state === 'broken' || this.standing.has(tileId)) return;
    const id = this.nextId++;
    this.standing.set(tileId, id);
    this.port.postMessage({ type: 'stand', id, tileId });
  }
  /** A tile given to `stand` has gone. */
  leave(tileId: string): void {
    const id = this.standing.get(tileId);
    if (id === undefined) return;
    this.standing.delete(tileId);
    if (this.state !== 'broken') this.port.postMessage({ type: 'release', id });
  }
  private ask(type: 'load' | 'read' | 'prepare', tileId: string, signal: AbortSignal): Promise<WorkshopReply | null> {
    if (signal.aborted) return Promise.reject(new DOMException('Tile preparation cancelled', 'AbortError'));
    if (this.state !== 'ready') return Promise.resolve(null);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', cancel); this.waiting.delete(id); };
      const cancel = () => {
        finish();
        this.port.postMessage({ type: 'release', id });
        reject(new DOMException('Tile preparation cancelled', 'AbortError'));
      };
      const watch = () => setTimeout(() => { this.fail(`no answer for ${SILENT_MS / 1000} s`); }, SILENT_MS);
      let timer = watch();
      signal.addEventListener('abort', cancel, { once: true });
      this.waiting.set(id, { restart: () => { clearTimeout(timer); timer = watch(); }, settle: reply => {
        finish();
        if (reply?.type === 'failed') {
          // Keep the kind of failure: the coordinator repeats a download that failed for a passing reason.
          reject(reply.name === 'TypeError' ? new TypeError(reply.message) : reply.name === 'SectionUnavailableError' ? new SectionUnavailableError(reply.message) : reply.name === 'Error' ? new Error(reply.message) : new DOMException(reply.message, reply.name));
        } else resolve(reply);
      } });
      this.port.postMessage({ type, id, tileId });
    });
  }
  private fail(message: string): void {
    if (this.state === 'broken') return;
    this.state = 'broken';
    console.warn(`The road tile worker stopped (${message}); tiles are prepared on the page`);
    this.port.terminate();
    for (const entry of [...this.waiting.values()]) entry.settle(null);
  }
  dispose(): void {
    if (this.state === 'broken') return;
    this.state = 'broken';
    this.port.terminate();
    for (const entry of [...this.waiting.values()]) entry.settle(null);
  }
}
