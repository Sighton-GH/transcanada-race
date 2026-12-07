import { sha256 } from './route';
export interface CriticalPackage { id: string; url: string; sha256: string; bytes: number; start: number; end: number }
export interface StreamingState { ready: boolean; missing: string[]; error?: string }
/** Bounded immutable cache. Collision readiness is explicit and never replaced with fake ground. */
export class WorldPackageCache {
  private readonly resident = new Map<string, { data: ArrayBuffer; touched: number; sha256: string }>();
  private readonly pending = new Map<string, { promise: Promise<ArrayBuffer>; sha256: string }>();
  private pinned = new Set<string>();
  private tick = 0;
  private generation = 0;
  usedBytes = 0;
  constructor(readonly budgetBytes = 64 * 1024 * 1024, private readonly fetcher: typeof fetch = fetch) {
    if (budgetBytes < 1 || !Number.isFinite(budgetBytes)) throw new Error('Invalid cache budget');
  }
  pin(ids: string[]): void { this.pinned = new Set(ids); }
  has(id: string): boolean { return this.resident.has(id); }
  async load(pkg: CriticalPackage): Promise<ArrayBuffer> {
    if (!pkg.id || !Number.isInteger(pkg.bytes) || pkg.bytes < 1 || !/^[a-f0-9]{64}$/.test(pkg.sha256)) throw new Error('Invalid package descriptor');
    const existing = this.resident.get(pkg.id);
    if (existing) { if (existing.sha256 !== pkg.sha256) throw new Error('Immutable package ID changed'); existing.touched = ++this.tick; return existing.data; }
    const pending = this.pending.get(pkg.id); if (pending) { if (pending.sha256 !== pkg.sha256) throw new Error('Immutable package ID changed'); return pending.promise; }
    if (pkg.bytes > this.budgetBytes) throw new Error('World package exceeds cache budget');
    const promise = this.fetchPackage(pkg, this.generation);
    this.pending.set(pkg.id, { promise, sha256: pkg.sha256 });
    try { return await promise; } finally { if (this.pending.get(pkg.id)?.promise === promise) this.pending.delete(pkg.id); }
  }
  private async fetchPackage(pkg: CriticalPackage, generation: number): Promise<ArrayBuffer> {
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(pkg.url) || pkg.url.includes('..')) throw new Error('Invalid package URL');
    const r = await this.fetcher(pkg.url);
    if (!r.ok) throw new Error(`Critical world package failed (${r.status}): ${pkg.id}`);
    const data = await r.arrayBuffer();
    if (data.byteLength !== pkg.bytes || await sha256(data) !== pkg.sha256) throw new Error(`World package integrity failure: ${pkg.id}`);
    if (generation !== this.generation) throw new Error('World package load cancelled');
    while (this.usedBytes + data.byteLength > this.budgetBytes) {
      const candidates = [...this.resident.entries()].filter(([id]) => !this.pinned.has(id)).sort((a, b) => a[1].touched - b[1].touched);
      const victim = candidates[0]; if (!victim) throw new Error('Pinned collision coverage exceeds cache budget');
      this.resident.delete(victim[0]); this.usedBytes -= victim[1].data.byteLength;
    }
    this.resident.set(pkg.id, { data, touched: ++this.tick, sha256: pkg.sha256 }); this.usedBytes += data.byteLength;
    return data;
  }
  /** Supply required collision packages around the car, not just visually loaded terrain. */
  readiness(packages: CriticalPackage[], chainage: number, speed: number, measuredLatencySeconds = 2): StreamingState {
    const horizon = Math.max(100, Math.abs(speed) * (measuredLatencySeconds + 2));
    const required = packages.filter(p => p.end >= chainage - 40 && p.start <= chainage + horizon).sort((a, b) => a.start - b.start);
    const missing = required.filter(p => !this.has(p.id)).map(p => p.id);
    if (!required.length || required[0]!.start > chainage || required[required.length - 1]!.end < chainage) return { ready: false, missing, error: 'No critical route coverage at vehicle position' };
    for (let i = 1; i < required.length; i++) if (required[i]!.start > required[i - 1]!.end + 0.01) return { ready: false, missing, error: 'Gap in critical route coverage' };
    this.pin(required.map(p => p.id));
    return { ready: missing.length === 0, missing };
  }
  clear(): void { this.generation++; this.pending.clear(); this.resident.clear(); this.usedBytes = 0; this.pinned.clear(); }
}
