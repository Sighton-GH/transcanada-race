/**
 * Long tables of whole numbers (a road's position every few metres) as short strings, exactly.
 * Each column is differenced once or twice, so that a smooth line leaves only small numbers, and
 * those are written as base-64 digits, five bits a digit, least first, as source maps do.
 * The scripts under scripts/hwy1 write them; the game reads them when a table is first asked for.
 */
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function packColumn(values: readonly number[], order: number): string {
  let v = [...values];
  for (let k = 0; k < order; k++) v = v.map((x, i) => i ? x - v[i - 1]! : x);
  let out = '';
  for (const x of v) {
    if (!Number.isSafeInteger(x) || Math.abs(x) > 1e9) throw new Error('Only whole numbers up to 1e9 can be packed');
    let u = x < 0 ? -2 * x - 1 : 2 * x;
    do { const digit = u % 32; u = Math.floor(u / 32); out += DIGITS[u ? digit + 32 : digit]; } while (u);
  }
  return out;
}

export function unpackColumn(text: string, order: number): number[] {
  const out: number[] = [];
  let u = 0, place = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i), digit = c > 96 ? c - 71 : c > 64 ? c - 65 : c > 47 ? c + 4 : c === 43 ? 62 : 63;
    u += (digit & 31) * place; place *= 32;
    if (digit < 32) { out.push(u % 2 ? -(u + 1) / 2 : u / 2); u = 0; place = 1; }
  }
  for (let k = 0; k < order; k++) for (let i = 1; i < out.length; i++) out[i]! += out[i - 1]!;
  return out;
}

/** Runs of equal values, `[value, how many]`. */
export function unpackRuns(runs: ReadonlyArray<readonly [number, number]>): number[] {
  return runs.flatMap(([value, count]) => new Array<number>(count).fill(value));
}
export function packRuns(values: readonly number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (const v of values) { const last = runs.at(-1); if (last && last[0] === v) last[1]++; else runs.push([v, 1]); }
  return runs;
}
