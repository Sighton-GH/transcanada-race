// Geodesy for the offline Highway 1 extension builder. Mirrors src/world/geodesy.ts
// (WGS84, east/up/north local frames) so baked meshes land where the game expects them.
const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const RAD = Math.PI / 180;

export function geodeticToEcef(lon, lat, height) {
  const phi = lat * RAD, lambda = lon * RAD, s = Math.sin(phi);
  const n = A / Math.sqrt(1 - E2 * s * s);
  return [(n + height) * Math.cos(phi) * Math.cos(lambda), (n + height) * Math.cos(phi) * Math.sin(lambda), (n * (1 - E2) + height) * s];
}

/** East/up/north frame at a geodetic origin, identical to the runtime LocalFrame. */
export class LocalFrame {
  constructor(origin) {
    this.origin = { lon: origin.lon, lat: origin.lat, height: origin.height };
    this.ecef = geodeticToEcef(origin.lon, origin.lat, origin.height);
    this.sp = Math.sin(origin.lat * RAD); this.cp = Math.cos(origin.lat * RAD);
    this.sl = Math.sin(origin.lon * RAD); this.cl = Math.cos(origin.lon * RAD);
  }
  fromEcef([qx, qy, qz]) {
    const x = qx - this.ecef[0], y = qy - this.ecef[1], z = qz - this.ecef[2];
    return [-this.sl * x + this.cl * y, this.cp * this.cl * x + this.cp * this.sl * y + this.sp * z, -this.sp * this.cl * x - this.sp * this.sl * y + this.cp * z];
  }
  toEcef([x, y, z]) {
    return [this.ecef[0] - this.sl * x + this.cp * this.cl * y - this.sp * this.cl * z,
      this.ecef[1] + this.cl * x + this.cp * this.sl * y - this.sp * this.sl * z,
      this.ecef[2] + this.sp * y + this.cp * z];
  }
  toLocal(lon, lat, height) { return this.fromEcef(geodeticToEcef(lon, lat, height)); }
}

/** Vincenty inverse distance in metres, the same formula the runtime validates with. */
export function geodesicDistance(lon1, lat1, lon2, lat2) {
  const u1 = Math.atan((1 - F) * Math.tan(lat1 * RAD)), u2 = Math.atan((1 - F) * Math.tan(lat2 * RAD));
  const l = (lon2 - lon1) * RAD;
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
  }
  const b = A * (1 - F), uSq = cosSqAlpha * (A * A - b * b) / (b * b);
  const aa = 1 + uSq / 16384 * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const bb = uSq / 1024 * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const delta = bb * sinSigma * (cos2SigmaM + bb / 4 * (cosSigma * (-1 + 2 * cos2SigmaM ** 2) - bb / 6 * cos2SigmaM * (-3 + 4 * sinSigma ** 2) * (-3 + 4 * cos2SigmaM ** 2)));
  return b * aa * (sigma - delta);
}

// EPSG:3979, NAD83(CSRS) / Canada Atlas Lambert: Lambert conformal conic (2SP) on GRS80,
// standard parallels 49 and 77 N, origin 49 N 95 W, no false easting or northing. This is
// the grid of the MRDEM 30 m DTM. NAD83(CSRS) and WGS84 differ by about a metre here,
// far below the 30 m source spacing; the Hope build documents the same approximation.
const GA = 6378137, GF = 1 / 298.257222101, GE = Math.sqrt(GF * (2 - GF));
function mFn(phi) { const s = Math.sin(phi); return Math.cos(phi) / Math.sqrt(1 - GE * GE * s * s); }
function tFn(phi) { const s = Math.sin(phi); return Math.tan(Math.PI / 4 - phi / 2) / ((1 - GE * s) / (1 + GE * s)) ** (GE / 2); }
const P1 = 49 * RAD, P2 = 77 * RAD, P0 = 49 * RAD, L0 = -95 * RAD;
const LCC_N = (Math.log(mFn(P1)) - Math.log(mFn(P2))) / (Math.log(tFn(P1)) - Math.log(tFn(P2)));
const LCC_F = mFn(P1) / (LCC_N * tFn(P1) ** LCC_N);
const RHO0 = GA * LCC_F * tFn(P0) ** LCC_N;

export function toCanadaLambert(lon, lat) {
  const rho = GA * LCC_F * tFn(lat * RAD) ** LCC_N, theta = LCC_N * (lon * RAD - L0);
  return [rho * Math.sin(theta), RHO0 - rho * Math.cos(theta)];
}

export function fromCanadaLambert(x, y) {
  const rho = Math.sign(LCC_N) * Math.hypot(x, RHO0 - y), theta = Math.atan2(x, RHO0 - y);
  const t = (rho / (GA * LCC_F)) ** (1 / LCC_N);
  let phi = Math.PI / 2 - 2 * Math.atan(t);
  for (let i = 0; i < 15; i++) {
    const s = Math.sin(phi);
    const next = Math.PI / 2 - 2 * Math.atan(t * ((1 - GE * s) / (1 + GE * s)) ** (GE / 2));
    if (Math.abs(next - phi) < 1e-14) { phi = next; break; }
    phi = next;
  }
  return [(theta / LCC_N + L0) / RAD, phi / RAD];
}
