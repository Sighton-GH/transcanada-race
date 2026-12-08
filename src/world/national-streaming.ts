import { LocalFrame } from './geodesy';
import type { Geodetic, RigidFrameTransform } from './geodesy';
import { assertNationalSeam, nationalCollisionBlockers, parseNationalManifest, readNationalPackage } from './national-data';
import type { NationalManifest, NationalTileData, NationalTileDescriptor } from './national-data';

export interface NationalDemand {
  chainage: number;
  /** Signed velocity along canonical route, in metres/second. */
  velocityMps: number;
  latencySeconds: number;
  /** Conservative deceleration available under the actual surface/weather rules. */
  brakingDecelerationMps2: number;
}
export interface NationalInstalledTile {
  tileId: string;
  sourceContentSha256: string;
  /** Installer-accounted CPU/GPU/collision allocation, not a browser heap measurement. */
  residentBytes: number;
  /** Remove the actual installed collision and visual resources. Must be idempotent. */
  dispose(): void;
}
export interface NationalStagedTile {
  tileId: string;
  sourceContentSha256: string;
  residentBytes: number;
  /** Synchronous: install all actual resources or throw, with discard able to undo a partial commit. */
  commit(): NationalInstalledTile;
  /** Idempotent cleanup of an uncommitted or partially committed stage. */
  discard(): void;
}
export interface NationalInstallationContext {
  frame: LocalFrame;
  generation: number;
  signal: AbortSignal;
  maximumResidentBytes: number;
}
export interface NationalInstaller {
  /** Preparation may be asynchronous; it must not add colliders to the live world. */
  prepare(tile: Readonly<NationalTileData>, context: NationalInstallationContext): Promise<NationalStagedTile>;
}
export interface NationalRebaseContext {
  oldFrame: LocalFrame;
  newFrame: LocalFrame;
  installed: readonly NationalInstalledTile[];
}
export interface NationalRebaseTransaction {
  /** Apply the full rigid transform to all bodies, render geometry and coordinate-dependent state. */
  commit(): void;
  /** Restore the exact previous state after any partial commit failure. */
  rollback(): void;
}
export interface NationalRebaseAdapter {
  /** Synchronous preparation must leave the current world untouched. */
  prepare(transform: RigidFrameTransform, context: NationalRebaseContext): NationalRebaseTransaction;
}
export interface NationalStreamingOptions {
  origin: Geodetic;
  resolveUrl(tile: Readonly<NationalTileDescriptor>): string;
  installer: NationalInstaller;
  fetcher?: typeof fetch;
  maximumResidentTiles?: number;
  /** Conservative source-data allowance: compressed bytes + four times JSON bytes. */
  sourceBudgetBytes?: number;
  installedBudgetBytes?: number;
  maximumInstalledBytesPerTile?: number;
  maximumCompressedBytes?: number;
  maximumContentBytes?: number;
  retentionMetres?: number;
}
export interface NationalReadiness {
  ready: boolean;
  generation: number;
  requiredTileIds: string[];
  missingCollisionIds: string[];
  blockers: Record<string, string[]>;
  fatalError?: string;
}
interface Resident {
  descriptor: Readonly<NationalTileDescriptor>;
  data: Readonly<NationalTileData>;
  accountedBytes: number;
  touched: number;
  installed?: NationalInstalledTile;
}
interface PendingReservation { sourceBytes: number; installationBytes: number; tileCount: number }
function positive(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`Invalid ${label}`);
  return value;
}
/**
 * Bounded national source loading with a separate, transactional collision state.
 * It deliberately cannot install the committed Ottawa-v2 candidates: their road,
 * structure, town and collision acceptance flags remain false. No fallback ground.
 */
