import type { XY } from './types.ts';
const rad = Math.PI / 180, major = 6378137, f = 1 / 298.257223563, minor = major * (1 - f);
interface Origin {
  lat: number;
  lon: number;
}
function series(cos2: number) {
  const u = cos2 * (major * major - minor * minor) / (minor * minor);
  return [1 + u / 16384 * (4096 + u * (-768 + u * (320 - 175 * u))), u / 1024 * (256 + u * (-128 + u * (74 - 47 * u)))];
}
function correction(b: number, sigma: number, mid: number) {
  const x = Math.cos(mid), s = Math.sin(sigma), c = Math.cos(sigma);
  return b * s * (x + b / 4 * (c * (2 * x * x - 1) - b / 6 * x * (4 * s * s - 3) * (4 * x * x - 3)));
}
function longitude(cos2: number, sin: number, sigma: number, mid: number) {
  const c = f / 16 * cos2 * (4 + f * (4 - 3 * cos2)), x = Math.cos(mid);
  return (1 - c) * f * sin * (sigma + c * Math.sin(sigma) * (x + c * Math.cos(sigma) * (2 * x * x - 1)));
}
// Vincenty direct and inverse for a regional azimuthal equidistant frame.
export function unproject(x: number, y: number, o: Origin, height = 0) {
  const distance = Math.hypot(x, y);
  if (!distance)
    return { lon: o.lon, lat: o.lat, height };
  const u = Math.atan((1 - f) * Math.tan(o.lat * rad)), s = Math.sin(u), c = Math.cos(u), east = x / distance, north = y / distance;
  const sigma1 = Math.atan2(Math.tan(u), north), sin = c * east, cos2 = 1 - sin * sin;
  const [a, b] = series(cos2), arc = distance / (minor * a);
  let sigma = arc;
  for (let i = 0; i < 6; i++)
    sigma = arc + correction(b, sigma, 2 * sigma1 + sigma);
  const S = Math.sin(sigma), C = Math.cos(sigma), v = s * S - c * C * north;
  const lat = Math.atan2(s * C + c * S * north, (1 - f) * Math.hypot(sin, v)) / rad;
  const dl = Math.atan2(S * east, c * C - s * S * north) - longitude(cos2, sin, sigma, 2 * sigma1 + sigma);
  return { lon: (o.lon + dl / rad + 540) % 360 - 180, lat, height };
}
export function forward(lon: number, lat: number, o: Origin): XY {
  const u = Math.atan((1 - f) * Math.tan(o.lat * rad)), v = Math.atan((1 - f) * Math.tan(lat * rad));
  const s = Math.sin(u), c = Math.cos(u), t = Math.sin(v), d = Math.cos(v);
  const L = ((lon - o.lon + 540) % 360 - 180) * rad;
  let lambda = L;
  for (let i = 0; i < 16; i++) {
    const x = d * Math.sin(lambda), y = c * t - s * d * Math.cos(lambda), sinSigma = Math.hypot(x, y);
    if (!sinSigma)
      return [0, 0];
    const cosSigma = s * t + c * d * Math.cos(lambda), sigma = Math.atan2(sinSigma, cosSigma);
    const sin = c * x / sinSigma, cos2 = Math.max(0, 1 - sin * sin);
    const mid = Math.acos(Math.max(-1, Math.min(1, cos2 > 1e-12 ? cosSigma - 2 * s * t / cos2 : 0)));
    const next = L + longitude(cos2, sin, sigma, mid);
    if (Math.abs(next - lambda) < 1e-13) {
      const [a, b] = series(cos2), scale = minor * a * (sigma - correction(b, sigma, mid)) / sinSigma;
      return [scale * x, scale * y];
    }
    lambda = next;
  }
  throw Error('Move the projection origin closer to the road');
}
