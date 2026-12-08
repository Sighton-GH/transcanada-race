/** WGS84 double-precision coordinates. Render axes: +x east, +y up, +z north. */
export interface Geodetic { lat: number; lon: number; height: number }
export interface Vec3 { x: number; y: number; z: number }
export interface Quaternion { x: number; y: number; z: number; w: number }
/** Row-major, unit-scale rotation. A pair of E/U/N frames has positive determinant. */
export type RotationMatrix = readonly [number, number, number, number, number, number, number, number, number];
const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const rad = Math.PI / 180;
export function assertGeodetic(p: Geodetic): void {
  if (![p.lat, p.lon, p.height].every(Number.isFinite) || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) {
    throw new Error('Invalid geographic coordinate');
  }
}
export function geodeticToEcef(p: Geodetic): Vec3 {
  assertGeodetic(p);
  const phi = p.lat * rad, lambda = p.lon * rad;
  const n = A / Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
  return checkedVector({ x: (n + p.height) * Math.cos(phi) * Math.cos(lambda), y: (n + p.height) * Math.cos(phi) * Math.sin(lambda), z: (n * (1 - E2) + p.height) * Math.sin(phi) });
}
export function ecefToGeodetic(p: Vec3): Geodetic {
  if (![p.x, p.y, p.z].every(Number.isFinite)) throw new Error('Invalid ECEF coordinate');
  const rho = Math.hypot(p.x, p.y);
  if (!Number.isFinite(rho)) throw new Error('ECEF inverse produced a nonfinite result');
  if (rho === 0) {
    if (p.z === 0) throw new Error('ECEF inverse is undefined at the geocentre');
    return { lat: p.z > 0 ? 90 : -90, lon: 0, height: Math.abs(p.z) - A * (1 - F) };
  }
  let phi = Math.atan2(p.z, rho * (1 - E2));
  let converged = false;
  for (let i = 0; i < 12; i++) {
    const sinPhi = Math.sin(phi);
    const n = A / Math.sqrt(1 - E2 * sinPhi ** 2);
    const adjustedZ = p.z + E2 * n * sinPhi;
    if (!Number.isFinite(adjustedZ)) throw new Error('ECEF inverse produced a nonfinite result');
    const next = Math.atan2(adjustedZ, rho);
    if (!Number.isFinite(next)) throw new Error('ECEF inverse produced a nonfinite result');
    if (Math.abs(next - phi) < 1e-13) { phi = next; converged = true; break; }
    phi = next;
  }
  if (!converged) throw new Error('ECEF inverse did not converge');
  const sinPhi = Math.sin(phi), cosPhi = Math.cos(phi);
  const height = rho * cosPhi + p.z * sinPhi - A * Math.sqrt(1 - E2 * sinPhi ** 2);
  const result = { lat: phi / rad, lon: Math.atan2(p.y, p.x) / rad, height };
  if (![result.lat, result.lon, result.height].every(Number.isFinite)) throw new Error('ECEF inverse produced a nonfinite result');
  return result;
}
export class LocalFrame {
  readonly origin: Readonly<Geodetic>;
  readonly ecefOrigin: Readonly<Vec3>;
  private readonly sp: number;
  private readonly cp: number;
  private readonly sl: number;
  private readonly cl: number;
  constructor(origin: Geodetic) {
    this.ecefOrigin = Object.freeze(geodeticToEcef(origin));
    this.origin = Object.freeze({ ...origin });
    this.sp = Math.sin(origin.lat * rad); this.cp = Math.cos(origin.lat * rad);
    this.sl = Math.sin(origin.lon * rad); this.cl = Math.cos(origin.lon * rad);
  }
  toLocal(p: Geodetic): Vec3 {
    return this.ecefToLocal(geodeticToEcef(p));
  }
  /** Exact affine change of Cartesian coordinates; no geodetic inversion. */
  ecefToLocal(q: Vec3): Vec3 {
    assertVector(q);
    const x = q.x - this.ecefOrigin.x, y = q.y - this.ecefOrigin.y, z = q.z - this.ecefOrigin.z;
    return checkedVector({ x: -this.sl * x + this.cl * y, y: this.cp * this.cl * x + this.cp * this.sl * y + this.sp * z, z: -this.sp * this.cl * x - this.sp * this.sl * y + this.cp * z });
  }
  toGlobal(p: Vec3): Geodetic {
    return ecefToGeodetic(this.localToEcef(p));
  }
  localToEcef(p: Vec3): Vec3 {
    assertVector(p);
    return checkedVector({ x: this.ecefOrigin.x - this.sl * p.x + this.cp * this.cl * p.y - this.sp * this.cl * p.z, y: this.ecefOrigin.y + this.cl * p.x + this.cp * this.sl * p.y - this.sp * this.sl * p.z, z: this.ecefOrigin.z + this.sp * p.y + this.cp * p.z });
  }
  /** Directions, forces and velocities rotate only; origins never enter this path. */
  directionToEcef(p: Vec3): Vec3 {
    assertVector(p);
    return checkedVector({ x: -this.sl * p.x + this.cp * this.cl * p.y - this.sp * this.cl * p.z, y: this.cl * p.x + this.cp * this.sl * p.y - this.sp * this.sl * p.z, z: this.sp * p.y + this.cp * p.z });
  }
  directionFromEcef(p: Vec3): Vec3 {
    assertVector(p);
    return checkedVector({ x: -this.sl * p.x + this.cl * p.y, y: this.cp * this.cl * p.x + this.cp * this.sl * p.y + this.sp * p.z, z: -this.sp * this.cl * p.x - this.sp * this.sl * p.y + this.cp * p.z });
  }
  transformTo(destination: LocalFrame): RigidFrameTransform {
    const x = destination.directionFromEcef(this.directionToEcef({ x: 1, y: 0, z: 0 }));
    const y = destination.directionFromEcef(this.directionToEcef({ x: 0, y: 1, z: 0 }));
    const z = destination.directionFromEcef(this.directionToEcef({ x: 0, y: 0, z: 1 }));
    return new RigidFrameTransform([x.x, y.x, z.x, x.y, y.y, z.y, x.z, y.z, z.z], destination.ecefToLocal(this.ecefOrigin));
  }
}
function assertVector(p: Vec3): void {
  if (![p.x, p.y, p.z].every(Number.isFinite)) throw new Error('Invalid Cartesian vector');
}
function checkedVector(p: Vec3): Vec3 { assertVector(p); return p; }
function normalizedQuaternion(q: Quaternion): Quaternion {
  const length = Math.hypot(q.x, q.y, q.z, q.w);
  if (!Number.isFinite(length) || length < 1e-12) throw new Error('Invalid quaternion');
  return { x: q.x / length, y: q.y / length, z: q.z / length, w: q.w / length };
}
function matrixQuaternion(m: RotationMatrix): Quaternion {
  const trace = m[0] + m[4] + m[8];
  let x: number, y: number, z: number, w: number;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    w = s / 4; x = (m[7] - m[5]) / s; y = (m[2] - m[6]) / s; z = (m[3] - m[1]) / s;
  } else if (m[0] > m[4] && m[0] > m[8]) {
    const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2;
    w = (m[7] - m[5]) / s; x = s / 4; y = (m[1] + m[3]) / s; z = (m[2] + m[6]) / s;
  } else if (m[4] > m[8]) {
    const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2;
    w = (m[2] - m[6]) / s; x = (m[1] + m[3]) / s; y = s / 4; z = (m[5] + m[7]) / s;
  } else {
    const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2;
    w = (m[3] - m[1]) / s; x = (m[2] + m[6]) / s; y = (m[5] + m[7]) / s; z = s / 4;
  }
  return normalizedQuaternion({ x, y, z, w });
}
/**
 * P_new = R * P_old + t. Both point and angular/linear velocity changes use the
 * same R; a translation-only floating origin cannot change tangent frames.
 */
