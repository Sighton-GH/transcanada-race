/**
 * The map to pick a place from (Freeplay's jump, src/race/jump.ts): the whole stage road on a canvas that can be dragged and
 * zoomed, drawn by the corner map's own code. The same choice can be made with the slider along the road and the town
 * buttons beside it, so a keyboard, a controller and a screen reader reach every place as well.
 */
import { Minimap, type MapView, type MinimapRoutePoint } from './minimap';
import type { MinimapData } from './minimap-data';

export interface HighwayMapPlace { name: string; atM: number }
export interface HighwayMapOptions {
  relief?:MapView['relief'];
  points: readonly MinimapRoutePoint[]; finishM: number; carM: number; carHeading: number;
  /** The last place that can be picked. */
  lastM: number;
  places: readonly HighwayMapPlace[]; data: MinimapData | null;
  /** The player picked a place on the canvas. */
  picked(atM: number): void;
  /** For tests without a browser. */
  path?: () => Path2D;
}
/** Metres from the middle to the nearer edge: near enough for one bend of the road. */
const NEAREST_M = 900;
/** A finger or the mouse that moved less than this pressed on the map; more dragged it. */
const PRESS_PX = 7;
const ZOOM_STEP = 1.8;

export class HighwayMap {
  private readonly map: Minimap; private readonly abort = new AbortController(); private readonly pointers = new Map<string, { x: number; y: number }>();
  private readonly view: MapView; private readonly observer: ResizeObserver | null = null;
  private atM: number; private dragged = false; private frame = 0; private shown = true; private width = 0; private height = 0;
  constructor(private readonly canvas: HTMLCanvasElement, private readonly options: HighwayMapOptions) {
    this.map = new Minimap(canvas, options.path ? { path: options.path } : {}); if (options.data) this.map.setData(options.data); this.map.setRoute(options.points, options.finishM);
    this.atM = options.carM; this.view = { relief:options.relief,x: 0, y: 0, radiusM: 1, lettering: 1, places: [] };
    const signal = this.abort.signal, at = (e: PointerEvent | WheelEvent) => { const box = canvas.getBoundingClientRect(); return { x: e.clientX - box.left, y: e.clientY - box.top }; };
    canvas.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!this.pointers.size) this.dragged = false; this.pointers.set(String(e.pointerId), at(e)); if (this.pointers.size > 1) this.dragged = true;
      canvas.setPointerCapture?.(e.pointerId); this.start = at(e);
    }, { signal });
    canvas.addEventListener('pointermove', e => {
      const was = this.pointers.get(String(e.pointerId)); if (!was) return; const now = at(e);
      if (!this.dragged && Math.hypot(now.x - this.start.x, now.y - this.start.y) < PRESS_PX) return;
      this.dragged = true;
      const other = [...this.pointers].find(([id]) => id !== String(e.pointerId))?.[1];
      if (other) this.zoom(Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y)), (now.x + other.x) / 2, (now.y + other.y) / 2);
      // With two fingers each moves the map by half, so the middle between them stays under them.
      this.pan((now.x - was.x) / (other ? 2 : 1), (now.y - was.y) / (other ? 2 : 1)); this.pointers.set(String(e.pointerId), now);
    }, { signal });
    const up = (e: PointerEvent) => { if (!this.pointers.delete(String(e.pointerId)) || this.dragged || e.type === 'pointercancel') return; const p = at(e); this.press(p.x, p.y); };
    canvas.addEventListener('pointerup', up, { signal }); canvas.addEventListener('pointercancel', up, { signal });
    canvas.addEventListener('wheel', e => { e.preventDefault(); const p = at(e); this.zoom(Math.exp(-Math.max(-240, Math.min(240, e.deltaY * (e.deltaMode ? 30 : 1))) * .0025), p.x, p.y); }, { signal, passive: false });
    if (typeof ResizeObserver !== 'undefined') { this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(canvas); }
    this.resize();
  }
  private start = { x: 0, y: 0 };
  /** The place that is picked, metres along the road. */
  get placeM(): number { return this.atM; }
  setData(data: MinimapData): void { this.map.setData(data); this.namePlaces(); this.wholeRoad(); }
  private namePlaces(): void { this.view.places = this.options.places.flatMap(place => { const at = this.map.routeAt(place.atM); return at ? [{ name: place.name, x: at.x, y: at.y }] : []; }); }
  private resize(): void {
    if (!this.shown) return;
    const box = this.canvas.getBoundingClientRect(), first = !this.width; if (!(box.width > 10 && box.height > 10)) return;
    const whole = first || this.view.radiusM >= this.widest() * .98; this.width = box.width; this.height = box.height;
    const dpr = Math.min(2, window.devicePixelRatio || 1); this.canvas.width = Math.round(box.width * dpr); this.canvas.height = Math.round(box.height * dpr);
    // The page's own letters, which grow with the screen and the text size setting.
    this.view.lettering = Math.max(1.1, parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 * (box.width < 520 ? 1.2 : 1.5)) || 1.5;
    if (first) this.namePlaces(); if (whole) this.wholeRoad(); else this.redraw();
  }
  /** The radius that shows the whole road, with room for the names at its ends. */
  private widest(): number {
    const box = this.map.routeBox; if (!box || !this.width) return NEAREST_M;
    const { north, east } = this.map.scaleOf({ ...this.view, y: (box[1] + box[3]) / 2, radiusM: 1 }, this.width, this.height), pad = 34 * this.view.lettering;
    // Pixels at a radius of one metre, over the pixels there are.
    return Math.max((box[2] - box[0]) * east / Math.max(40, this.width - 2 * pad), (box[3] - box[1]) * north / Math.max(40, this.height - 2 * pad), 1);
  }
  wholeRoad(): void {
    const box = this.map.routeBox; if (!box) return;
    this.view.x = (box[0] + box[2]) / 2; this.view.y = (box[1] + box[3]) / 2; this.view.radiusM = this.widest(); this.redraw();
  }
  /** Closer by `factor`, about a point of the canvas (the picked place, if it is in view, when none is given). */
  zoom(factor: number, x?: number, y?: number): void {
    if (!(factor > 0) || !Number.isFinite(factor)) return;
    if (x === undefined || y === undefined) { const pin = this.map.routeAt(this.atM), at = pin && this.toCanvas(pin.x, pin.y), inside = at && at.x >= 0 && at.x <= this.width && at.y >= 0 && at.y <= this.height; x = inside ? at.x : this.width / 2; y = inside ? at.y : this.height / 2; }
    const before = this.toPlane(x, y), widest = this.widest(); this.view.radiusM = Math.max(NEAREST_M, Math.min(widest, this.view.radiusM / factor));
    if (this.view.radiusM === widest) { this.wholeRoad(); return; }
    const after = this.toPlane(x, y); this.view.x += before.x - after.x; this.view.y += before.y - after.y; this.keepInReach(); this.redraw();
  }
  step(direction: 1 | -1): void { this.zoom(direction > 0 ? ZOOM_STEP : 1 / ZOOM_STEP); }
  private pan(dx: number, dy: number): void {
    const { north, east } = this.map.scaleOf(this.view, this.width, this.height); this.view.x -= dx / east; this.view.y += dy / north; this.keepInReach(); this.redraw();
  }
  /** The road never leaves the map altogether. */
  private keepInReach(): void { const b = this.map.routeBox; if (!b) return; this.view.x = Math.max(b[0], Math.min(b[2], this.view.x)); this.view.y = Math.max(b[1], Math.min(b[3], this.view.y)); }
  /** Picks a place from outside (the slider, a town); the map follows when it is not in view. */
  pick(atM: number): void {
    this.atM = Math.max(0, Math.min(this.options.lastM, atM)); const pin = this.map.routeAt(this.atM);
    if (pin && this.width) { const at = this.toCanvas(pin.x, pin.y), m = 30; if (at.x < m || at.y < m || at.x > this.width - m || at.y > this.height - m) { this.view.x = pin.x; this.view.y = pin.y; } }
    this.redraw();
  }
  /** A press on the map picks the nearest point of the road, wherever it is: a thumb need not hit a line. */
  press(x: number, y: number): void {
    const p = this.toPlane(x, y), road = this.map.nearestOnRoute(p.x, p.y); if (!road) return;
    this.pick(road.chainageM); this.options.picked(this.atM);
  }
  private toCanvas(x: number, y: number): { x: number; y: number } { const { north, east } = this.map.scaleOf(this.view, this.width, this.height); return { x: this.width / 2 + (x - this.view.x) * east, y: this.height / 2 - (y - this.view.y) * north }; }
  private toPlane(x: number, y: number): { x: number; y: number } { const { north, east } = this.map.scaleOf(this.view, this.width, this.height); return { x: this.view.x + (x - this.width / 2) / east, y: this.view.y - (y - this.height / 2) / north }; }
  private redraw(): void { if (!this.frame && this.shown) this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); }); }
  draw(): void {
    if (!this.shown || !this.width) return;
    const car = this.options.points, i = Math.max(0, car.findIndex(p => p.chainage >= this.options.carM)), here = car[i] ?? car[0]; if (!here) return;
    const dpr = this.canvas.width / this.width;
    const pin = this.map.routeAt(this.atM);
    if (pin) this.view.pin = this.toCanvas(pin.x, pin.y); else delete this.view.pin;
    this.map.draw({ lon: here.lon, lat: here.lat, heading: this.options.carHeading, speedMps: 0, progressM: 0, markers: [], zoom: 'stage', dt: 0, view: this.view }, dpr);
    const ctx = this.canvas.getContext('2d'); if (!ctx || !this.view.pin) return;
    // The pin stands on the picked place, large enough to find at a glance.
    const { x, y } = this.view.pin, k = this.view.lettering;
    ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.translate(x, y); ctx.scale(k, k);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(-3, -7, -9, -10, -9, -17); ctx.arc(0, -17, 9, Math.PI, 0); ctx.bezierCurveTo(9, -10, 3, -7, 0, 0); ctx.closePath();
    ctx.fillStyle = '#ff5a48'; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = '#0c0f11'; ctx.stroke(); ctx.beginPath(); ctx.arc(0, -17, 3.4, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore();
  }
  dispose(): void { this.shown = false; this.abort.abort(); this.observer?.disconnect(); cancelAnimationFrame(this.frame); }
}
