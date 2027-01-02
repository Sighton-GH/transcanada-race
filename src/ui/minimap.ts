/**
 * The HUD's corner map (docs/MINIMAP.md). Draws roads, municipal areas and place names
 * (src/ui/minimap-data.ts), the race road with the part already driven dimmed, the finish,
 * rivals and police, and the player's car as an arrow. "Near" follows the car heading-up and
 * zooms out with speed; "area" and "stage" are north-up views of about 25 km and the whole
 * stage. Under it all lies the land from above (satellite-map.ts) as soon as it is there. Works before the map data has loaded (race road, markers and car only).
 */
import type { SatelliteMap } from './satellite-map';
import { MapPlane, ROAD_CLASSES, type Box, type MapArea, type MinimapData } from './minimap-data';

export type MinimapZoom = 'near' | 'area' | 'stage';
export const MINIMAP_ZOOMS: readonly MinimapZoom[] = ['near', 'area', 'stage'];
export interface MinimapMarker { lon: number; lat: number; kind: 'rival' | 'police' | 'strip' | 'block'; colour?: string }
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
  /** A map to look around on (src/ui/highway-map.ts) instead of one of the three zooms: north up, about a point of the plane. */
  view?: MapView;
}
export interface MapView {
  x: number; y: number;
  /** Metres from the middle to the nearer edge. */
  radiusM: number;
  /** Size of the lettering, 1 for the smallest corner map. */
  lettering: number;
  /** Canvas coordinates of the Freeplay destination pin. */
  pin?: { x: number; y: number };
  /** Places to name before any other, each with a dot on the road. */
  places: readonly { name: string; x: number; y: number }[];
}
export interface RoutePlace { chainageM: number; x: number; y: number; offM: number }
/** What draw() needs of a canvas; a browser canvas, or a test canvas. */
export interface MinimapCanvas { width: number; height: number; getContext(kind: '2d'): CanvasRenderingContext2D | null }

const COLOURS = {
  ground: '#14191c', area: '#1f272b', current: '#29343a', boundary: '#69767b', label: '#f5f6f3', minorLabel: '#b3bbbe', halo: '#0c0f11',
  road: ['#3a454a', '#4a565c', '#66737a', '#8b979c', '#c2c9cb', '#dde1e1'],
  route: '#f4b942', driven: '#f4b94266', casing: '#0c0f11', police: ['#4d8df5', '#ff5a48'], player: '#ffffff',
};
/** Over the land from above: pale roads, and only the edges of the municipalities. */
const OVER_LAND = { road: ['#e9e7dd40', '#eceae16b', '#f0eee690', '#f0eee6bf', '#f6f2e4', '#fffaf0'], boundary: '#f2f4ee', minorLabel: '#dfe4e0', verge: '#3a3d3c' };
/** Screen widths (CSS px) per road class: street → freeway. */
const ROAD_WIDTH = [0.8, 1.1, 1.4, 1.3, 2.1, 2.5];
const ROUTE_CHUNK = 160;
/** Closer than this the map to look around on draws every point of the road, and its paved width once that is wider than a line. */
const FINE_ROUTE_M = 15_000, PAVED_M = 22;
/** Smallest class drawn per zoom (streets near, arterials for area, highways for stage). */
const MIN_CLASS: Record<MinimapZoom, number> = { near: 0, area: 2, stage: 4 };

export function nearViewRadiusM(speedMps: number): number { return Math.min(4500, 1400 + 30 * Math.max(0, Math.abs(speedMps))); }
const AREA_RADIUS_M = 12_500;

type Route = { chunks: RouteChunk[]; points: Float32Array; chainage: Float64Array; box: Box; finish: [number, number] | null };
interface PaintedLand { covered: readonly Box[]; full: boolean }
interface Backdrop { land: PaintedLand; canvas: MinimapCanvas; side: number; dpr: number; s: number; kx: number; x: number; y: number; zoom: MinimapZoom; area: MapArea | null; data: MinimapData | null; at: number }
/** Sharper squares arrive one by one: the picture under the corner map takes them together, no more often than this. */
const REPAINT_MS = 400;
const newLayer = (): MinimapCanvas | null => typeof document === 'undefined' ? null : document.createElement('canvas');
interface RouteChunk { from: number; to: number; xy: Float32Array; startM: number; endM: number; box: Box }

