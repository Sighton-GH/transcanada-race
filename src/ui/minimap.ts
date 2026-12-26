/**
 * The HUD's corner map (docs/MINIMAP.md). Draws roads, municipal areas and place names
 * (src/ui/minimap-data.ts), the race road with the part already driven dimmed, the finish,
 * rivals and police, and the player's car as an arrow. "Near" follows the car heading-up and
 * zooms out with speed; "area" and "stage" are north-up views of about 25 km and the whole
 * stage. Works before the map data has loaded (race road, markers and car only).
 *
 * The stage crosses the country, so there are two layers, each with a plane of its own: the region
 * around the car (setData, exchanged as the car goes on; src/ui/minimap-regions.ts) and the whole
 * route in outline (setOverview). What a frame draws depends on the view, not on the road's length.
 */
import { MapPlane, ROAD_CLASSES, type Box, type MapArea, type MinimapData } from './minimap-data';

export type MinimapZoom = 'near' | 'area' | 'stage';
export const MINIMAP_ZOOMS: readonly MinimapZoom[] = ['near', 'area', 'stage'];
export interface MinimapMarker { lon: number; lat: number; kind: 'rival' | 'police'; colour?: string }
export interface MinimapRoutePoint { lon: number; lat: number; chainage: number }
export interface MinimapFrame {
  lon: number; lat: number;
  /** Car heading, radians clockwise from north. */
  heading: number;
  speedMps: number;
  /** Race progress along the stage road (chainage, metres). */
  progressM: number;
  markers: readonly MinimapMarker[];
  zoom: MinimapZoom;
  /** Seconds since the last frame, for smoothing the near zoom (0 snaps). */
  dt: number;
}
/** What draw() needs of a canvas; a browser canvas, or a test canvas. */
export interface MinimapCanvas { width: number; height: number; getContext(kind: '2d'): CanvasRenderingContext2D | null }

const COLOURS = {
  ground: '#0d262d', area: '#173b42', current: '#1f4c54', boundary: '#6f9799', label: '#e9f0ea', minorLabel: '#b8cbc7', halo: '#071a20',
  road: ['#335860', '#436a70', '#5f8386', '#8ea7a2', '#c7d4cc', '#dfe7de'],
  route: '#ddc5a1', driven: '#ddc5a166', casing: '#081c22', police: ['#4d8df5', '#f0525a'], player: '#ddc5a1',
};
/** Screen widths (CSS px) per road class: street → freeway. */
const ROAD_WIDTH = [0.8, 1.1, 1.4, 1.3, 2.1, 2.5];
const ROUTE_CHUNK = 160;
/** The race road is drawn from points about this far apart, and in the whole-stage view from this many. */
const ROUTE_STEP_M = 240, OVERVIEW_POINTS = 2000;
/** Smallest class drawn per zoom (streets near, arterials for area, highways for stage). */
const MIN_CLASS: Record<MinimapZoom, number> = { near: 0, area: 2, stage: 4 };

export function nearViewRadiusM(speedMps: number): number { return Math.min(4500, 1400 + 30 * Math.max(0, Math.abs(speedMps))); }
const AREA_RADIUS_M = 12_500;

interface RouteChunk { from: number; to: number; xy: Float32Array; startM: number; endM: number; box: Box }
interface RouteLine { id: string; chunks: RouteChunk[]; points: Float32Array; chainage: Float64Array; box: Box; finish: [number, number] | null }
interface Layer { data: MinimapData | null; plane: MapPlane; route: RouteLine | null }

