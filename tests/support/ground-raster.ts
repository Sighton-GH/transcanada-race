/** A small software renderer for the drawn ground: what a camera sees, triangle by triangle, with the game's back-face culling. */
import { deflateSync } from 'node:zlib';
import type { Vec3 } from '../../src/world/geodesy';
import type { DrawnTile } from './ground-tiles';

export interface View { eye: Vec3; target: Vec3; fovDeg: number; width: number; height: number }
export interface Raster { width: number; height: number; depth: Float32Array; kind: Int16Array; shade: Float32Array;
  /** The nearest triangle is seen from behind (a one-sided sheet seen from its open side). */
  back: Uint8Array;
  /** Elevation of each pixel's ray (radians, up positive). */
  elevation: Float32Array; kinds: string[] }

/** Kinds drawn from both sides. */
const TWO_SIDED = new Set(['building', 'roof']);
export function raster(tiles: readonly DrawnTile[], view: View, only?: (kind: string) => boolean): Raster {
  const { eye, target, width: W, height: H } = view, kinds: string[] = [];
  let fx = target.x - eye.x, fy = target.y - eye.y, fz = target.z - eye.z; const fl = Math.hypot(fx, fy, fz); fx /= fl; fy /= fl; fz /= fl;
  let rx = fz, rz = -fx; const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
  const ux = fy * rz, uy = fz * rx - fx * rz, uz = -fy * rx, s = 1 / Math.tan(view.fovDeg * Math.PI / 360), scale = H / 2 * s;
  const depth = new Float32Array(W * H).fill(0), kind = new Int16Array(W * H).fill(-1), shade = new Float32Array(W * H), back = new Uint8Array(W * H);
  // Culled depth for what is drawn; and the nearest back face of the ground, to spot open sheets.
  const backDepth = new Float32Array(W * H);
  const near = .1;
  for (const tile of tiles) for (const surface of tile.surfaces) {
    if (only && !only(surface.kind)) continue;
    let k = kinds.indexOf(surface.kind); if (k < 0) k = kinds.push(surface.kind) - 1;
    const p = surface.positions, n = p.length / 3, cx = new Float64Array(n), cy = new Float64Array(n), cz = new Float64Array(n);
    const ox = tile.anchor.x - eye.x, oy = tile.anchor.y - eye.y, oz = tile.anchor.z - eye.z;
    for (let i = 0; i < n; i++) {
      const x = p[i * 3]! + ox, y = p[i * 3 + 1]! + oy, z = p[i * 3 + 2]! + oz;
      cx[i] = x * rx + z * rz; cy[i] = x * ux + y * uy + z * uz; cz[i] = x * fx + y * fy + z * fz;
    }
    const idx = surface.indices, two = TWO_SIDED.has(surface.kind);
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t]!, b = idx[t + 1]!, c = idx[t + 2]!;
      if (cz[a]! < near && cz[b]! < near && cz[c]! < near) continue;
      const wx = (i: number) => p[i * 3]! + ox, wy = (i: number) => p[i * 3 + 1]! + oy, wz = (i: number) => p[i * 3 + 2]! + oz;
      const abx = wx(b) - wx(a), aby = wy(b) - wy(a), abz = wz(b) - wz(a), acx = wx(c) - wx(a), acy = wy(c) - wy(a), acz = wz(c) - wz(a);
      const nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx, nl = Math.hypot(nx, ny, nz); if (nl < 1e-9) continue;
      const front = -(nx * wx(a) + ny * wy(a) + nz * wz(a)) > 0;
      const light = .35 + .65 * Math.max(0, (nx * .45 + ny * .75 + nz * .3) / nl * (front ? 1 : -1));
      // Clip against the near plane.
      let poly = [a, b, c].map(i => [cx[i]!, cy[i]!, cz[i]!] as [number, number, number]);
      if (poly.some(q => q[2] < near)) {
        const out: Array<[number, number, number]> = [];
        for (let i = 0; i < poly.length; i++) { const q = poly[i]!, r = poly[(i + 1) % poly.length]!; if (q[2] >= near) out.push(q); if (q[2] >= near !== r[2] >= near) { const u = (near - q[2]) / (r[2] - q[2]); out.push([q[0] + (r[0] - q[0]) * u, q[1] + (r[1] - q[1]) * u, near]); } }
        poly = out;
      }
      for (let v = 1; v + 1 < poly.length; v++) {
        const tri = [poly[0]!, poly[v]!, poly[v + 1]!].map(q => [W / 2 + q[0] / q[2] * scale, H / 2 - q[1] / q[2] * scale, 1 / q[2]] as const);
        const [A, B, C] = tri as [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
        const det = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]); if (Math.abs(det) < 1e-12) continue;
        const x0 = Math.max(0, Math.ceil(Math.min(A[0], B[0], C[0]) - .5)), x1 = Math.min(W - 1, Math.floor(Math.max(A[0], B[0], C[0]) - .5));
        const y0 = Math.max(0, Math.ceil(Math.min(A[1], B[1], C[1]) - .5)), y1 = Math.min(H - 1, Math.floor(Math.max(A[1], B[1], C[1]) - .5));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const px = x + .5, py = y + .5, u = ((B[1] - C[1]) * (px - C[0]) + (C[0] - B[0]) * (py - C[1])) / det, w = ((C[1] - A[1]) * (px - C[0]) + (A[0] - C[0]) * (py - C[1])) / det, q = 1 - u - w;
          if (u < -1e-9 || w < -1e-9 || q < -1e-9) continue;
          const d = u * A[2] + w * B[2] + q * C[2], at = y * W + x;
          if (front || two) { if (d > depth[at]!) { depth[at] = d; kind[at] = k; shade[at] = light; } }
          else if (d > backDepth[at]!) backDepth[at] = d;
        }
      }
    }
  }
  const elevation = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const at = y * W + x, a = (x + .5 - W / 2) / scale, b = (H / 2 - y - .5) / scale;
    const dx = fx + rx * a + ux * b, dy = fy + uy * b, dz = fz + rz * a + uz * b;
    elevation[at] = Math.atan2(dy, Math.hypot(dx, dz));
    if (backDepth[at]! > depth[at]! * 1.0005 + 1e-9) back[at] = 1;
  }
  return { width: W, height: H, depth, kind, shade, back, elevation, kinds };
}

