/**
 * Wear for the surfaces of the roadworks and crash scenes: one small tiling picture of grain, stains, pits and dust,
 * laid over concrete, soil and paint in metres (Shapes writes the second texture coordinates).
 * As the engine's detail map reads it: red shades the colour, blue the roughness, alpha and green tilt the surface.
 */
/** Repeatable smooth noise on a grid that joins with itself, 0 to 1. */
function tiled(cells: number, seed: number): (u: number, v: number) => number {
  const grid = new Float32Array(cells * cells); let a = seed >>> 0; for (let i = 0; i < grid.length; i++) { a = Math.imul(a ^ (a >>> 15), 0x2c1b3c6d) + 0x9e3779b9 >>> 0; a = Math.imul(a ^ (a >>> 12), 0x297a2d39) >>> 0; grid[i] = ((a ^ (a >>> 15)) >>> 0) / 0x100000000; }
  return (u, v) => { const x = u * cells, y = v * cells, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), at = (p: number, q: number) => grid[((q % cells + cells) % cells) * cells + (p % cells + cells) % cells]!; return (at(i, j) * (1 - sx) + at(i + 1, j) * sx) * (1 - sy) + (at(i, j + 1) * (1 - sx) + at(i + 1, j + 1) * sx) * sy; };
}
/** The part of the picture that changes nothing, for glass and lamps. */
export const PLAIN_UV: readonly [number, number] = [.5, .5];
export function wearPixels(size: number, holes: boolean): Uint8Array {
  const data = new Uint8Array(size * size * 4), height = new Float32Array(size * size), layers = ([[4, 3], [9, 11], [19, 23], [41, 5], [83, 29]] as const).map(([cells, seed]) => tiled(cells, seed)), stain = tiled(6, 77), pits = new Float32Array(size * size);
  // Small round holes, as air leaves in cast concrete, where chance puts them.
  if (holes) { const jitter = tiled(64, 91), px = size / 256; for (let k = 0; k < 170; k++) { const cx = jitter(k * .618 % 1, .13) * 7919 % 1 * size, cy = jitter(.71, k * .754 % 1) * 6101 % 1 * size, r = (.45 + ((k * k % 13) / 13) ** 2 * 1.5) * px; for (let y = -Math.ceil(r); y <= r; y++) for (let x = -Math.ceil(r); x <= r; x++) { const i = ((Math.floor(cy) + y + size) % size) * size + (Math.floor(cx) + x + size) % size; pits[i] = Math.max(pits[i]!, Math.min(1, (r - Math.hypot(x, y)) / px + .3)); } } }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = y * size + x; let sum = 0, weight = 0; layers.forEach((f, k) => { const w = [1, .8, .7, .6, .55][k]!; sum += (f(u, v) - .5) * w; weight += w; });
    const n = sum / weight * 2.2, pit = pits[i]!, calm = Math.min(1, Math.max(0, Math.hypot(u - .5, v - .5) * size - 7) / 14);
    height[i] = (n * .5 - pit * .55) * calm; data[i * 4] = Math.round(255 * (.5 + calm * Math.max(-.32, Math.min(.2, n * .27 + (stain(u, v) - .5) * .1 - pit * .13))));
    data[i * 4 + 2] = Math.round(255 * (.5 + calm * Math.max(-.3, Math.min(.3, n * .3 - (stain(u, v) - .5) * .3))));
  }
  const at = (x: number, y: number) => height[((y + size) % size) * size + (x + size) % size]!, steep = size / 256 * 2.2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const nx = (at(x - 1, y) - at(x + 1, y)) * steep, ny = (at(x, y - 1) - at(x, y + 1)) * steep, l = Math.hypot(nx, ny, 1), i = (y * size + x) * 4; data[i + 3] = Math.round(255 * (.5 + nx / l / 2)); data[i + 1] = Math.round(255 * (.5 + ny / l / 2)); }
  return data;
}