export class Minimap {
  private readonly region: Layer = { data: null, plane: new MapPlane(-118.725, 50.45), route: null };
  private overview: Layer | null = null;
  private paths = new Map<string, Path2D>();
  private radius = 0;
  private readonly makePath: () => Path2D;
  constructor(private readonly canvas: MinimapCanvas, options: { path?: () => Path2D } = {}) {
    this.makePath = options.path ?? (() => new Path2D());
  }
  get loaded(): boolean { return this.region.data !== null; }
  get mapData(): MinimapData | null { return this.region.data; }
  /** The region around the car. */
  setData(data: MinimapData): void {
    const { plane } = this.region;
    this.region.data = data; this.paths.clear();
    if (data.plane.lon0 !== plane.lon0 || data.plane.lat0 !== plane.lat0) { this.region.plane = data.plane; if (this.roadPoints) this.region.route = this.roadLine('route', this.region.plane, this.roadPoints); }
  }
  /** The whole route in outline: with it, the stage view shows all of the road however long it is. */
  setOverview(data: MinimapData): void { this.overview = { data, plane: data.plane, route: this.outlineOn(data.plane) }; this.paths.clear(); }
  private roadPoints: readonly MinimapRoutePoint[] | null = null;
  private finishM: number | null = null;
  /** The stage road; `finishM` marks the finish line on it. Large roads are thinned to about 4000 points or one in ROUTE_STEP_M. */
  setRoute(points: readonly MinimapRoutePoint[] | { count: number; coordinate(i: number): MinimapRoutePoint }, finishM: number | null = null): void {
    this.finishM = finishM;
    // A baked road (src/world/road-line.ts) gives its stations one by one: only the kept ones are made.
    const count = 'count' in points ? points.count : points.length, at = 'count' in points ? (i: number) => points.coordinate(i) : (i: number) => points[i]!;
    const lengthM = count ? at(count - 1).chainage - at(0).chainage : 0;
    this.roadPoints = thinned(count, at, Math.max(4000, lengthM / ROUTE_STEP_M));
    this.region.route = this.roadLine('route', this.region.plane, this.roadPoints);
    if (this.overview) this.overview.route = this.outlineOn(this.overview.plane);
    this.paths.forEach((_, key) => { if (key.startsWith('route:') || key.startsWith('outline:')) this.paths.delete(key); });
  }
  private outlineOn(plane: MapPlane): RouteLine | null { return this.roadPoints ? this.roadLine('outline', plane, thinned(this.roadPoints.length, i => this.roadPoints![i]!, OVERVIEW_POINTS)) : null; }
  private roadLine(id: string, plane: MapPlane, kept: readonly MinimapRoutePoint[]): RouteLine {
    const finishM = this.finishM, xy = new Float32Array(kept.length * 2), chainage = new Float64Array(kept.length);
    kept.forEach((p, i) => { xy[i * 2] = plane.x(p.lon); xy[i * 2 + 1] = plane.y(p.lat); chainage[i] = p.chainage; });
    const chunks: RouteChunk[] = [];
    for (let from = 0; from < kept.length - 1; from += ROUTE_CHUNK) {
      const to = Math.min(kept.length - 1, from + ROUTE_CHUNK), part = xy.slice(from * 2, to * 2 + 2);
      chunks.push({ from, to, xy: part, startM: chainage[from]!, endM: chainage[to]!, box: boxOf(part) });
    }
    let finish: [number, number] | null = null;
    if (finishM !== null && kept.length > 1) {
      const i = Math.max(1, upperBound(chainage, finishM)), j = Math.min(i, kept.length - 1), a = j - 1, t = Math.max(0, Math.min(1, (finishM - chainage[a]!) / Math.max(1e-6, chainage[j]! - chainage[a]!)));
      finish = [xy[a * 2]! + (xy[j * 2]! - xy[a * 2]!) * t, xy[a * 2 + 1]! + (xy[j * 2 + 1]! - xy[a * 2 + 1]!) * t];
    }
    return { id, chunks, points: xy, chainage, box: boxOf(xy), finish };
  }
  /** The municipality at a position, if the data has loaded. */
  areaAt(lon: number, lat: number): MapArea | null { const { data, plane } = this.region; return data?.areaAt(plane.x(lon), plane.y(lat)) ?? null; }
  mapXY(lon: number, lat: number): [number, number] { const { plane } = this.region; return [plane.x(lon), plane.y(lat)]; }

