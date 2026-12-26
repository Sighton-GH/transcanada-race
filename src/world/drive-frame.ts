/**
 * The one frame the whole race is driven in, from Horseshoe Bay to Borden-Carleton.
 *
 * Up to Banff the race lives in one tangent frame (RACE_FRAME_ORIGIN, src/world/geodesy.ts): rigid, so
 * tiles, road and colliders are placed exactly. A tangent frame cannot go on across the country: the
 * ground falls away from it by a kilometre at Banff and by 1,200 km at Prince Edward Island, and it
 * leans further and further from the vertical. So east of the line at longitude -115.45, just past the
 * end of the Golden to Banff section, the level surface is bent onto a flat map:
 *
 *  - west of the line: the tangent frame itself, through the same code, so every number stays as it is;
 *  - far east (from about Regina on): a Lambert conformal conic map of WGS84, drawn flat. Up is +y there;
 *  - between: the flat map leaves the line tilted as the tangent frame is there (`BEND`) and is bent level
 *    over 700 km, as a sheet of paper is, which costs no scale; over the first 2.45 degrees of longitude
 *    the tangent frame is eased into it.
 *
 * A point stands at S(lat, lon) + height * N(lat, lon): S is that level surface and N its unit normal.
 * Heights above the ellipsoid are kept exactly, so a grade is the road's own grade against the local
 * vertical, and distances along the ground are true to the map scale: within 0.004 % below and 0.04 %
 * above 1 where the tangent frame is eased in, within 0.076 % everywhere on the race road (the least any
 * flat map of this route can do is 0.065 %). The y axis leans from the local vertical by up to 3.6 degrees
 * and not at all in the flat part. True north turns against +z by up to 42 degrees at the eastern end: whatever needs a
 * compass (sun, sky, map) asks `verticalAt`.
 *
 * Frame coordinates reach 4,000 km. In single precision that is a quarter of a metre, so anything kept in
 * a Float32Array is kept relative to an anchor near it.
 */
import { LocalFrame, RigidFrameTransform, type Geodetic, type Quaternion, type RotationMatrix, type Vec3 } from './geodesy';

/** Changes when any number below does: positions in the frame, and so saved games, depend on them. */
export const DRIVE_FRAME_VERSION = 'tcr-drive-frame/1';

/** What the drive needs of its frame: a rigid LocalFrame for one package, the DriveFrame for the race. */
export interface FrameLike {
  readonly origin: Readonly<Geodetic>;
  toLocal(p: Geodetic): Vec3;
  toGlobal(p: Vec3): Geodetic;
}
/** Moves points from one frame into another; `rotationAt` turns directions there (row-major). */
export interface PointMap {
  point(p: Vec3): Vec3;
  rotationAt(p: Vec3): RotationMatrix;
  /** Set when the whole map is this one rotation and shift. */
  readonly rigid?: RigidFrameTransform;
}
/** The local east-up-north at a point: unit up, and the rotation from (east, up, north) to the frame's axes. */
export interface FrameVertical { up: Vec3; rotation: Quaternion }

const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F), E = Math.sqrt(E2), RAD = Math.PI / 180;

/** The tangent frame's origin these constants were fitted to (RACE_FRAME_ORIGIN). */
const WEST_ORIGIN: Readonly<Geodetic> = Object.freeze({ lat: 50.3, lon: -119.45, height: 0 });
/** The frame is the tangent frame up to here ... */
export const RIGID_LIMIT_LON = -115.45;
/** ... and is eased (quintic smootherstep in longitude) into the bent map up to here. */
const EASE_END_LON = -113;
/** Lambert conformal conic: standard parallels, central meridian. */
const PARALLELS = [46.1, 50.4] as const, CENTRAL_LON = -90;
/**
 * How the map sheet lies in the tangent frame, fitted to the ground beside the road from the line to
 * EASE_END_LON. `turn`, `u`, `v`: map x and north to sheet coordinates (u down the slope, v along it to
 * the left). `heading`: direction of u from +x towards +z. `start`: where u = v = 0 lies. `slope`: sine
 * of the sheet's slope there; it dies away over `length` metres of u.
 */
