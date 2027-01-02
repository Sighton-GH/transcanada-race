/**
 * The land from above as both maps draw it (docs/MINIMAP.md): first the picture of the whole road, then sharper squares as the
 * worker (src/app/satellite.worker.ts) has them ready. Drawing never waits: what is not there yet shows one level coarser.
 */
import { MapPlane, type Box } from './minimap-data';
import { OVERVIEW, levelFor, tileBox, tileKey, tilesIn, type LonLatBox, type SatelliteTile } from './satellite-grid';

/** Without a square: the whole road, `width` pixels across. */
export const LAND_ATTRIBUTION = 'Land from above on both maps: © OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0. Heights: contains information licensed under the Open Government Licence – Canada (Canadian Digital Elevation Model, Natural Resources Canada); USGS 3DEP and SRTM (NASA), public domain.';
export interface SatelliteRequest { readonly id: number; readonly tile: SatelliteTile | null; readonly width: number }
export interface SatelliteAnswer { readonly id: number; readonly picture: ImageBitmap | null }
/** What the layer needs of a worker. */
export interface SatelliteWorker { onmessage: ((event: MessageEvent<SatelliteAnswer>) => void) | null; onerror: ((event: ErrorEvent) => void) | null; postMessage(message: SatelliteRequest): void; terminate(): void }

/** Asked for at a time: the next is already on its way while one is painted, and a map that moved on drops the rest. */
const AHEAD = 2;
/** A square that could not be had is asked for again after this. */
const RETRY_MS = 20_000;
/** A worker that cannot answer even one square never gets to occupy both slots forever. */
const REQUEST_TIMEOUT_MS = 30_000;
/** The coarser levels that stand under the one wanted until it is there. */
const UNDER = 2;

const startWorker = (): SatelliteWorker | null => typeof Worker === 'undefined' ? null : new Worker(new URL('../app/satellite.worker.ts', import.meta.url), { type: 'module', name: 'map' });

export class SatelliteMap {
  private worker: SatelliteWorker | null = null; private started = false; private disposed = false; private next = 1;
  private workerRetryAt: number | null = null; private retryAt = Infinity; private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly pictures = new Map<string, ImageBitmap>(); private readonly failed = new Map<string, number>(); private readonly asked = new Map<number, { key: string; timer: ReturnType<typeof setTimeout> }>();
  private wanted: SatelliteTile[] = []; private view = new Set<string>(); private overview: ImageBitmap | null = null;
  /** Called when a new picture is there. */
  changed: (() => void) | null = null;
  /** `overviewPx`: pixels across the whole road's picture; a small map takes a small one. `kept`: squares in memory, a quarter of a megabyte each, more only where one view needs more. */
  constructor(private readonly overviewPx: number, private readonly kept: number, private readonly make: () => SatelliteWorker | null = startWorker, private readonly now: () => number = () => performance.now()) {}
  /** True once there is land to draw. */
  get ready(): boolean { return this.overview !== null; }
  get held(): number { return this.pictures.size; }
  /** The fast path: the existing overview alone covers every point of this view. */
  coversOverview(box: LonLatBox): boolean { return !this.disposed && !!this.overview && box.west >= OVERVIEW.west && box.east <= OVERVIEW.east && box.south >= OVERVIEW.south && box.north <= OVERVIEW.north; }