  draw(frame: MinimapFrame, dpr = 1, currentArea: MapArea | null = null): void {
    const ctx = this.canvas.getContext('2d'); if (!ctx) return;
    const W = this.canvas.width / dpr, H = this.canvas.height / dpr; if (W < 10 || H < 10) return;
    const whole = frame.zoom === 'stage' ? this.overview : null, { data, plane, route } = whole ?? this.region;
    // Distances are true at the car; across the country, at the middle of the route.
    const px = plane.x(frame.lon), py = plane.y(frame.lat), kx = whole ? 1 : plane.eastScale(frame.lat);
    const headingUp = frame.zoom === 'near', rot = headingUp ? frame.heading : 0;
    // View radius (metres from the car to the nearer edge).
    const cx = W / 2, cy = headingUp ? H * 0.62 : H / 2;
    let radius = frame.zoom === 'near' ? nearViewRadiusM(frame.speedMps) : AREA_RADIUS_M, ox = px, oy = py;
    if (frame.zoom === 'stage' && route) {
      const b = route.box; ox = (b[0] + b[2]) / 2; oy = (b[1] + b[3]) / 2;
      radius = Math.max((b[2] - b[0]) * kx * H / W, b[3] - b[1]) / 2 * 1.25;
    }
    if (frame.zoom === 'near' && frame.dt > 0 && this.radius > 0) radius = this.radius + (radius - this.radius) * Math.min(1, frame.dt * 1.5);
    this.radius = frame.zoom === 'near' ? radius : 0;
    const s = Math.min(W, H) / 2 / radius, c = Math.cos(rot), sn = Math.sin(rot);
    // screen = (cx, cy) + s * R(rot) * (kx * (x - ox), y - oy), screen y down.
    const a = s * c * kx, b = -s * sn * kx, cc = -s * sn, d = -s * c, e = cx - a * ox - cc * oy, f = cy - b * ox - d * oy;
    const toScreen = (x: number, y: number): [number, number] => [a * x + cc * y + e, b * x + d * y + f];
    const reach = Math.hypot(W, H) / s / Math.min(1, kx);
    const view: Box = [ox - reach, oy - reach, ox + reach, oy + reach];

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    ctx.save(); roundRect(ctx, 0, 0, W, H, 4); ctx.clip();
    ctx.fillStyle = COLOURS.ground; ctx.fillRect(0, 0, W, H);
    const world = () => ctx.setTransform(dpr * a, dpr * b, dpr * cc, dpr * d, dpr * e, dpr * f);
    if (data) {
      world();
      for (const area of data.areas) {
        if (!overlapsBox(area.box, view)) continue;
        ctx.fillStyle = area === currentArea ? COLOURS.current : COLOURS.area; ctx.fill(this.areaPath(area), 'evenodd');
      }
      ctx.lineWidth = 1 / s; ctx.strokeStyle = COLOURS.boundary; ctx.globalAlpha = frame.zoom === 'near' ? .35 : .55; ctx.setLineDash([4 / s, 3 / s]);
      for (const area of data.areas) if (overlapsBox(area.box, view)) ctx.stroke(this.areaPath(area));
      ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const cells = data.cellsIn(view);
      for (let cls = MIN_CLASS[frame.zoom]; cls < ROAD_CLASSES.length; cls++) {
        ctx.strokeStyle = COLOURS.road[cls]!; ctx.lineWidth = ROAD_WIDTH[cls]! / s;
        for (const cell of cells) if (cell.byClass[cls]!.length) ctx.stroke(this.roadPath(cell.byClass[cls]!, cls));
      }
    }
    // The stage road: casing, the part driven dimmed, the rest bright.
    if (route && route.chunks.length) {
      world(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const visible = route.chunks.filter(chunk => overlapsBox(chunk.box, view));
      ctx.strokeStyle = COLOURS.casing; ctx.lineWidth = 5.5 / s; for (const chunk of visible) ctx.stroke(this.chunkPath(route, chunk));
      for (const chunk of visible) {
        if (chunk.endM <= frame.progressM) { ctx.strokeStyle = COLOURS.driven; ctx.lineWidth = 3 / s; ctx.stroke(this.chunkPath(route, chunk)); }
        else if (chunk.startM >= frame.progressM) { ctx.strokeStyle = COLOURS.route; ctx.lineWidth = 3.4 / s; ctx.stroke(this.chunkPath(route, chunk)); }
        else this.splitChunk(ctx, route, chunk, frame.progressM, s);
      }
      if (route.finish) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); const [fx, fy] = toScreen(...route.finish);
        if (fx > -10 && fx < W + 10 && fy > -10 && fy < H + 10) chequer(ctx, fx, fy);
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (data) this.drawLabels(ctx, data, view, toScreen, W, H, frame.zoom, currentArea, whole !== null);
    // Rivals and police.
    for (const m of frame.markers) {
      const [mx, my] = toScreen(plane.x(m.lon), plane.y(m.lat));
      if (mx < -6 || mx > W + 6 || my < -6 || my > H + 6) continue;
      ctx.beginPath(); ctx.arc(mx, my, m.kind === 'police' ? 3.6 : 3, 0, Math.PI * 2);
      ctx.fillStyle = m.kind === 'police' ? COLOURS.police[Math.floor(Date.now() / 300) % 2]! : m.colour ?? '#f2f2ee'; ctx.fill();
      ctx.lineWidth = 1.2; ctx.strokeStyle = COLOURS.casing; ctx.stroke();
    }
    // The player's car: an arrow along its heading.
    const [carX, carY] = toScreen(px, py), arrow = frame.heading - rot;
    ctx.save(); ctx.translate(carX, carY); ctx.rotate(arrow);
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6); ctx.closePath();
    ctx.fillStyle = COLOURS.player; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = COLOURS.casing; ctx.stroke(); ctx.restore();
    this.drawFurniture(ctx, W, H, s, kx, rot, frame.zoom, currentArea);
    ctx.restore();
  }

