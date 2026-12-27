type Station = readonly [number, number | null, number | null];
const profiles = new WeakMap<readonly Station[], readonly Station[]>();

/** Fit once across tile boundaries. Follow the lower envelope downstream.
 * Do not join reaches across missing elevation data or raise a surveyed low bank. */
export function riverProfile(rows: readonly Station[]): readonly Station[] {
  const cached = profiles.get(rows);
  if (cached) return cached;
  const out = rows.slice();
  for (let start = 0; start < rows.length;) {
    if (rows[start]![1] === null) { start++; continue; }
    let end = start + 1;
    while (end < rows.length && rows[end]![1] !== null) end++;
    const reverse = rows[start]![1]! < rows[end - 1]![1]!;
    let ceiling = Infinity;
    for (let k = 0; k < end - start; k++) {
      const i = reverse ? end - 1 - k : start + k;
      const [at, height, channel] = rows[i]!;
      ceiling = Math.min(ceiling, height!);
      out[i] = [at, ceiling, channel];
    }
    start = end;
  }
  profiles.set(rows, out);
  return out;
}
