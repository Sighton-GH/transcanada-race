/** WGS84 double-precision coordinates. Render axes: +x east, +y up, +z north. */
export interface Geodetic { lat: number; lon: number; height: number }
export interface Vec3 { x: number; y: number; z: number }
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
  return { x: (n + p.height) * Math.cos(phi) * Math.cos(lambda), y: (n + p.height) * Math.cos(phi) * Math.sin(lambda), z: (n * (1 - E2) + p.height) * Math.sin(phi) };
}
export function ecefToGeodetic(p: Vec3): Geodetic {
  if (![p.x, p.y, p.z].every(Number.isFinite)) throw new Error('Invalid ECEF coordinate');
  const rho = Math.hypot(p.x, p.y);
  if (rho < 1e-8) return { lat: p.z >= 0 ? 90 : -90, lon: 0, height: Math.abs(p.z) - A * (1 - F) };
  let phi = Math.atan2(p.z, rho * (1 - E2));
  let height = 0;
  for (let i = 0; i < 12; i++) {
    const n = A / Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
    height = rho / Math.cos(phi) - n;
    const next = Math.atan2(p.z, rho * (1 - E2 * n / (n + height)));
    if (Math.abs(next - phi) < 1e-13) { phi = next; break; }
    phi = next;
  }
  return { lat: phi / rad, lon: Math.atan2(p.y, p.x) / rad, height };
}
export class LocalFrame {
  readonly ecefOrigin: Vec3;
  private readonly sp: number;
  private readonly cp: number;
  private readonly sl: number;
  private readonly cl: number;
  constructor(readonly origin: Geodetic) {
    this.ecefOrigin = geodeticToEcef(origin);
    this.sp = Math.sin(origin.lat * rad); this.cp = Math.cos(origin.lat * rad);
    this.sl = Math.sin(origin.lon * rad); this.cl = Math.cos(origin.lon * rad);
  }
  toLocal(p: Geodetic): Vec3 {
    const q = geodeticToEcef(p);
    const x = q.x - this.ecefOrigin.x, y = q.y - this.ecefOrigin.y, z = q.z - this.ecefOrigin.z;
    return { x: -this.sl * x + this.cl * y, y: this.cp * this.cl * x + this.cp * this.sl * y + this.sp * z, z: -this.sp * this.cl * x - this.sp * this.sl * y + this.cp * z };
  }
  toGlobal(p: Vec3): Geodetic {
    return ecefToGeodetic({ x: this.ecefOrigin.x - this.sl * p.x + this.cp * this.cl * p.y - this.sp * this.cl * p.z, y: this.ecefOrigin.y + this.cl * p.x + this.cp * this.sl * p.y - this.sp * this.sl * p.z, z: this.ecefOrigin.z + this.sp * p.y + this.cp * p.z });
  }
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