  private drawLabels(ctx: CanvasRenderingContext2D, data: MinimapData, view: Box, toScreen: (x: number, y: number) => [number, number], W: number, H: number, zoom: MinimapZoom, current: MapArea | null, whole: boolean) {
    type Label = { text: string; x: number; y: number; rank: number; major: boolean };
    const labels: Label[] = [];
    for (const area of data.areas) {
      if (!overlapsBox(area.box, view)) continue;
      const big = area.kind === 'City' || area.areaKm2 > 40, rank = (area === current ? 0 : big ? 1 : 2) + (area.kind === 'Village' ? 1 : 0);
      if (zoom === 'stage' && rank > 1) continue;
      const [x, y] = toScreen(...area.label); labels.push({ text: area.name, x, y, rank, major: true });
    }
    for (const place of data.places) {
      if (zoom === 'stage' && !place.city || place.x < view[0] || place.x > view[2] || place.y < view[1] || place.y > view[3]) continue;
      const [x, y] = toScreen(place.x, place.y); labels.push({ text: place.name, x, y, rank: place.city ? 1 : 3, major: place.city });
    }
    labels.sort((m, n) => m.rank - n.rank);
    // Keep clear of the place badge (top left), the north pointer and the scale bar.
    const taken: Box[] = [[0, 0, current ? 90 : 0, 20], [W - 24, 0, W, 24], [0, H - 18, W, H]];
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (const label of labels) {
      ctx.font = label.major ? '600 8.5px Inter, "Liberation Sans", sans-serif' : '8px Inter, "Liberation Sans", sans-serif';
      const text = label.major ? label.text.toUpperCase() : label.text, w = ctx.measureText(text).width + 4, h = label.major ? 12 : 11;
      // Across the whole route a name stands beside its city, above or below the road, instead of on it.
      const x = whole ? Math.max(2 + w / 2, Math.min(W - 2 - w / 2, label.x)) : label.x;
      const y = (whole ? [label.y - 11, label.y + 11, label.y - 22, label.y + 22] : [label.y]).find(at => {
        const box: Box = [x - w / 2, at - h / 2, x + w / 2, at + h / 2];
        if (box[0] < 2 || box[2] > W - 2 || box[1] < 2 || box[3] > H - 2 || taken.some(t => overlapsBox(t, box))) return false;
        taken.push(box); return true;
      });
      if (y === undefined) continue;
      if (whole) { ctx.strokeStyle = ctx.fillStyle = COLOURS.label; ctx.lineWidth = .8; ctx.beginPath(); ctx.moveTo(label.x, label.y); ctx.lineTo(label.x, y + (y < label.y ? 5 : -5)); ctx.stroke(); ctx.beginPath(); ctx.arc(label.x, label.y, 1.7, 0, Math.PI * 2); ctx.fill(); }
      ctx.lineWidth = 2.6; ctx.strokeStyle = COLOURS.halo; ctx.strokeText(text, x, y);
      ctx.fillStyle = label.major ? COLOURS.label : COLOURS.minorLabel; ctx.fillText(text, x, y);
    }
  }