const COLOUR: Record<string, [number, number, number]> = { terrain: [120, 150, 80], road: [95, 95, 100], shoulder: [190, 160, 110], barrier: [215, 215, 210], structure: [185, 180, 175], rail: [140, 160, 190], building: [170, 110, 90], roof: [120, 70, 60], sign: [30, 120, 60], 'sign-metal': [150, 150, 150], 'water-silty': [60, 110, 150], 'water-clear': [60, 110, 150], 'water-sea': [60, 110, 150] };
/** PNG of a raster: magenta where a ray below the horizon meets nothing, red where it passes the open side of a sheet. */
export function png(r: Raster, gap = 2): Buffer {
  void gap;
  const raw = Buffer.alloc((r.width * 3 + 1) * r.height);
  for (let y = 0; y < r.height; y++) for (let x = 0; x < r.width; x++) {
    const at = y * r.width + x, o = y * (r.width * 3 + 1) + 1 + x * 3;
    let c: [number, number, number];
    if (r.kind[at]! < 0) c = r.elevation[at]! < -.02 ? [255, 0, 255] : [170, 200, 235];
    else { const base = COLOUR[r.kinds[r.kind[at]!]!] ?? [255, 255, 0], haze = Math.min(.6, .0006 / Math.max(1e-6, r.depth[at]!)); c = base.map((v, k) => v * r.shade[at]! * (1 - haze) + [170, 200, 235][k]! * haze) as [number, number, number]; }
    if (r.back[at]) c = [c[0] * .4 + 150, c[1] * .4, c[2] * .4];
    raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2];
  }
  return encode(raw, r.width, r.height);
}
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function encode(raw: Buffer, width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => { const body = Buffer.concat([Buffer.from(type), data]); let c = 0xffffffff; for (const b of body) c = CRC[(c ^ b) & 255]! ^ (c >>> 8); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
