/** Serializable deterministic PRNG. No wall-clock or Math.random dependency. */
export function nextRandom(seed: number): [number, number] {
  let x = (seed >>> 0) || 0x6d2b79f5;
  x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
  return [x >>> 0, (x >>> 0) / 0x100000000];
}
export const clamp = (value: number, minimum: number, maximum: number): number => Math.min(maximum, Math.max(minimum, value));
export function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) throw new Error(`${name} must be finite`);
}
export function assertStep(dt: number): void {
  if (!Number.isFinite(dt) || dt < 0 || dt > 0.1 + Number.EPSILON) throw new Error('Campaign requires a fixed step between 0 and 0.1 seconds');
}