  private drawFurniture(ctx: CanvasRenderingContext2D, W: number, H: number, s: number, kx: number, rot: number, zoom: MinimapZoom, current: MapArea | null) {
    void kx;
    // North pointer.
    ctx.save(); ctx.translate(W - 12, 12); ctx.rotate(-rot);
    ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fillStyle = '#071a20cc'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(3, 0); ctx.lineTo(-3, 0); ctx.closePath(); ctx.fillStyle = '#f0525a'; ctx.fill();
    ctx.rotate(rot); ctx.fillStyle = '#e9f0ea'; ctx.font = '600 7px Inter, "Liberation Sans", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', 0, 3.5); ctx.restore();
    // Scale bar: the largest 1-2-5 distance that fits in a third of the width.
    const metres = niceDistance(W / 3 / s), bar = metres * s;
    ctx.fillStyle = '#071a20b3'; ctx.fillRect(4, H - 15, bar + 8, 11);
    ctx.strokeStyle = '#e9f0ea'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(8, H - 8); ctx.lineTo(8, H - 6); ctx.lineTo(8 + bar, H - 6); ctx.lineTo(8 + bar, H - 8); ctx.stroke();
    ctx.fillStyle = '#e9f0ea'; ctx.font = '7px Inter, "Liberation Sans", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(metres >= 1000 ? `${metres / 1000} km` : `${metres} m`, 10, H - 9);
    // Zoom and the municipality the car is in.
    ctx.textAlign = 'right'; ctx.fillStyle = '#b8cbc7'; ctx.fillText(zoom === 'near' ? 'NEAR' : zoom === 'area' ? 'AREA' : 'STAGE', W - 5, H - 6);
    if (current) {
      ctx.font = '600 8px Inter, "Liberation Sans", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      const text = current.name.toUpperCase(), w = ctx.measureText(text).width;
      ctx.fillStyle = '#071a20cc'; ctx.fillRect(4, 4, w + 8, 13); ctx.fillStyle = '#ddc5a1'; ctx.fillText(text, 8, 10.5);
    }
  }

  private splitChunk(ctx: CanvasRenderingContext2D, route: RouteLine, chunk: RouteChunk, progressM: number, s: number) {
    const { chainage, points: pts } = route; let k = chunk.from; while (k < chunk.to && chainage[k + 1]! <= progressM) k++;
    const t = Math.max(0, Math.min(1, (progressM - chainage[k]!) / Math.max(1e-6, chainage[k + 1]! - chainage[k]!)));
    const mx = pts[k * 2]! + (pts[k * 2 + 2]! - pts[k * 2]!) * t, my = pts[k * 2 + 1]! + (pts[k * 2 + 3]! - pts[k * 2 + 1]!) * t;
    const driven = this.makePath(); driven.moveTo(pts[chunk.from * 2]!, pts[chunk.from * 2 + 1]!);
    for (let i = chunk.from + 1; i <= k; i++) driven.lineTo(pts[i * 2]!, pts[i * 2 + 1]!); driven.lineTo(mx, my);
    const ahead = this.makePath(); ahead.moveTo(mx, my);
    for (let i = k + 1; i <= chunk.to; i++) ahead.lineTo(pts[i * 2]!, pts[i * 2 + 1]!);
    ctx.strokeStyle = COLOURS.driven; ctx.lineWidth = 3 / s; ctx.stroke(driven);
    ctx.strokeStyle = COLOURS.route; ctx.lineWidth = 3.4 / s; ctx.stroke(ahead);
  }
  private chunkPath(route: RouteLine, chunk: RouteChunk): Path2D {
    const key = `${route.id}:${chunk.from}`; let path = this.paths.get(key);
    if (!path) { path = polyline(this.makePath(), chunk.xy); this.paths.set(key, path); }
    return path;
  }
  private areaPath(area: MapArea): Path2D {
    const key = `area:${area.id}`; let path = this.paths.get(key);
    if (!path) { path = this.makePath(); for (const ring of area.rings) { polyline(path, ring); path.closePath(); } this.paths.set(key, path); }
    return path;
  }
  private roadPath(roads: readonly { xy: Float32Array }[], cls: number): Path2D {
    const key = `road:${cls}:${roads[0]!.xy[0]},${roads[0]!.xy[1]},${roads.length}`; let path = this.paths.get(key);
    if (!path) { path = this.makePath(); for (const road of roads) polyline(path, road.xy); this.paths.set(key, path); }
    return path;
  }
}

