/**
 * The land from above as both maps draw it (docs/MINIMAP.md): first the picture of the whole road, then sharper squares as the
 * worker (src/app/satellite.worker.ts) has them ready. Drawing never waits: what is not there yet shows one level coarser.
 */
import { MapPlane } from './minimap-data';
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
/** The coarser levels that stand under the one wanted until it is there. */
const UNDER = 2;

const startWorker = (): SatelliteWorker | null => { try { return typeof Worker === 'undefined' ? null : new Worker(new URL('../app/satellite.worker.ts', import.meta.url), { type: 'module', name: 'map' }); } catch { return null; } };

export class SatelliteMap {
  private worker: SatelliteWorker | null = null; private started = false; private next = 1;
  private readonly pictures = new Map<string, ImageBitmap>(); private readonly failed = new Map<string, number>(); private readonly asked = new Map<number, string>();
  private wanted: SatelliteTile[] = []; private view = new Set<string>(); private overview: ImageBitmap | null = null;
  /** Called when a new picture is there. */
  changed: (() => void) | null = null;
  /** `overviewPx`: pixels across the whole road's picture; a small map takes a small one. `kept`: squares in memory, a quarter of a megabyte each, more only where one view needs more. */
  constructor(private readonly overviewPx: number, private readonly kept: number, private readonly make: () => SatelliteWorker | null = startWorker, private readonly now: () => number = () => performance.now()) {}
  /** True once there is land to draw. */
  get ready(): boolean { return this.overview !== null; }
  get held(): number { return this.pictures.size; }

  private start(): void {
    this.started = true; const worker = this.worker = this.make(); if (!worker) return;
    worker.onmessage = ({ data }) => this.take(data); worker.onerror = () => { this.worker?.terminate(); this.worker = null; this.asked.clear(); };
    this.ask('overview', null);
  }
  private ask(key: string, tile: SatelliteTile | null): void { const id = this.next++; this.asked.set(id, key); this.worker?.postMessage({ id, tile, width: this.overviewPx }); }
  private take({ id, picture }: SatelliteAnswer): void {
    const key = this.asked.get(id); this.asked.delete(id); if (key === undefined || !this.worker) { picture?.close(); return; }
    if (!picture) this.failed.set(key, this.now()); else if (key === 'overview') this.overview = picture;
    else { this.pictures.set(key, picture); this.failed.delete(key); this.trim(); }
    this.pump(); if (picture) this.changed?.();
  }
  /** A square of the view that was drawn last stays, however many those are: one thrown out would be painted again at once, and push out the next. */
  private trim(): void { for (const [key, picture] of this.pictures) { if (this.pictures.size <= this.kept) break; if (this.view.has(key)) continue; picture.close(); this.pictures.delete(key); } }
  private pump(): void {
    if (!this.worker) return; const on = new Set(this.asked.values());
    while (this.asked.size < AHEAD && this.wanted.length) { const tile = this.wanted.shift()!, key = tileKey(tile); if (!on.has(key) && !this.pictures.has(key)) { on.add(key); this.ask(key, tile); } }
  }
  /** Looked at again: the least lately seen go first. */
  private picture(key: string): ImageBitmap | undefined { const found = this.pictures.get(key); if (found) { this.pictures.delete(key); this.pictures.set(key, found); } return found; }

  /**
   * Draws the land in a box of the plane. The context stands in the plane's own metres, north up (y grows northward).
   * `metresAPixel`: metres to a pixel of the canvas's own.
   */
  draw(ctx: CanvasRenderingContext2D, plane: MapPlane, box: LonLatBox, metresAPixel: number): void {
    if (!this.started) this.start(); if (!this.worker && !this.overview) return;
    const place = (picture: ImageBitmap, b: LonLatBox, over: number) => {
      const x = plane.x(b.west), y = plane.y(b.north), w = plane.x(b.east) - x, h = y - plane.y(b.south);
      // The pictures have their north edge on top, the plane its larger y; half a pixel over the edge hides the joins.
      ctx.save(); ctx.translate(x, y); ctx.scale(1, -1); ctx.drawImage(picture, -over, -over, w + 2 * over, h + 2 * over); ctx.restore();
    };
    if (this.overview) place(this.overview, OVERVIEW, 0);
    const level = levelFor(metresAPixel), overviewM = (OVERVIEW.east - OVERVIEW.west) * 71_000 / this.overviewPx, wanted: SatelliteTile[] = [], view = new Set<string>(), over = metresAPixel * .5;
    if (metresAPixel < overviewM * .8) for (let at = Math.max(0, level - UNDER); at <= level; at++) {
      const tiles = tilesIn(box, at);
      for (const tile of tiles) {
        const key = tileKey(tile), picture = this.picture(key); if (picture) { view.add(key); place(picture, tileBox(tile), over); continue; }
        // The level that is wanted, and under it only the widest step: two levels up it takes a sixteenth of the squares.
        if (at === level - 1 && level >= UNDER) continue;
        const failedAt = this.failed.get(key); if (failedAt === undefined || this.now() - failedAt > RETRY_MS) { view.add(key); wanted.push(tile); }
      }
    }
    this.wanted = wanted; this.view = view; this.pump();
  }
  dispose(): void { this.worker?.terminate(); this.worker = null; this.started = true; this.asked.clear(); this.wanted = []; this.changed = null; for (const picture of this.pictures.values()) picture.close(); this.pictures.clear(); this.overview?.close(); this.overview = null; }
}