  private redrawAt(at: number): void {
    if (this.disposed || this.retryAt <= at) return;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryAt = at;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null; this.retryAt = Infinity;
      if (!this.disposed) this.changed?.();
    }, Math.max(1, Math.ceil(at - this.now())));
  }
  private start(): void {
    const retrying = this.workerRetryAt !== null; this.started = true; this.workerRetryAt = null;
    let worker: SatelliteWorker | null;
    try { worker = this.make(); } catch { worker = null; this.workerRetryAt = this.now() + RETRY_MS; }
    if (!worker) { if (retrying || this.workerRetryAt !== null) { this.workerRetryAt = this.now() + RETRY_MS; this.redrawAt(this.workerRetryAt); } return; }
    this.worker = worker;
    worker.onmessage = ({ data }) => { if (this.worker !== worker || this.disposed) { data.picture?.close(); return; } this.take(data); };
    worker.onerror = () => this.retire(worker);
  }
  private clearAsked(): void { for (const { timer } of this.asked.values()) clearTimeout(timer); this.asked.clear(); }
  private retire(worker: SatelliteWorker): void {
    if (this.worker !== worker) return;
    this.worker = null; this.clearAsked();
    try { worker.terminate(); } catch { /* The browser has already lost it. */ }
    if (!this.disposed) { this.workerRetryAt = this.now() + RETRY_MS; this.redrawAt(this.workerRetryAt); }
  }
  private eligible(key: string): boolean {
    const failedAt = this.failed.get(key);
    if (failedAt === undefined) return true;
    if (this.now() >= failedAt + RETRY_MS) { this.failed.delete(key); return true; }
    this.redrawAt(failedAt + RETRY_MS); return false;
  }
  /** Cool down the present view and a bounded recent history, not every square visited since opening the map. */
  private trimFailures(): void {
    const now = this.now(); let outside = 0;
    for (const [key, at] of this.failed) {
      if (now >= at + RETRY_MS) this.failed.delete(key);
      else if (key !== 'overview' && !this.view.has(key)) outside++;
    }
    for (const key of this.failed.keys()) {
      if (outside <= this.kept) break;
      if (key === 'overview' || this.view.has(key)) continue;
      this.failed.delete(key); outside--;
    }
  }
  private ask(key: string, tile: SatelliteTile | null): void {
    const worker = this.worker; if (!worker) return;
    const id = this.next++, timer = setTimeout(() => { if (this.asked.has(id)) this.retire(worker); }, REQUEST_TIMEOUT_MS);
    this.asked.set(id, { key, timer });
    try { worker.postMessage({ id, tile, width: this.overviewPx }); } catch { this.retire(worker); }
  }
  private take({ id, picture }: SatelliteAnswer): void {
    const request = this.asked.get(id); if (!request || !this.worker) { picture?.close(); return; }
    const { key, timer } = request; clearTimeout(timer); this.asked.delete(id);
    if (!picture) { const at = this.now(); this.failed.set(key, at); this.trimFailures(); if (key === 'overview' || this.view.has(key)) this.redrawAt(at + RETRY_MS); }
    else if (key === 'overview') { this.overview?.close(); this.overview = picture; this.failed.delete(key); }
    else { this.pictures.get(key)?.close(); this.pictures.set(key, picture); this.failed.delete(key); this.trim(); }
    this.pump(); if (picture) this.changed?.();
  }
  /** A square of the view that was drawn last stays, however many those are: one thrown out would be painted again at once, and push out the next. */
  private trim(): void { for (const [key, picture] of this.pictures) { if (this.pictures.size <= this.kept) break; if (this.view.has(key)) continue; picture.close(); this.pictures.delete(key); } }
  private pump(): void {
    if (!this.worker) return; const on = new Set([...this.asked.values()].map(request => request.key));
    if (!this.overview && !on.has('overview') && this.asked.size < AHEAD && this.eligible('overview')) this.ask('overview', null);
    while (this.worker && this.asked.size < AHEAD && this.wanted.length) {
      const tile = this.wanted.shift()!, key = tileKey(tile);
      if (!on.has(key) && !this.pictures.has(key) && this.eligible(key)) { on.add(key); this.ask(key, tile); }
    }
  }
  /** Looked at again: the least lately seen go first. */
  private picture(key: string): ImageBitmap | undefined { const found = this.pictures.get(key); if (found) { this.pictures.delete(key); this.pictures.set(key, found); } return found; }

  /**
   * Draws the land in a box of the plane. The context stands in the plane's own metres, north up (y grows northward).
   * `metresAPixel`: metres to a pixel of the canvas's own. Returns only rectangles actually painted, in plane coordinates.
   */
  draw(ctx: CanvasRenderingContext2D, plane: MapPlane, box: LonLatBox, metresAPixel: number): Box[] {
    if (this.disposed) return [];
    if (!this.started || this.workerRetryAt !== null && this.now() >= this.workerRetryAt) this.start();
    // A failed square's earlier redraw may have consumed the timer before a replacement worker is due.
    if (!this.worker && this.workerRetryAt !== null) this.redrawAt(this.workerRetryAt);
    if (!this.worker && !this.overview && !this.pictures.size) return [];
    const covered: Box[] = [];
    const place = (picture: ImageBitmap, b: LonLatBox, over: number) => {
      const x = plane.x(b.west), y = plane.y(b.north), w = plane.x(b.east) - x, h = y - plane.y(b.south);
      // The pictures have their north edge on top, the plane its larger y; half a pixel over the edge hides the joins.
      ctx.save(); ctx.translate(x, y); ctx.scale(1, -1); ctx.drawImage(picture, -over, -over, w + 2 * over, h + 2 * over); ctx.restore();
      covered.push([x - over, plane.y(b.south) - over, plane.x(b.east) + over, y + over]);
    };
    if (this.overview) place(this.overview, OVERVIEW, 0);
    const level = levelFor(metresAPixel), overviewM = (OVERVIEW.east - OVERVIEW.west) * 71_000 / this.overviewPx, wanted: SatelliteTile[] = [], view = new Set<string>(), over = metresAPixel * .5;
    if (metresAPixel < overviewM * .8) for (let at = Math.max(0, level - UNDER); at <= level; at++) {
      const tiles = tilesIn(box, at);
      for (const tile of tiles) {
        const key = tileKey(tile), picture = this.picture(key); if (picture) { view.add(key); place(picture, tileBox(tile), over); continue; }
        // The level that is wanted, and under it only the widest step: two levels up it takes a sixteenth of the squares.
        if (at === level - 1 && level >= UNDER) continue;
        view.add(key); if (this.eligible(key)) wanted.push(tile);
      }
    }
    this.wanted = wanted; this.view = view; this.trim(); this.trimFailures(); this.pump(); return covered;
  }
  dispose(): void {
    if (this.disposed) return; this.disposed = true;
    if (this.worker) this.retire(this.worker); this.clearAsked();
    if (this.retryTimer !== null) clearTimeout(this.retryTimer); this.retryTimer = null; this.retryAt = Infinity;
    this.wanted = []; this.view.clear(); this.failed.clear(); this.changed = null;
    for (const picture of this.pictures.values()) picture.close(); this.pictures.clear(); this.overview?.close(); this.overview = null;
  }
}