export class NationalStreamingCoordinator {
  readonly manifest: Readonly<NationalManifest>;
  private currentFrame: LocalFrame;
  private readonly residents = new Map<string, Resident>();
  private readonly reservations = new Set<PendingReservation>();
  private readonly controllers = new Set<AbortController>();
  private readonly maximumResidentTiles: number;
  private readonly sourceBudgetBytes: number;
  private readonly installedBudgetBytes: number;
  private readonly maximumInstalledBytesPerTile: number;
  private readonly retentionMetres: number;
  private committedPins = new Set<string>();
  private requestedPins = new Set<string>();
  private generation = 0;
  private tick = 0;
  private closed = false;
  private rebasing = false;
  private fatalError: string | undefined;
  private activePreparation: { key: string; generation: number; promise: Promise<NationalReadiness> } | undefined;
  constructor(manifest: unknown, private readonly options: NationalStreamingOptions) {
    this.manifest = parseNationalManifest(manifest);
    this.currentFrame = new LocalFrame(options.origin);
    this.maximumResidentTiles = positive(options.maximumResidentTiles ?? 6, 'national tile count bound');
    this.sourceBudgetBytes = positive(options.sourceBudgetBytes ?? 16 * 1024 * 1024, 'national source byte budget');
    this.installedBudgetBytes = positive(options.installedBudgetBytes ?? 96 * 1024 * 1024, 'national installed byte budget');
    this.maximumInstalledBytesPerTile = positive(options.maximumInstalledBytesPerTile ?? 32 * 1024 * 1024, 'national per-tile installed byte bound');
    this.retentionMetres = options.retentionMetres ?? 200;
    if (!Number.isFinite(this.retentionMetres) || this.retentionMetres < 1 || this.maximumInstalledBytesPerTile > this.installedBudgetBytes) throw new Error('Invalid national collision allocation bounds');
  }
  get frame(): LocalFrame { return this.currentFrame; }
  get residentTileCount(): number { return this.residents.size; }
  get installedTileCount(): number { return [...this.residents.values()].filter(v => v.installed).length; }
  get accountedSourceBytes(): number { return [...this.residents.values()].reduce((sum, v) => sum + v.accountedBytes, 0) + [...this.reservations].reduce((sum, v) => sum + v.sourceBytes, 0); }
  get accountedInstalledBytes(): number { return [...this.residents.values()].reduce((sum, v) => sum + (v.installed?.residentBytes ?? 0), 0) + [...this.reservations].reduce((sum, v) => sum + v.installationBytes, 0); }
  get pendingOperationCount(): number { return this.reservations.size; }
  get loadedIds(): string[] { return [...this.residents.keys()]; }
  get installedIds(): string[] { return [...this.residents].filter(([, v]) => v.installed).map(([id]) => id); }
  data(id: string): Readonly<NationalTileData> | undefined { return this.residents.get(id)?.data; }
  private assertOpen(): void {
    if (this.closed) throw new Error('National coordinator is disposed');
    if (this.fatalError) throw new Error(this.fatalError);
    if (this.rebasing) throw new Error('National frame transaction is in progress');
  }
  required(demand: NationalDemand): readonly Readonly<NationalTileDescriptor>[] {
    const { chainage, velocityMps, latencySeconds, brakingDecelerationMps2 } = demand;
    if (![chainage, velocityMps, latencySeconds, brakingDecelerationMps2].every(Number.isFinite) || chainage < 0 || chainage > this.manifest.canonicalLengthMetres || latencySeconds < 0 || brakingDecelerationMps2 <= 0) throw new Error('Invalid national streaming demand');
    const speed = Math.abs(velocityMps);
    const stoppingDistance = speed * speed / (2 * brakingDecelerationMps2);
    const ahead = Math.max(this.retentionMetres, stoppingDistance + speed * (latencySeconds + 2) + this.retentionMetres);
    const from = Math.max(0, chainage - (velocityMps < 0 ? ahead : this.retentionMetres));
    const to = Math.min(this.manifest.canonicalLengthMetres, chainage + (velocityMps < 0 ? this.retentionMetres : ahead));
    return this.manifest.tiles.filter(tile => tile.endChainage >= from && tile.startChainage <= to);
  }
  readiness(demand: NationalDemand): NationalReadiness {
    const required = this.required(demand), blockers: Record<string, string[]> = {};
    for (const tile of required) {
      const resident = this.residents.get(tile.id);
      if (resident) {
        const reasons = nationalCollisionBlockers(this.manifest, tile, resident.data);
        if (reasons.length) blockers[tile.id] = reasons;
      }
    }
    const missingCollisionIds = required.filter(tile => !this.residents.get(tile.id)?.installed).map(tile => tile.id);
    return { ready: !this.closed && !this.fatalError && !this.rebasing && required.length > 0 && missingCollisionIds.length === 0, generation: this.generation, requiredTileIds: required.map(tile => tile.id), missingCollisionIds, blockers, ...(this.fatalError ? { fatalError: this.fatalError } : {}) };
  }
  canAdvance(demand: NationalDemand): boolean { return this.readiness(demand).ready; }
  private sourceCost(tile: Readonly<NationalTileDescriptor>): number { return tile.bytes + tile.contentBytes * 4; }
  private pinned(id: string): boolean { return this.committedPins.has(id) || this.requestedPins.has(id); }
  private evict(id: string): void {
    const resident = this.residents.get(id);
    if (!resident) return;
    try { resident.installed?.dispose(); } catch (error) {
      this.fatalError = `National collision disposal failed: ${id}`;
      throw new AggregateError([error], this.fatalError);
    }
    this.residents.delete(id);
  }
  private makeRoom(sourceBytes: number, tileCount: number, installationBytes = 0): void {
    const over = () => this.accountedSourceBytes + sourceBytes > this.sourceBudgetBytes || this.residents.size + [...this.reservations].reduce((sum, r) => sum + r.tileCount, 0) + tileCount > this.maximumResidentTiles || this.accountedInstalledBytes + installationBytes > this.installedBudgetBytes;
    while (over()) {
      const victim = [...this.residents].filter(([id]) => !this.pinned(id)).sort((a, b) => a[1].touched - b[1].touched)[0];
      if (!victim) throw new Error('Pinned national collision coverage or pending operations exceed the configured budget');
      this.evict(victim[0]);
    }
  }
  private assertCurrent(generation: number, signal: AbortSignal): void {
    if (this.closed || signal.aborted || generation !== this.generation) throw new DOMException('National operation cancelled', 'AbortError');
    if (this.fatalError) throw new Error(this.fatalError);
  }
  private invalidatePending(): void {
    this.generation++;
    this.activePreparation = undefined;
    for (const controller of this.controllers) controller.abort();
  }
  private checkSeams(tile: Readonly<NationalTileData>): void {
    const index = this.manifest.tiles.findIndex(t => t.id === tile.id);
    const before = this.manifest.tiles[index - 1], after = this.manifest.tiles[index + 1];
    const left = before && this.residents.get(before.id), right = after && this.residents.get(after.id);
    if (left) assertNationalSeam(left.data, tile);
    if (right) assertNationalSeam(tile, right.data);
  }
  private async load(descriptor: Readonly<NationalTileDescriptor>, generation: number, signal: AbortSignal): Promise<Resident> {
    this.assertCurrent(generation, signal);
    const existing = this.residents.get(descriptor.id);
    if (existing) { existing.touched = ++this.tick; return existing; }
    const sourceBytes = this.sourceCost(descriptor);
    this.makeRoom(sourceBytes, 1);
    const reservation = { sourceBytes, installationBytes: 0, tileCount: 1 };
    this.reservations.add(reservation);
    try {
      const data = await readNationalPackage(descriptor, this.manifest, this.options.resolveUrl(descriptor), { fetcher: this.options.fetcher, signal, maximumCompressedBytes: this.options.maximumCompressedBytes, maximumContentBytes: this.options.maximumContentBytes });
      this.assertCurrent(generation, signal);
      this.checkSeams(data);
      const resident = { descriptor, data, accountedBytes: sourceBytes, touched: ++this.tick };
      this.residents.set(descriptor.id, resident);
      return resident;
    } finally { this.reservations.delete(reservation); }
  }
  private validAllocation(value: NationalStagedTile | NationalInstalledTile, descriptor: Readonly<NationalTileDescriptor>): boolean {
    return value?.tileId === descriptor.id && value.sourceContentSha256 === descriptor.contentSha256 && Number.isSafeInteger(value.residentBytes) && value.residentBytes > 0 && value.residentBytes <= this.maximumInstalledBytesPerTile;
  }
  private async install(resident: Resident, generation: number, signal: AbortSignal): Promise<void> {
    if (resident.installed || nationalCollisionBlockers(this.manifest, resident.descriptor, resident.data).length) return;
    this.assertCurrent(generation, signal);
    this.makeRoom(0, 0, this.maximumInstalledBytesPerTile);
    const reservation = { sourceBytes: 0, installationBytes: this.maximumInstalledBytesPerTile, tileCount: 0 };
    this.reservations.add(reservation);
    let stage: NationalStagedTile | undefined, installed: NationalInstalledTile | undefined;
    let committed = false;
    try {
      stage = await this.options.installer.prepare(resident.data, { frame: this.currentFrame, generation, signal, maximumResidentBytes: this.maximumInstalledBytesPerTile });
      this.assertCurrent(generation, signal);
      if (!this.validAllocation(stage, resident.descriptor) || typeof stage.commit !== 'function' || typeof stage.discard !== 'function') throw new Error('Invalid staged national collision allocation');
      installed = stage.commit();
      this.assertCurrent(generation, signal);
      if (!this.validAllocation(installed, resident.descriptor) || typeof installed.dispose !== 'function' || installed.residentBytes !== stage.residentBytes) throw new Error('Invalid committed national collision allocation');
      resident.installed = installed;
      committed = true;
    } catch (error) {
      const errors: unknown[] = [error];
      if (!committed) {
        try { installed?.dispose?.(); } catch (cleanup) { errors.push(cleanup); }
        try { stage?.discard?.(); } catch (cleanup) { errors.push(cleanup); }
      }
      if (errors.length > 1) {
        this.fatalError = `National installation rollback failed: ${resident.descriptor.id}`;
        throw new AggregateError(errors, this.fatalError);
      }
      throw error;
    } finally { this.reservations.delete(reservation); }
  }
  /** A new demand supersedes asynchronous work, while the last installed near coverage stays pinned. */
  async prepareCoverage(demand: NationalDemand): Promise<NationalReadiness> {
    this.assertOpen();
    const required = this.required(demand);
    const key = required.map(tile => tile.id).join(':');
    if (this.activePreparation?.key === key && this.activePreparation.generation === this.generation) return this.activePreparation.promise;
    if (!this.activePreparation && required.length === this.committedPins.size && required.every(tile => this.committedPins.has(tile.id)) && this.canAdvance(demand)) return this.readiness(demand);
    const union = new Set([...this.committedPins, ...required.map(tile => tile.id)]);
    const unionCost = this.manifest.tiles.filter(tile => union.has(tile.id)).reduce((sum, tile) => sum + this.sourceCost(tile), 0);
    if (union.size > this.maximumResidentTiles || unionCost > this.sourceBudgetBytes) throw new Error('Requested and pinned national coverage exceed the configured budget');
    this.invalidatePending();
    const generation = this.generation, controller = new AbortController();
    this.controllers.add(controller);
    this.requestedPins = new Set(required.map(tile => tile.id));
    // Defer work by one microtask so an immediate repeated frame request observes
    // the same in-flight generation before even the first fetch can start.
    const promise = Promise.resolve().then(() => this.prepareRequired(required, demand, generation, controller));
    this.activePreparation = { key, generation, promise };
    try { return await promise; } finally {
      if (this.activePreparation?.promise === promise) this.activePreparation = undefined;
    }
  }
  private async prepareRequired(required: readonly Readonly<NationalTileDescriptor>[], demand: NationalDemand, generation: number, controller: AbortController): Promise<NationalReadiness> {
    try {
      // Load and validate every adjoining seam before committing any new collision.
      const entries: Resident[] = [];
      for (const tile of required) entries.push(await this.load(tile, generation, controller.signal));
      for (const entry of entries) await this.install(entry, generation, controller.signal);
      this.assertCurrent(generation, controller.signal);
      const state = this.readiness(demand);
      if (state.ready) {
        this.committedPins = new Set(state.requiredTileIds);
        for (const id of [...this.residents.keys()]) if (!this.pinned(id)) this.evict(id);
      }
      return state;
    } finally { this.controllers.delete(controller); }
  }
  /** Call at a simulation tick boundary. No callback may asynchronously finish a partial rebase. */
  rebase(origin: Geodetic, adapter: NationalRebaseAdapter): RigidFrameTransform {
    this.assertOpen();
    const oldFrame = this.currentFrame, newFrame = new LocalFrame(origin), transform = oldFrame.transformTo(newFrame);
    this.invalidatePending();
    this.rebasing = true;
    let transaction: NationalRebaseTransaction | undefined;
    try {
      transaction = adapter.prepare(transform, { oldFrame, newFrame, installed: [...this.residents.values()].flatMap(value => value.installed ? [value.installed] : []) });
      if (!transaction || typeof transaction.commit !== 'function' || typeof transaction.rollback !== 'function') throw new Error('Invalid national frame transaction');
      const result: unknown = transaction.commit();
      if (result && typeof result === 'object' && 'then' in result) {
        this.fatalError = 'Asynchronous national frame commit is unsupported; collision state is unavailable';
        throw new Error(this.fatalError);
      }
      this.currentFrame = newFrame;
      return transform;
    } catch (error) {
      if (transaction && typeof transaction.rollback === 'function') {
        try { transaction.rollback(); } catch (rollbackError) {
          this.fatalError = 'National frame rollback failed; collision state is unavailable';
          throw new AggregateError([error, rollbackError], this.fatalError);
        }
      }
      throw error;
    } finally { this.rebasing = false; }
  }
  /** Cancels in-flight work and attempts every resource cleanup even after one disposer fails. */
  clear(): void {
    if (this.rebasing) throw new Error('Cannot clear during a national frame transaction');
    this.invalidatePending();
    this.committedPins.clear(); this.requestedPins.clear();
    const errors: unknown[] = [];
    for (const id of [...this.residents.keys()]) try { this.evict(id); } catch (error) { errors.push(error); }
    if (errors.length) throw new AggregateError(errors, 'National resource cleanup incomplete');
    // A failed frame rollback may have changed dynamic bodies that this package
    // cache does not own. Cleanup cannot certify their coordinates; create a new
    // coordinator/world from a known snapshot after such an unrecoverable error.
  }
  dispose(): void { this.closed = true; this.clear(); }
}