export class Minimap {
  private data: MinimapData | null = null;
  private plane: MapPlane;
  private route: Route | null = null;
  /** Every point of the road, for a map that goes close. */
  private fine: Route | null = null;
  private ground: SatelliteMap | null = null;
  private paths = new Map<string, Path2D>();
  private radius = 0;
  private readonly makePath: () => Path2D; private readonly makeLayer: () => MinimapCanvas | null; private readonly now: () => number;
  constructor(private readonly canvas: MinimapCanvas, options: { path?: () => Path2D; /** A canvas for the land under the corner map. */ layer?: () => MinimapCanvas | null; now?: () => number } = {}) {
    this.makeLayer = options.layer ?? newLayer; this.now = options.now ?? (() => performance.now());
    this.plane = new MapPlane(-118.725, 50.45);
    this.makePath = options.path ?? (() => new Path2D());
  }
  /** The land from above, drawn under the roads. */
  setGround(ground: SatelliteMap | null): void { this.ground = ground; this.back = null; if (ground) ground.changed = () => { this.stale = true; }; }
  get loaded(): boolean { return this.data !== null; }
  get mapData(): MinimapData | null { return this.data; }
  setData(data: MinimapData): void {
    this.data = data; this.paths.clear();
    if (data.plane.lon0 !== this.plane.lon0 || data.plane.lat0 !== this.plane.lat0) { this.plane = data.plane; if (this.route) this.setRoute(this.routeSource!, this.finishM, this.fine !== null); }
  }
  private routeSource: readonly MinimapRoutePoint[] | null = null;
  private finishM: number | null = null;
  /** The stage road; `finishM` marks the finish line on it. Large roads are thinned to about 4000 points; with `fine` a map that goes close keeps them all as well. */
  setRoute(points: readonly MinimapRoutePoint[], finishM: number | null = null, fine = false): void {
    const stride = Math.max(1, Math.ceil(points.length / 4000)), kept: MinimapRoutePoint[] = [];
    for (let i = 0; i < points.length; i += stride) kept.push(points[i]!);
    if (points.length && kept.at(-1) !== points.at(-1)) kept.push(points.at(-1)!);
    this.finishM = finishM; this.routeSource = fine ? points : kept; this.route = this.lay(kept, finishM); this.fine = fine && stride > 1 ? this.lay(points, finishM) : null;
    this.paths.forEach((_, key) => { if (key.startsWith('route:')) this.paths.delete(key); });
  }
  private lay(kept: readonly MinimapRoutePoint[], finishM: number | null): Route {
    const xy = new Float32Array(kept.length * 2), chainage = new Float64Array(kept.length);
    kept.forEach((p, i) => { xy[i * 2] = this.plane.x(p.lon); xy[i * 2 + 1] = this.plane.y(p.lat); chainage[i] = p.chainage; });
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
    return { chunks, points: xy, chainage, box: boxOf(xy), finish };
  }
  /** The municipality at a position, if the data has loaded. */
  areaAt(lon: number, lat: number): MapArea | null { return this.data?.areaAt(this.plane.x(lon), this.plane.y(lat)) ?? null; }
  /** Bounds of the stage road on the plane. */
  get routeBox(): Box | null { return this.route?.box ?? null; }
  /** Pixels per metre north and east for a view on a canvas of this size. */
  scaleOf(view: MapView, W: number, H: number): { north: number; east: number } {
    const north = Math.min(W, H) / 2 / view.radiusM; return { north, east: north * this.plane.eastScale(this.plane.lat(view.y)) };
  }
  /** The point of the stage road at a chainage. */
  routeAt(chainageM: number): RoutePlace | null {
    const route = this.fine ?? this.route; if (!route || route.chainage.length < 2) return null;
    const j = Math.min(route.chainage.length - 1, Math.max(1, upperBound(route.chainage, chainageM))), a = j - 1, t = Math.max(0, Math.min(1, (chainageM - route.chainage[a]!) / Math.max(1e-6, route.chainage[j]! - route.chainage[a]!)));
    return { chainageM, x: route.points[a * 2]! + (route.points[j * 2]! - route.points[a * 2]!) * t, y: route.points[a * 2 + 1]! + (route.points[j * 2 + 1]! - route.points[a * 2 + 1]!) * t, offM: 0 };
  }
  /** The point of the stage road nearest to a point of the plane. */
  nearestOnRoute(x: number, y: number): RoutePlace | null {
    const route = this.fine ?? this.route; if (!route) return null;
    const kx = this.plane.eastScale(this.plane.lat(y)), p = route.points; let best: RoutePlace | null = null;
    for (let i = 0; i + 1 < route.chainage.length; i++) {
      const ax = p[i * 2]!, ay = p[i * 2 + 1]!, dx = p[i * 2 + 2]! - ax, dy = p[i * 2 + 3]! - ay, length = dx * dx * kx * kx + dy * dy;
      const t = length > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx * kx * kx + (y - ay) * dy) / length)) : 0, offM = Math.hypot((ax + dx * t - x) * kx, ay + dy * t - y);
      if (!best || offM < best.offM) best = { chainageM: route.chainage[i]! + (route.chainage[i + 1]! - route.chainage[i]!) * t, x: ax + dx * t, y: ay + dy * t, offM };
    }
    return best;
  }
  mapXY(lon: number, lat: number): [number, number] { return [this.plane.x(lon), this.plane.y(lat)]; }
  mapGeo(x: number, y: number): [number, number] { return [this.plane.lon0+x/this.plane.kx,this.plane.lat(y)]; }

  draw(frame: MinimapFrame, dpr = 1, currentArea: MapArea | null = null): void {
    const ctx = this.canvas.getContext('2d'); if (!ctx) return;
    const W = this.canvas.width / dpr, H = this.canvas.height / dpr; if (W < 10 || H < 10) return;
    const look = frame.view, zoom: MinimapZoom = look ? look.radiusM < 7000 ? 'near' : look.radiusM < 45_000 ? 'area' : 'stage' : frame.zoom; this.letters = look?.lettering ?? 0;
    const px = this.plane.x(frame.lon), py = this.plane.y(frame.lat), kx = look ? (({ north, east }) => east / north)(this.scaleOf(look, W, H)) : this.plane.eastScale(frame.lat);
    const headingUp = !look && zoom === 'near', rot = headingUp ? frame.heading : 0;
    // View radius (metres from the car to the nearer edge).
    const cx = W / 2, cy = headingUp ? H * 0.62 : H / 2;
    let radius = zoom === 'near' ? nearViewRadiusM(frame.speedMps) : AREA_RADIUS_M, ox = px, oy = py;
    if (look) { ox = look.x; oy = look.y; radius = look.radiusM; }
    else if (zoom === 'stage' && this.route) {
      const b = this.route.box; ox = (b[0] + b[2]) / 2; oy = (b[1] + b[3]) / 2;
      radius = Math.max((b[2] - b[0]) * kx * H / W, b[3] - b[1]) / 2 * 1.25;
    }
    if (headingUp && frame.dt > 0 && this.radius > 0) radius = this.radius + (radius - this.radius) * Math.min(1, frame.dt * 1.5);
    this.radius = headingUp ? radius : 0;
    const s = Math.min(W, H) / 2 / radius, c = Math.cos(rot), sn = Math.sin(rot);
    // screen = (cx, cy) + s * R(rot) * (kx * (x - ox), y - oy), screen y down.
    const a = s * c * kx, b = -s * sn * kx, cc = -s * sn, d = -s * c, e = cx - a * ox - cc * oy, f = cy - b * ox - d * oy;
    const toScreen = (x: number, y: number): [number, number] => [a * x + cc * y + e, b * x + d * y + f];
    const reach = Math.hypot(W, H) / s / Math.min(1, kx);
    const view: Box = [ox - reach, oy - reach, ox + reach, oy + reach];

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    ctx.save(); roundRect(ctx, 0, 0, W, H, 4); ctx.clip();
    const world = () => ctx.setTransform(dpr * a, dpr * b, dpr * cc, dpr * d, dpr * e, dpr * f);
    const data = this.data, back = look ? null : this.backdrop(W, H, dpr, s, px, py, kx, ox, oy, zoom, currentArea);
    let land: PaintedLand;
    if (back) {
      // The corner map turns and glides thirty times a second over a picture of the land that is only painted now and then.
      ctx.fillStyle = COLOURS.ground; ctx.fillRect(0, 0, W, H); world(); ctx.translate(back.x, back.y); ctx.scale(1 / (back.s * back.kx), -1 / back.s); ctx.drawImage(back.canvas as CanvasImageSource & MinimapCanvas, -back.side / 2, -back.side / 2, back.side, back.side);land = back.land;
    } else land = this.drawLand(ctx, [a, b, cc, d, e, f], W, H, dpr, s, zoom, currentArea);
    // The stage road: casing, the part driven dimmed, the rest bright.
    const route = look && look.radiusM < FINE_ROUTE_M && this.fine || this.route;
    if (route && route.chunks.length) {
      world(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const visible = route.chunks.filter(chunk => overlapsBox(chunk.box, view));
      const paved = !!look && PAVED_M * s > 7; ctx.strokeStyle = paved ? OVER_LAND.verge : COLOURS.casing; ctx.lineWidth = paved ? PAVED_M : 5.5 / s; for (const chunk of visible) ctx.stroke(this.chunkPath(chunk));
      for (const chunk of visible) {
        if (chunk.endM <= frame.progressM) { ctx.strokeStyle = COLOURS.driven; ctx.lineWidth = 3 / s; ctx.stroke(this.chunkPath(chunk)); }
        else if (chunk.startM >= frame.progressM) { ctx.strokeStyle = COLOURS.route; ctx.lineWidth = 3.4 / s; ctx.stroke(this.chunkPath(chunk)); }
        else this.splitChunk(ctx, chunk, frame.progressM, route, s);
      }
      if (route.finish) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); const [fx, fy] = toScreen(...route.finish);
        if (fx > -10 && fx < W + 10 && fy > -10 && fy < H + 10) chequer(ctx, fx, fy);
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (data || look) this.drawLabels(ctx, data, view, toScreen, W, H, zoom, currentArea, land.covered, look?.places, look?.pin);
    // Rivals and police.
    for (const m of frame.markers) {
      const [mx, my] = toScreen(this.plane.x(m.lon), this.plane.y(m.lat));
      if(m.kind==='strip'||m.kind==='block'){
        // Pin to the rim if stopping distance exceeds the current map range.
        const ratio=Math.max(1,Math.abs(mx-W/2)/(W/2-10),Math.abs(my-H/2)/(H/2-10));
        const x=W/2+(mx-W/2)/ratio,y=H/2+(my-H/2)/ratio;
        ctx.save();ctx.translate(x,y);ctx.fillStyle='#ffbe45';ctx.strokeStyle='#211d18';ctx.lineWidth=1.7;
        ctx.beginPath();ctx.moveTo(0,-8);ctx.lineTo(8,6);ctx.lineTo(-8,6);ctx.closePath();ctx.fill();ctx.stroke();
        if(m.kind==='block'){ctx.fillStyle='#211d18';ctx.fillRect(-4,0,8,2);}
        else for(let i=-1;i<=1;i++){ctx.beginPath();ctx.moveTo(i*3,3);ctx.lineTo(i*3,-1);ctx.stroke()}
        ctx.restore();continue;
      }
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
    this.drawFurniture(ctx, W, H, s, kx, rot, look ? null : zoom, currentArea);
    ctx.restore();
  }

  /** The land, the municipalities and the roads, everything that stays where it is, through [a, b, c, d, e, f] from the plane to the canvas. */
  private drawLand(ctx: CanvasRenderingContext2D, [a, b, cc, d, e, f]: readonly [number, number, number, number, number, number], W: number, H: number, dpr: number, s: number, zoom: MinimapZoom, currentArea: MapArea | null): PaintedLand {
    ctx.fillStyle = COLOURS.ground; ctx.fillRect(0, 0, W, H);
    // The corners of the canvas on the plane.
    const det = a * d - b * cc, corners = [[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => [(d * (x! - e) - cc * (y! - f)) / det, (a * (y! - f) - b * (x! - e)) / det] as const), xs = corners.map(c => c[0]), ys = corners.map(c => c[1]);
    const view: Box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const box = { west: this.plane.lon0 + view[0] / this.plane.kx, east: this.plane.lon0 + view[2] / this.plane.kx, south: this.plane.lat(view[1]), north: this.plane.lat(view[3]) };
    ctx.setTransform(dpr * a, dpr * b, dpr * cc, dpr * d, dpr * e, dpr * f);
    const data = this.data, full = this.ground?.coversOverview(box) ?? false, areas = data?.areas.filter(area => overlapsBox(area.box, view)) ?? [], cells = data?.cellsIn(view) ?? [];
    const streets = (colours: Pick<typeof COLOURS, 'boundary' | 'road'>) => {
      ctx.lineWidth = 1 / s; ctx.strokeStyle = colours.boundary; ctx.globalAlpha = zoom === 'near' ? .35 : .55; ctx.setLineDash([4 / s, 3 / s]);
      for (const area of areas) ctx.stroke(this.areaPath(area));
      ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (let cls = MIN_CLASS[zoom]; cls < ROAD_CLASSES.length; cls++) {
        ctx.strokeStyle = colours.road[cls]!; ctx.lineWidth = ROAD_WIDTH[cls]! / s;
        for (const cell of cells) if (cell.byClass[cls]!.length) ctx.stroke(this.roadPath(cell.byClass[cls]!, cls));
      }
    };
    // Paint the fallback first: satellite squares replace only the places they actually cover, not whole municipalities.
    // When the overview already covers the view, the normal fast path draws just one set of strokes.
    if (!full && data) {
      for (const area of areas) { ctx.fillStyle = area === currentArea ? COLOURS.current : COLOURS.area; ctx.fill(this.areaPath(area), 'evenodd'); }
      streets(COLOURS);
    }
    const covered = this.ground?.draw(ctx, this.plane, box, 1 / (s * dpr)) ?? [];
    if (data && covered.length) {
      if (!full) {
        // The nonzero union of these rectangles is precisely the imagery drawn (including its half-pixel seams).
        ctx.save(); ctx.beginPath();
        for (const [west, south, east, north] of covered) ctx.rect(west, south, east - west, north - south);
        ctx.clip();
      }
      streets(OVER_LAND);
      if (!full) ctx.restore();
    }
    return { covered, full };
  }
  private back: Backdrop | null = null; private stale = false;
  /** The land round the car in a picture of its own, north up, painted anew only when the car nears its edge, the zoom changed or sharper land arrived. Null where there is no canvas for it. */
  private backdrop(W: number, H: number, dpr: number, s: number, px: number, py: number, kx: number, ox: number, oy: number, zoom: MinimapZoom, area: MapArea | null): Backdrop | null {
    const now = this.now(), had = this.back, near = zoom === 'near', x = near ? px : ox, y = near ? py : oy, reach = near ? Math.hypot(W / 2, H * .62) : Math.hypot(W, H) / 2, side = Math.ceil(2 * reach * (near ? 1.5 : 1.25));
    if (had && had.zoom === zoom && had.side === side && had.dpr === dpr && had.data === this.data && (had.area === area || had.land.full) && !(this.stale && now - had.at > REPAINT_MS)
      && Math.hypot((x - had.x) * kx, y - had.y) + reach / s < side / 2 / had.s && s < had.s * 1.6) return had;
    const canvas = had?.canvas ?? this.makeLayer(); if (!canvas) return null;
    const ctx = canvas.getContext('2d'); if (!ctx) return null;
    const px2 = Math.round(side * dpr); if (canvas.width !== px2 || canvas.height !== px2) canvas.width = canvas.height = px2;
    // A little wider than asked for while the near view is still zooming out with the speed.
    const at = near ? s * .9 : s; this.stale = false; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const land = this.drawLand(ctx, [at * kx, 0, 0, -at, side / 2 - at * kx * x, side / 2 + at * y], side, side, dpr, at, zoom, area);
    return this.back = { land, canvas, side, dpr, s: at, kx, x, y, zoom, area, data: this.data, at: now };
  }

  /** The map's lettering grows with the map: a phone's is 98 px wide, a desktop's 200 and more. */
  private letters = 0;
  private lettering(W: number) { const k = W && this.letters ? this.letters : Math.min(1.7, Math.max(1, W / 150)); return { k, font: (px: number, weight = 500) => `${weight} ${(px * k).toFixed(1)}px "Barlow Semi Condensed", "Liberation Sans", sans-serif` }; }

  private drawLabels(ctx: CanvasRenderingContext2D, data: MinimapData | null, view: Box, toScreen: (x: number, y: number) => [number, number], W: number, H: number, zoom: MinimapZoom, current: MapArea | null, covered: readonly Box[], first: MapView['places'] = [], pin?: MapView['pin']) {
    type Label = { text: string; x: number; y: number; rank: number; major: boolean; overLand?: boolean };
    const labels: Label[] = [], { k, font } = this.lettering(W), named = new Set(first.map(place => place.name.toUpperCase()));
    for (const place of first) {
      const [x, y] = toScreen(place.x, place.y); if (x < 0 || x > W || y < 0 || y > H) continue;
      ctx.beginPath(); ctx.arc(x, y, 3.2 * k, 0, Math.PI * 2); ctx.fillStyle = COLOURS.player; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = COLOURS.casing; ctx.stroke();
      const picked = pin && Math.hypot(pin.x - x, pin.y - y) < 1;
      const offset = picked ? (y > 42 * k ? 35 : -11) : 11;
      labels.push({ text: place.name, x, y: y - offset * k, rank: picked ? -3 : place === first.at(-1) ? -2 : -1, major: true });
    }
    for (const area of data?.areas ?? []) {
      if (!overlapsBox(area.box, view) || named.has(area.name.toUpperCase())) continue;
      const big = area.kind === 'City' || area.areaKm2 > 40, rank = (area === current ? 0 : big ? 1 : 2) + (area.kind === 'Village' ? 1 : 0);
      if (zoom === 'stage' && rank > 1) continue;
      const [x, y] = toScreen(...area.label); labels.push({ text: area.name, x, y, rank, major: true });
    }
    if (zoom !== 'stage') for (const place of data?.places ?? []) { if (named.has(place.name.toUpperCase())) continue; const [x, y] = toScreen(place.x, place.y); labels.push({ text: place.name, x, y, rank: 3, major: false, overLand: covered.some(b => place.x >= b[0] && place.x <= b[2] && place.y >= b[1] && place.y <= b[3]) }); }
    labels.sort((m, n) => m.rank - n.rank);
    // Keep clear of the place badge (top left), the north pointer and the scale bar.
    const taken: Box[] = [[0, 0, current ? 90 * k : 0, 20 * k], [W - 24 * k, 0, W, 24 * k], [0, H - 18 * k, W, H]];
    if (pin) taken.push([pin.x - 10 * k, pin.y - 27 * k, pin.x + 10 * k, pin.y + k]);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (const label of labels) {
      ctx.font = label.major ? font(9, 600) : font(8.8);
      const text = label.major ? label.text.toUpperCase() : label.text, w = ctx.measureText(text).width + 4, h = (label.major ? 12 : 11) * k;
      const box: Box = [label.x - w / 2, label.y - h / 2, label.x + w / 2, label.y + h / 2];
      if (box[0] < 2 || box[2] > W - 2 || box[1] < 2 || box[3] > H - 2 || taken.some(t => overlapsBox(t, box))) continue;
      taken.push(box);
      ctx.lineWidth = 2.6; ctx.strokeStyle = COLOURS.halo; ctx.strokeText(text, label.x, label.y);
      ctx.fillStyle = label.major ? COLOURS.label : label.overLand ? OVER_LAND.minorLabel : COLOURS.minorLabel; ctx.fillText(text, label.x, label.y);
    }
  }

  private drawFurniture(ctx: CanvasRenderingContext2D, W: number, H: number, s: number, kx: number, rot: number, zoom: MinimapZoom | null, current: MapArea | null) {
    void kx; const { k, font } = this.lettering(W);
    // North pointer.
    ctx.save(); ctx.translate(W - 12 * k, 12 * k); ctx.scale(k, k); ctx.rotate(-rot);
    ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fillStyle = '#0c0f11cc'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(3, 0); ctx.lineTo(-3, 0); ctx.closePath(); ctx.fillStyle = '#ff5a48'; ctx.fill();
    ctx.rotate(rot); ctx.fillStyle = '#f5f6f3'; ctx.font = this.lettering(0).font(8, 700); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', 0, 3.5); ctx.restore();
    // Scale bar: the largest 1-2-5 distance that fits in a third of the width.
    const metres = niceDistance(W / 3 / s), bar = metres * s;
    ctx.fillStyle = '#0c0f11b3'; ctx.fillRect(4, H - 7 - 9 * k, bar + 8, 3 + 9 * k);
    ctx.strokeStyle = '#f5f6f3'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(8, H - 8); ctx.lineTo(8, H - 6); ctx.lineTo(8 + bar, H - 6); ctx.lineTo(8 + bar, H - 8); ctx.stroke();
    ctx.fillStyle = '#f5f6f3'; ctx.font = font(8.2, 600); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(metres >= 1000 ? `${metres / 1000} km` : `${metres} m`, 10, H - 9);
    // Zoom and the municipality the car is in.
    if (zoom) {
      const text = zoom === 'near' ? 'NEAR' : zoom === 'area' ? 'AREA' : 'STAGE', w = ctx.measureText(text).width;
      ctx.fillStyle = '#0c0f11b3'; ctx.fillRect(W - w - 9, H - 7 - 9 * k, w + 9, 3 + 9 * k); ctx.textAlign = 'right'; ctx.fillStyle = '#dfe4e0'; ctx.fillText(text, W - 5, H - 9);
    }
    if (current) {
      ctx.font = font(8.8, 700); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      const text = current.name.toUpperCase(), w = ctx.measureText(text).width;
      ctx.fillStyle = '#0c0f11cc'; ctx.fillRect(4, 4, w + 8, 13 * k); ctx.fillStyle = '#f4b942'; ctx.fillText(text, 8, 4 + 6.8 * k);
    }
  }

  private splitChunk(ctx: CanvasRenderingContext2D, chunk: RouteChunk, progressM: number, route: Route, s: number) {
    const { chainage } = route;
    let k = chunk.from; while (k < chunk.to && chainage[k + 1]! <= progressM) k++;
    const t = Math.max(0, Math.min(1, (progressM - chainage[k]!) / Math.max(1e-6, chainage[k + 1]! - chainage[k]!)));
    const pts = route.points, mx = pts[k * 2]! + (pts[k * 2 + 2]! - pts[k * 2]!) * t, my = pts[k * 2 + 1]! + (pts[k * 2 + 3]! - pts[k * 2 + 1]!) * t;
    const driven = this.makePath(); driven.moveTo(pts[chunk.from * 2]!, pts[chunk.from * 2 + 1]!);
    for (let i = chunk.from + 1; i <= k; i++) driven.lineTo(pts[i * 2]!, pts[i * 2 + 1]!); driven.lineTo(mx, my);
    const ahead = this.makePath(); ahead.moveTo(mx, my);
    for (let i = k + 1; i <= chunk.to; i++) ahead.lineTo(pts[i * 2]!, pts[i * 2 + 1]!);
    ctx.strokeStyle = COLOURS.driven; ctx.lineWidth = 3 / s; ctx.stroke(driven);
    ctx.strokeStyle = COLOURS.route; ctx.lineWidth = 3.4 / s; ctx.stroke(ahead);
  }
  private chunkPath(chunk: RouteChunk): Path2D {
    const key = `route:${chunk.startM}:${chunk.endM}`; let path = this.paths.get(key);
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