const BEND = Object.freeze({ turn: -.133232, u: -1034284, v: -5296095, heading: .252852, start: Object.freeze({ x: 309641, y: -8078, z: 83111 }), slope: .0594907, length: 700_000 });
/** No point of the tangent part of the frame lies further east than this (it ends 260-330 km east of its origin). */
const WEST_REACH_M = 400_000;

const COS_TURN = Math.cos(BEND.turn), SIN_TURN = Math.sin(BEND.turn), COS_HEADING = Math.cos(BEND.heading), SIN_HEADING = Math.sin(BEND.heading);
/** The sheet is laid out so that its scale is 1 to within slope^4 / 8 = 2e-6: along = u - integral(slope^2 / 2), down = integral(slope). */
const FLAT_ALONG = -(BEND.slope ** 2) / 2 * BEND.length * 13 / 35, FLAT_DOWN = BEND.slope * BEND.length / 2;
const FLAT_Y = BEND.start.y - FLAT_DOWN;
const parallel = (lat: number) => { const s = Math.sin(lat * RAD), c = Math.cos(lat * RAD); return { logM: Math.log(c / Math.sqrt(1 - E2 * s * s)), logT: Math.log(c / (1 + s)) + E * Math.atanh(E * s) }; };
const [P1, P2] = [parallel(PARALLELS[0]), parallel(PARALLELS[1])];
const CONE = (P1.logM - P2.logM) / (P1.logT - P2.logT), LOG_RADIUS = Math.log(A / CONE) + P1.logM - CONE * P1.logT;

/** The level surface at a place: position, its change per radian of latitude and longitude, and unit normal. */
interface Surface { x: number; y: number; z: number; ax: number; ay: number; az: number; ox: number; oy: number; oz: number; nx: number; ny: number; nz: number }
const surface = (): Surface => ({ x: 0, y: 0, z: 0, ax: 0, ay: 0, az: 0, ox: 0, oy: 0, oz: 0, nx: 0, ny: 1, nz: 0 });

export class DriveFrame implements FrameLike {
  /** The tangent frame, which this frame is west of RIGID_LIMIT_LON. Rigid moves between it and a package stay `transformTo`. */
  readonly west: LocalFrame;
  readonly origin: Readonly<Geodetic>;
  private readonly at = surface();
  constructor() { this.west = new LocalFrame(WEST_ORIGIN); this.origin = this.west.origin; }

  toLocal(g: Geodetic): Vec3 {
    if (!(g.lon > RIGID_LIMIT_LON)) return this.west.toLocal(g);
    if (!Number.isFinite(g.height) || !(Math.abs(g.lat) < 90) || !(g.lon <= 180)) throw new Error('Invalid geographic coordinate');
    const s = this.surfaceAt(g.lat, g.lon, this.at);
    return { x: s.x + g.height * s.nx, y: s.y + g.height * s.ny, z: s.z + g.height * s.nz };
  }