/** Every n-th point, and the last, so that about `count` are left. */
function thinned(length: number, at: (i: number) => MinimapRoutePoint, count: number): MinimapRoutePoint[] {
  const stride = Math.max(1, Math.ceil(length / count)), kept: MinimapRoutePoint[] = [];
  let i = 0;
  for (; i < length; i += stride) kept.push(at(i));
  if (length && i - stride !== length - 1) kept.push(at(length - 1));
  return kept;
}
function polyline(path: Path2D, xy: Float32Array): Path2D { path.moveTo(xy[0]!, xy[1]!); for (let i = 2; i + 1 < xy.length; i += 2) path.lineTo(xy[i]!, xy[i + 1]!); return path; }
function boxOf(xy: Float32Array): Box { const b: Box = [Infinity, Infinity, -Infinity, -Infinity]; for (let i = 0; i + 1 < xy.length; i += 2) { b[0] = Math.min(b[0], xy[i]!); b[2] = Math.max(b[2], xy[i]!); b[1] = Math.min(b[1], xy[i + 1]!); b[3] = Math.max(b[3], xy[i + 1]!); } return b; }
const overlapsBox = (p: Box, q: Box) => p[0] <= q[2] && p[2] >= q[0] && p[1] <= q[3] && p[3] >= q[1];
function upperBound(values: Float64Array, v: number): number { let lo = 0, hi = values.length; while (lo < hi) { const mid = (lo + hi) >>> 1; if (values[mid]! <= v) lo = mid + 1; else hi = mid; } return lo; }
/** Largest 1, 2 or 5 × 10^n metres not above `max`. */
export function niceDistance(max: number): number {
  const p = 10 ** Math.floor(Math.log10(Math.max(1, max)));
  return [5, 2, 1].map(m => m * p).find(v => v <= max) ?? p;
}
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}
function chequer(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.fillStyle = COLOURS.casing; ctx.fillRect(x - 5, y - 5, 10, 10);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { ctx.fillStyle = (i + j) % 2 ? '#111' : '#f4f4ef'; ctx.fillRect(x - 4 + i * 4, y - 4 + j * 4, 4, 4); }
}