export class RigidFrameTransform {
  readonly matrix: RotationMatrix;
  readonly translation: Readonly<Vec3>;
  readonly quaternion: Readonly<Quaternion>;
  constructor(matrix: RotationMatrix, translation: Vec3) {
    assertVector(translation);
    const entries = Array.from(matrix);
    if (entries.length !== 9 || !entries.every(Number.isFinite)) throw new Error('Invalid frame rotation');
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      const dot = entries[a] * entries[b] + entries[a + 3] * entries[b + 3] + entries[a + 6] * entries[b + 6];
      if (!Number.isFinite(dot) || Math.abs(dot - (a === b ? 1 : 0)) > 1e-10) throw new Error('Frame rotation changes metric scale');
    }
    const det = entries[0] * (entries[4] * entries[8] - entries[5] * entries[7]) - entries[1] * (entries[3] * entries[8] - entries[5] * entries[6]) + entries[2] * (entries[3] * entries[7] - entries[4] * entries[6]);
    if (!Number.isFinite(det) || Math.abs(det - 1) > 1e-10) throw new Error('Frame rotation reflects handedness');
    this.matrix = Object.freeze(entries) as RotationMatrix;
    this.translation = Object.freeze({ ...translation });
    this.quaternion = Object.freeze(matrixQuaternion(this.matrix));
  }
  direction(p: Vec3): Vec3 {
    assertVector(p); const m = this.matrix;
    return checkedVector({ x: m[0] * p.x + m[1] * p.y + m[2] * p.z, y: m[3] * p.x + m[4] * p.y + m[5] * p.z, z: m[6] * p.x + m[7] * p.y + m[8] * p.z });
  }
  point(p: Vec3): Vec3 {
    const q = this.direction(p);
    return checkedVector({ x: q.x + this.translation.x, y: q.y + this.translation.y, z: q.z + this.translation.z });
  }
  rotation(q: Quaternion): Quaternion {
    const a = this.quaternion, b = normalizedQuaternion(q);
    return normalizedQuaternion({
      x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
      y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
      z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
      w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    });
  }
  inverse(): RigidFrameTransform {
    const m = this.matrix;
    const r = new RigidFrameTransform([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]], { x: 0, y: 0, z: 0 });
    const t = r.direction(this.translation);
    return new RigidFrameTransform(r.matrix, { x: -t.x, y: -t.y, z: -t.z });
  }
}
export interface CartesianKinematics {
  position: Vec3;
  rotation: Quaternion;
  linearVelocity: Vec3;
  angularVelocity: Vec3;
}
/** Returns only changed coordinate fields; resource, time and other state is preserved. */
export function rebaseKinematics<T extends CartesianKinematics>(state: T, transform: RigidFrameTransform): T {
  return { ...state, position: transform.point(state.position), rotation: transform.rotation(state.rotation), linearVelocity: transform.direction(state.linearVelocity), angularVelocity: transform.direction(state.angularVelocity) };
}
/** Vincenty inverse. Throws rather than silently approximating a non-convergent pair. */
export function geodesicDistance(a: Pick<Geodetic, 'lat' | 'lon'>, b: Pick<Geodetic, 'lat' | 'lon'>): number {
  assertGeodetic({ ...a, height: 0 }); assertGeodetic({ ...b, height: 0 });
  const u1 = Math.atan((1 - F) * Math.tan(a.lat * rad)), u2 = Math.atan((1 - F) * Math.tan(b.lat * rad));
  const l = (b.lon - a.lon) * rad;
  let lambda = l, sigma = 0, sinSigma = 0, cosSigma = 0, cosSqAlpha = 0, cos2SigmaM = 0;
  for (let i = 0; i < 100; i++) {
    sinSigma = Math.hypot(Math.cos(u2) * Math.sin(lambda), Math.cos(u1) * Math.sin(u2) - Math.sin(u1) * Math.cos(u2) * Math.cos(lambda));
    if (sinSigma === 0) return 0;
    cosSigma = Math.sin(u1) * Math.sin(u2) + Math.cos(u1) * Math.cos(u2) * Math.cos(lambda);
    sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = Math.cos(u1) * Math.cos(u2) * Math.sin(lambda) / sinSigma;
    cosSqAlpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cosSqAlpha > 1e-14 ? cosSigma - 2 * Math.sin(u1) * Math.sin(u2) / cosSqAlpha : 0;
    const c = F / 16 * cosSqAlpha * (4 + F * (4 - 3 * cosSqAlpha));
    const previous = lambda;
    lambda = l + (1 - c) * F * sinAlpha * (sigma + c * sinSigma * (cos2SigmaM + c * cosSigma * (-1 + 2 * cos2SigmaM ** 2)));
    if (Math.abs(lambda - previous) < 1e-12) break;
    if (i === 99) throw new Error('Geodesic did not converge');
  }
  const semiMinor = A * (1 - F);
  const uSq = cosSqAlpha * (A * A - semiMinor * semiMinor) / (semiMinor * semiMinor);
  const aa = 1 + uSq / 16384 * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const bb = uSq / 1024 * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const delta = bb * sinSigma * (cos2SigmaM + bb / 4 * (cosSigma * (-1 + 2 * cos2SigmaM ** 2) - bb / 6 * cos2SigmaM * (-3 + 4 * sinSigma ** 2) * (-3 + 4 * cos2SigmaM ** 2)));
  return semiMinor * aa * (sigma - delta);
}