  toGlobal(p: Vec3): Geodetic {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) throw new Error('Invalid Cartesian vector');
    if (p.x < WEST_REACH_M) { const g = this.west.toGlobal(p); if (g.lon <= RIGID_LIMIT_LON) return g; }
    // The bent sheet's own inverse: exact where it is flat, a start for the iteration elsewhere.
    const dx = p.x - BEND.start.x, dz = p.z - BEND.start.z, along = dx * COS_HEADING + dz * SIN_HEADING, v = dz * COS_HEADING - dx * SIN_HEADING;
    const flat = along - FLAT_ALONG >= BEND.length, u = flat ? along - FLAT_ALONG : along * (1 + BEND.slope ** 2 / 4);
    const g = sheetInverse(u, v); g.height = p.y - FLAT_Y;
    if (flat && g.lon >= EASE_END_LON) return g;
    if (!(g.lon > RIGID_LIMIT_LON)) g.lon = RIGID_LIMIT_LON + 1e-6;
    // Newton steps along the surface's own axes. The surface curves by the height over the Earth's radius at most, so each step gains three digits.
    const s = this.at;
    g.height = 0;
    for (let i = 0; i < 24; i++) {
      this.surfaceAt(g.lat, g.lon, s);
      const rx = p.x - s.x - g.height * s.nx, ry = p.y - s.y - g.height * s.ny, rz = p.z - s.z - g.height * s.nz;
      const dh = rx * s.nx + ry * s.ny + rz * s.nz;
      // The rest lies in the surface: rest = dLat * a + dLon * o.
      const aa = s.ax * s.ax + s.ay * s.ay + s.az * s.az, oo = s.ox * s.ox + s.oy * s.oy + s.oz * s.oz, ao = s.ax * s.ox + s.ay * s.oy + s.az * s.oz;
      const ra = rx * s.ax + ry * s.ay + rz * s.az, ro = rx * s.ox + ry * s.oy + rz * s.oz, det = aa * oo - ao * ao;
      g.lat = Math.max(-89, Math.min(89, g.lat + (ra * oo - ro * ao) / det / RAD));
      g.lon = Math.max(RIGID_LIMIT_LON, Math.min(180, g.lon + (ro * aa - ra * ao) / det / RAD)); g.height += dh;
      if (rx * rx + ry * ry + rz * rz < 1e-12) return g;
    }
    throw new Error('Drive frame inverse did not converge');
  }

  /** The local east-up-north at a frame point: up is the level surface's normal, north true north. */
  verticalAt(p: Vec3): FrameVertical { return this.verticalOf(this.toGlobal(p)); }
  /** Frame axes of the local (east, up, north) at a place, as the columns of a rotation. */
  private axesAt(lat: number, lon: number): RigidFrameTransform {
    if (!(lon > RIGID_LIMIT_LON)) return new LocalFrame({ lat, lon, height: 0 }).transformTo(this.west);
    const { nx, ny, nz, ox, oy, oz } = this.surfaceAt(lat, lon, this.at), l = Math.sqrt(ox * ox + oy * oy + oz * oz), ex = ox / l, ey = oy / l, ez = oz / l;
    // north = east x up in x-east, y-up, z-north axes.
    return new RigidFrameTransform([ex, nx, ey * nz - ez * ny, ey, ny, ez * nx - ex * nz, ez, nz, ex * ny - ey * nx], { x: 0, y: 0, z: 0 });
  }
  private verticalOf(g: Geodetic): FrameVertical {
    const axes = this.axesAt(g.lat, g.lon);
    return { up: axes.direction({ x: 0, y: 1, z: 0 }), rotation: { ...axes.quaternion } };
  }

  /**
   * How a tile of a package comes into this frame. `eastmostLon` is the longitude of its easternmost
   * vertex: a tile wholly west of the line moves by the one rigid transform, any other point by point.
   */
  mapFrom(pkg: LocalFrame, eastmostLon: number): PointMap {
    if (eastmostLon <= RIGID_LIMIT_LON) return rigidMap(pkg.transformTo(this.west));
    return { point: p => this.toLocal(pkg.toGlobal(p)), rotationAt: p => this.packageAxes(pkg, pkg.toGlobal(p)) };
  }
  /** The way back, from this frame into a package's own; rigid for what `mapFrom` moved rigidly. */
  mapTo(pkg: LocalFrame, eastmostLon = Infinity): PointMap {
    if (eastmostLon <= RIGID_LIMIT_LON) return rigidMap(this.west.transformTo(pkg));
    return { point: p => pkg.toLocal(this.toGlobal(p)), rotationAt: p => { const m = this.packageAxes(pkg, this.toGlobal(p)); return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]; } };
  }
  /** Rotation from a package's axes to this frame's at a place: both seen from the local east-up-north. */
  private packageAxes(pkg: LocalFrame, g: Geodetic): RotationMatrix {
    const d = this.axesAt(g.lat, g.lon).matrix, q = new LocalFrame({ lat: g.lat, lon: g.lon, height: 0 }).transformTo(pkg).matrix;
    const at = (r: number, c: number) => d[r * 3]! * q[c * 3]! + d[r * 3 + 1]! * q[c * 3 + 1]! + d[r * 3 + 2]! * q[c * 3 + 2]!;
    return [at(0, 0), at(0, 1), at(0, 2), at(1, 0), at(1, 1), at(1, 2), at(2, 0), at(2, 1), at(2, 2)];
  }

  /** The level surface at a place east of the line, into `o`. */
  private surfaceAt(lat: number, lon: number, o: Surface): Surface {
    const phi = lat * RAD, sin = Math.sin(phi), cos = Math.cos(phi), w2 = 1 - E2 * sin * sin, across = A / Math.sqrt(w2), along = across * (1 - E2) / w2;
    // Lambert conformal conic (Snyder 1987, 15): radius and angle on the cone, and their derivatives.
    const r = Math.exp(LOG_RADIUS + CONE * (Math.log(cos / (1 + sin)) + E * Math.atanh(E * sin))), theta = CONE * (lon - CENTRAL_LON) * RAD, st = Math.sin(theta), ct = Math.cos(theta);
    const rn = r * CONE, rp = rn * along / (across * cos), X = r * st, Z = -r * ct;
    const u = X * COS_TURN + Z * SIN_TURN - BEND.u, v = Z * COS_TURN - X * SIN_TURN - BEND.v;
    const ua = rp * (ct * SIN_TURN - st * COS_TURN), va = rp * (ct * COS_TURN + st * SIN_TURN), uo = rn * (ct * COS_TURN + st * SIN_TURN), vo = rn * (st * COS_TURN - ct * SIN_TURN);
    let a: number, da: number, b: number, db: number;
    if (u >= BEND.length) { a = u + FLAT_ALONG; da = 1; b = FLAT_DOWN; db = 0; }
    else if (u <= 0) { da = 1 - BEND.slope ** 2 / 2; a = u * da; db = BEND.slope; b = u * db; }
    else {
      const t = u / BEND.length, t2 = t * t, t3 = t2 * t;
      db = BEND.slope * (1 - 3 * t2 + 2 * t3); da = 1 - db * db / 2;
      b = BEND.slope * BEND.length * (t - t3 + t2 * t2 / 2);
      a = u - BEND.slope ** 2 / 2 * BEND.length * (t - 2 * t3 + t2 * t2 + 1.8 * t2 * t3 - 2 * t3 * t3 + 4 / 7 * t3 * t3 * t);
    }
    o.x = BEND.start.x + a * COS_HEADING - v * SIN_HEADING; o.y = BEND.start.y - b; o.z = BEND.start.z + a * SIN_HEADING + v * COS_HEADING;
    o.ax = da * ua * COS_HEADING - va * SIN_HEADING; o.ay = -db * ua; o.az = da * ua * SIN_HEADING + va * COS_HEADING;
    o.ox = da * uo * COS_HEADING - vo * SIN_HEADING; o.oy = -db * uo; o.oz = da * uo * SIN_HEADING + vo * COS_HEADING;
    if (lon >= EASE_END_LON) { if (db === 0) { o.nx = 0; o.ny = 1; o.nz = 0; return o; } }
    else {
      const t = Math.max(0, (lon - RIGID_LIMIT_LON) / (EASE_END_LON - RIGID_LIMIT_LON)), s = t * t * t * (t * (6 * t - 15) + 10), keep = 1 - s, ds = 30 * t * t * (1 - t) * (1 - t) / ((EASE_END_LON - RIGID_LIMIT_LON) * RAD);
      const lambda = lon * RAD, sl = Math.sin(lambda), cl = Math.cos(lambda), west = this.west;
      const p = west.ecefToLocal({ x: across * cos * cl, y: across * cos * sl, z: across * (1 - E2) * sin });
      const north = west.directionFromEcef({ x: -along * sin * cl, y: -along * sin * sl, z: along * cos }), east = west.directionFromEcef({ x: -across * cos * sl, y: across * cos * cl, z: 0 });
      o.ax = keep * north.x + s * o.ax; o.ay = keep * north.y + s * o.ay; o.az = keep * north.z + s * o.az;
      o.ox = keep * east.x + s * o.ox + ds * (o.x - p.x); o.oy = keep * east.y + s * o.oy + ds * (o.y - p.y); o.oz = keep * east.z + s * o.oz + ds * (o.z - p.z);
      o.x = keep * p.x + s * o.x; o.y = keep * p.y + s * o.y; o.z = keep * p.z + s * o.z;
    }
    // up = north x east in x-east, y-up, z-north axes.
    const nx = o.ay * o.oz - o.az * o.oy, ny = o.az * o.ox - o.ax * o.oz, nz = o.ax * o.oy - o.ay * o.ox, l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    o.nx = nx / l; o.ny = ny / l; o.nz = nz / l;
    return o;
  }
}

