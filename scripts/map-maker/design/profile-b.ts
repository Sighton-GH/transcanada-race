export function least(z: number[]) {
  const h = z.slice();
  for (let pass = 0; pass < 48; pass++)
    for (let i = 1; i < h.length - 1; i++) {
      h[i] = (z[i] + 8 * (h[i - 1] + h[i + 1])) / 17;
    }
  return h;
}