/** Latitude and longitude of a point of the map sheet. */
function sheetInverse(u: number, v: number): { lat: number; lon: number; height: number } {
  const U = u + BEND.u, V = v + BEND.v, X = U * COS_TURN - V * SIN_TURN, Z = U * SIN_TURN + V * COS_TURN;
  const logT = (Math.log(Math.hypot(X, Z)) - LOG_RADIUS) / CONE, lon = CENTRAL_LON + Math.atan2(X, -Z) / CONE / RAD;
  // Conformal to geodetic latitude: a contraction by e^2, so this gains more than two digits a round.
  let phi = Math.PI / 2 - 2 * Math.atan(Math.exp(logT));
  for (let i = 0; i < 12; i++) { const next = Math.PI / 2 - 2 * Math.atan(Math.exp(logT - E * Math.atanh(E * Math.sin(phi)))), moved = Math.abs(next - phi); phi = next; if (moved < 1e-15) break; }
  return { lat: phi / RAD, lon, height: 0 };
}

function rigidMap(rigid: RigidFrameTransform): PointMap { return { rigid, point: p => rigid.point(p), rotationAt: () => rigid.matrix }; }

/** The rigid frame behind a frame: a package's own, or the tangent frame of the race up to RIGID_LIMIT_LON. */
export function rigidFrame(frame: FrameLike): LocalFrame {
  if (frame instanceof DriveFrame) return frame.west;
  if (frame instanceof LocalFrame) return frame;
  throw new Error('This frame has no rigid part');
}
/** Moves a package's tile into `to`, whichever kind of frame that is. */
export function mapInto(pkg: LocalFrame, to: FrameLike, eastmostLon: number): PointMap {
  return to instanceof DriveFrame ? to.mapFrom(pkg, eastmostLon) : rigidMap(pkg.transformTo(rigidFrame(to)));
}
/** Moves what `mapInto` placed in `from` back into a package's own frame. */
export function mapBack(from: FrameLike, pkg: LocalFrame, eastmostLon: number): PointMap {
  return from instanceof DriveFrame ? from.mapTo(pkg, eastmostLon) : rigidMap(rigidFrame(from).transformTo(pkg));
}

let shared: DriveFrame | undefined;
/** The race's frame: one factory for the joined route, the streamed tiles, the tile workshop and the loader. */
export function raceDriveFrame(): DriveFrame { return shared ??= new DriveFrame(); }
/** The frame of a joined route at `origin`: the race's own there, a plain tangent frame anywhere else (short fixtures). */
export function joinedFrame(origin: Readonly<Geodetic>): FrameLike {
  return origin.lat === WEST_ORIGIN.lat && origin.lon === WEST_ORIGIN.lon && origin.height === WEST_ORIGIN.height ? raceDriveFrame() : new LocalFrame(origin);
}
