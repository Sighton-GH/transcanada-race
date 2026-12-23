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
  /** Additional live-body intervals in the same route chainage frame. */
  actorSpans?: readonly NationalOccupiedSpan[];
}
export interface NationalOccupiedSpan {
  startChainage: number;
  endChainage: number;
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
  allowDevelopmentPilot?: boolean;
  /**
   * Reads one tile in place of readNationalPackage (a joined race route reads each section's
   * tile from its own package and returns it at joined chainage, see world-streaming-pilot.ts).
   */
  readTile?(descriptor: Readonly<NationalTileDescriptor>, manifest: Readonly<NationalManifest>, url: string, options: { fetcher?: typeof fetch; signal: AbortSignal; maximumCompressedBytes?: number; maximumContentBytes?: number }): Promise<Readonly<NationalTileData>>;
  /** Chainages where two packages of a joined route meet: their tiles' edges need not match there. */
  sectionJoins?: readonly number[];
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
interface CleanupLease { label: string; cleanup(): void; reservation: PendingReservation }
type StageOwnership = 'none' | 'stage' | 'installed' | 'transferred' | 'retained' | 'released';
interface StageRecord {
  resident: Resident;
  reservation: PendingReservation;
  discard?: () => void;
  stage?: NationalStagedTile;
  committed?: NationalInstalledTile;
  ownership: StageOwnership;
}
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
  private readonly cleanupLeases = new Set<CleanupLease>();
  private readonly controllers = new Set<AbortController>();
  private readonly maximumResidentTiles: number;
  private readonly sourceBudgetBytes: number;
  private readonly installedBudgetBytes: number;
  private readonly maximumInstalledBytesPerTile: number;
  private readonly retentionMetres: number;
  /** Installed size of every tile staged so far. */
  private readonly installedSizes = new Map<string, number>();
  private committedPins = new Set<string>();
  private requestedPins = new Set<string>();
  private occupiedPins = new Set<string>();
  private generation = 0;
  private tick = 0;
  private closed = false;
  private rebasing = false;
  private syncBoundaryDepth = 0;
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
  get coveragePins() { return { occupied: [...this.occupiedPins], retained: [...this.committedPins], requested: [...this.requestedPins] }; }
  data(id: string): Readonly<NationalTileData> | undefined { return this.residents.get(id)?.data; }
  private assertMutationAllowed(action: string): void {
    if (this.syncBoundaryDepth) throw new Error(`Cannot ${action} during a synchronous national collision transaction`);
  }
  private assertOpen(): void {
    if (this.closed) throw new Error('National coordinator is disposed');
    if (this.fatalError) throw new Error(this.fatalError);
    if (this.rebasing) throw new Error('National frame transaction is in progress');
  }
  private poison(message: string): Error {
    if (!this.fatalError) this.fatalError = message;
    return new Error(this.fatalError);
  }
  private assertSync(result: unknown, label: string): void {
    const objectLike = result !== null && (typeof result === 'object' || typeof result === 'function');
    const promiseLike = objectLike && typeof (result as { then?: unknown }).then === 'function';
    if (!promiseLike && typeof result !== 'function') return;
    if (promiseLike) void Promise.resolve(result).catch(() => {});
    throw this.poison(`Asynchronous ${label} is unsupported; collision state is unavailable`);
  }
  private runSyncCallback<T>(label: string, callback: () => T): T {
    this.syncBoundaryDepth++;
    try {
      const result = callback();
      this.assertSync(result, label);
      return result;
    } finally { this.syncBoundaryDepth--; }
  }
  required(demand: NationalDemand): readonly Readonly<NationalTileDescriptor>[] {
    const { chainage, velocityMps, latencySeconds, brakingDecelerationMps2 } = demand;
    if (![chainage, velocityMps, latencySeconds, brakingDecelerationMps2].every(Number.isFinite) || chainage < 0 || chainage > this.manifest.canonicalLengthMetres || latencySeconds < 0 || brakingDecelerationMps2 <= 0) throw new Error('Invalid national streaming demand');
    const speed = Math.abs(velocityMps);
    const stoppingDistance = speed * speed / (2 * brakingDecelerationMps2);
    const lookahead = stoppingDistance + speed * (latencySeconds + 2) + this.retentionMetres;
    const ahead = Math.max(this.retentionMetres, lookahead);
    if (![stoppingDistance, lookahead, ahead].every(Number.isFinite)) throw new Error('Invalid national streaming demand');
    const from = Math.max(0, chainage - (velocityMps < 0 ? ahead : this.retentionMetres));
    const to = Math.min(this.manifest.canonicalLengthMetres, chainage + (velocityMps < 0 ? this.retentionMetres : ahead));
    const actorTiles = new Set(demand.actorSpans?.flatMap(span => this.collisionTiles(span).map(tile => tile.id)));
    return this.manifest.tiles.filter(tile => actorTiles.has(tile.id) || (tile.endChainage >= from && tile.startChainage <= to));
  }
  /** Plan a moving window without cancelling outstanding work. Only physical
   * occupants are irreplaceable when the caller supplies new retention pins. */
  fitsOccupied(demand: NationalDemand): boolean {
    const ids = new Set(this.occupiedPins);
    for (const tile of this.required(demand)) ids.add(tile.id);
    if (ids.size > this.maximumResidentTiles) return false;
    let cost = 0;
    for (const tile of this.manifest.tiles) if (ids.has(tile.id)) cost += this.sourceCost(tile);
    return cost <= this.sourceBudgetBytes && this.installationFits(ids);
  }
  /** Whether the tiles still to install would find room, as far as their sizes are known (from an earlier stay or a try
   * that ran out of room). They are staged one after another beside those already in, each in a full tile's reservation
   * until its size is known. Without this a long stopping distance over dense tiles passes the plan, then fails to
   * install on every try, which pauses the game. */
  private installationFits(ids: ReadonlySet<string>): boolean {
    let total = 0, last = -1;
    for (const id of ids) total += this.installedSizes.get(id) ?? 0;
    for (const tile of this.manifest.tiles) if (ids.has(tile.id) && !this.residents.get(tile.id)?.installed) last = this.installedSizes.get(tile.id) ?? 0;
    return last < 0 || total - last + this.maximumInstalledBytesPerTile <= this.installedBudgetBytes;
  }

  readiness(demand: NationalDemand): NationalReadiness {
    const required = this.required(demand), blockers: Record<string, string[]> = {};
    for (const tile of required) {
      const resident = this.residents.get(tile.id);
      if (resident) {
        const reasons = nationalCollisionBlockers(this.manifest, tile, resident.data, this.options.allowDevelopmentPilot === true);
        if (reasons.length) blockers[tile.id] = reasons;
      }
    }
    const missingCollisionIds = required.filter(tile => !this.residents.get(tile.id)?.installed).map(tile => tile.id);
    const unavailable = this.closed || !!this.fatalError || this.rebasing || this.syncBoundaryDepth > 0;
    return { ready: !unavailable && required.length > 0 && missingCollisionIds.length === 0 && Object.keys(blockers).length === 0, generation: this.generation, requiredTileIds: required.map(tile => tile.id), missingCollisionIds, blockers, ...(this.fatalError ? { fatalError: this.fatalError } : {}) };
  }
  canAdvance(demand: NationalDemand): boolean { return this.readiness(demand).ready; }
  private collisionTiles({ startChainage, endChainage }: NationalOccupiedSpan): readonly Readonly<NationalTileDescriptor>[] {
    if (!Number.isFinite(startChainage) || !Number.isFinite(endChainage) || startChainage < 0 ||
        endChainage < startChainage || endChainage > this.manifest.canonicalLengthMetres) {
      throw new Error('Invalid occupied national collision span');
    }
    // The validated manifest is ordered by chainage. A live race queries
    // stopping and swept spans for every nearby body at 120 Hz.
    const tiles=this.manifest.tiles;
    let lo=0,hi=tiles.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(tiles[mid]!.endChainage<startChainage)lo=mid+1;else hi=mid;
    }
    let end=lo;
    while(end<tiles.length&&tiles[end]!.startChainage<=endChainage)end++;
    return tiles.slice(lo,end);
  }
  /** A staged or fetched tile cannot support a body until its colliders are installed. */
  hasInstalledCollision(span: NationalOccupiedSpan): boolean {
    const tiles = this.collisionTiles(span);
    return !this.closed && !this.fatalError && !this.rebasing && !this.syncBoundaryDepth &&
      tiles.length > 0 && tiles.every(tile => !!this.residents.get(tile.id)?.installed);
  }
  /** Replace actor collision pins at a tick boundary, only over already installed tiles.
   * The caller covers each live body's swept footprint before stepping, retains it until
   * the body leaves or is removed, and removes all bodies before collision teardown.
   */
  setOccupiedCollisionSpans(spans: readonly NationalOccupiedSpan[]): void {
    this.assertMutationAllowed('update occupied national collision');
    this.assertOpen();
    const next = new Set<string>();
    for (const span of spans) {
      const tiles = this.collisionTiles(span);
      if (!tiles.length) throw new Error('Occupied national collision span does not meet a tile');
      for (const tile of tiles) {
        if (!this.residents.get(tile.id)?.installed) throw new Error(`Occupied national collision is not installed: ${tile.id}`);
        next.add(tile.id);
      }
    }
    this.occupiedPins = next;
  }
  private sourceCost(tile: Readonly<NationalTileDescriptor>): number { return tile.bytes + tile.contentBytes * 4; }
  private pinned(id: string): boolean { return this.committedPins.has(id) || this.occupiedPins.has(id) || this.requestedPins.has(id); }
  private evict(id: string): void {
    const resident = this.residents.get(id);
    if (!resident) return;
    if (resident.installed) {
      const installed = resident.installed;
      try { this.runSyncCallback(`national collision disposal for ${id}`, () => installed.dispose()); } catch (error) {
        if (!this.fatalError) this.fatalError = `National collision disposal failed: ${id}`;
        throw new AggregateError([error], this.fatalError);
      }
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
    this.requestedPins = new Set();
    this.syncBoundaryDepth++;
    try {
      for (const controller of this.controllers) controller.abort();
    } finally { this.syncBoundaryDepth--; }
  }
  private checkSeams(tile: Readonly<NationalTileData>): void {
    const index = this.manifest.tiles.findIndex(t => t.id === tile.id);
    const before = this.manifest.tiles[index - 1], after = this.manifest.tiles[index + 1];
    const left = before && this.residents.get(before.id), right = after && this.residents.get(after.id);
    const join = (at: number) => (this.options.sectionJoins ?? []).some(m => Math.abs(m - at) < 1e-4);
    if (left && !join(tile.startChainage)) assertNationalSeam(left.data, tile);
    if (right && !join(tile.endChainage)) assertNationalSeam(tile, right.data);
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
      const data = await (this.options.readTile ?? readNationalPackage)(descriptor, this.manifest, this.options.resolveUrl(descriptor), { fetcher: this.options.fetcher, signal, maximumCompressedBytes: this.options.maximumCompressedBytes, maximumContentBytes: this.options.maximumContentBytes });
      this.assertCurrent(generation, signal);
      this.checkSeams(data);
      const resident = { descriptor, data, accountedBytes: sourceBytes, touched: ++this.tick };
      this.residents.set(descriptor.id, resident);
      return resident;
    } finally { this.reservations.delete(reservation); }
  }
  private validAllocation(value: NationalStagedTile | NationalInstalledTile | undefined, descriptor: Readonly<NationalTileDescriptor>): boolean {
    return value?.tileId === descriptor.id && value.sourceContentSha256 === descriptor.contentSha256 && Number.isSafeInteger(value.residentBytes) && value.residentBytes > 0 && value.residentBytes <= this.maximumInstalledBytesPerTile;
  }
  private cleanupStageRecord(record: StageRecord): unknown[] {
    let cleanup: (() => void) | undefined, label = '';
    const committed = record.committed;
    if (record.ownership === 'installed' && committed) {
      label = `national collision rollback disposal for ${record.resident.descriptor.id}`;
      cleanup = () => committed.dispose();
    } else if (record.ownership === 'stage' && record.discard) {
      label = `national collision stage discard for ${record.resident.descriptor.id}`;
      cleanup = record.discard;
    } else {
      if (record.ownership === 'none') record.ownership = 'released';
      if (record.ownership === 'released') this.reservations.delete(record.reservation);
      return [];
    }
    try {
      this.runSyncCallback(label, cleanup);
      record.ownership = 'released';
      this.reservations.delete(record.reservation);
      return [];
    } catch (error) {
      record.ownership = 'retained';
      this.cleanupLeases.add({ label, cleanup, reservation: record.reservation });
      return [error];
    }
  }
  private rollbackStageRecords(records: readonly StageRecord[]): unknown[] {
    const errors: unknown[] = [];
    for (const record of [...records].reverse()) errors.push(...this.cleanupStageRecord(record));
    return errors;
  }
  private failAfterRollback(records: readonly StageRecord[], error: unknown): never {
    const cleanupErrors = this.rollbackStageRecords(records);
    if (cleanupErrors.length) {
      if (!this.fatalError) this.fatalError = 'National installation rollback failed';
      throw new AggregateError([error, ...cleanupErrors], this.fatalError);
    }
    throw error;
  }
  private async stageBatch(entries: readonly Resident[], generation: number, signal: AbortSignal): Promise<StageRecord[]> {
    const records: StageRecord[] = [];
    try {
      for (const resident of entries) {
        if (resident.installed) continue;
        this.assertCurrent(generation, signal);
        this.makeRoom(0, 0, this.maximumInstalledBytesPerTile);
        const reservation = { sourceBytes: 0, installationBytes: this.maximumInstalledBytesPerTile, tileCount: 0 };
        this.reservations.add(reservation);
        const record: StageRecord = { resident, reservation, ownership: 'none' };
        records.push(record);
        const staged = await this.options.installer.prepare(resident.data, { frame: this.currentFrame, generation, signal, maximumResidentBytes: this.maximumInstalledBytesPerTile });
        if (!staged || (typeof staged !== 'object' && typeof staged !== 'function')) throw new Error('Invalid staged national collision allocation');
        const receiver = staged, id = resident.descriptor.id;
        let discard: () => void;
        try {
          discard = this.runSyncCallback(`national collision stage capture for ${id}`, () => {
            const cleanup = receiver.discard;
            if (typeof cleanup !== 'function') throw new Error('Invalid staged national collision allocation without callable discard');
            return { discard: () => Reflect.apply(cleanup, receiver, []) };
          }).discard;
        } catch {
          record.ownership = 'retained';
          throw this.poison('Invalid staged national collision allocation without callable discard; collision state is unavailable');
        }
        record.discard = discard;
        record.ownership = 'stage';
        const stage = this.runSyncCallback(`national collision stage metadata for ${id}`, () => {
          const commit = receiver.commit, tileId = receiver.tileId, sourceContentSha256 = receiver.sourceContentSha256, residentBytes = receiver.residentBytes;
          if (typeof commit !== 'function') throw new Error('Invalid staged national collision allocation');
          return Object.freeze({ tileId, sourceContentSha256, residentBytes, commit: () => Reflect.apply(commit, receiver, []) as NationalInstalledTile, discard });
        });
        record.stage = stage;
        if (!this.validAllocation(stage, resident.descriptor)) throw new Error('Invalid staged national collision allocation');
        reservation.installationBytes = stage.residentBytes;
        this.installedSizes.set(id, stage.residentBytes);
        this.assertCurrent(generation, signal);
      }
      return records;
    } catch (error) { this.failAfterRollback(records, error); }
  }
  private commitBatch(records: readonly StageRecord[], generation: number, signal: AbortSignal): void {
    try {
      for (const record of records) {
        this.assertCurrent(generation, signal);
        const stage = record.stage;
        if (!stage || typeof stage.commit !== 'function') throw new Error('Invalid staged national collision allocation');
        const rawCommitted = this.runSyncCallback(`national collision commit for ${record.resident.descriptor.id}`, () => stage.commit());
        this.assertCurrent(generation, signal);
        const committed = this.runSyncCallback(`national collision installed capture for ${record.resident.descriptor.id}`, () => {
          if (!rawCommitted || (typeof rawCommitted !== 'object' && typeof rawCommitted !== 'function')) throw new Error('Invalid committed national collision allocation');
          const receiver = rawCommitted, dispose = receiver.dispose, tileId = receiver.tileId, sourceContentSha256 = receiver.sourceContentSha256, residentBytes = receiver.residentBytes;
          if (typeof dispose !== 'function') throw new Error('Invalid committed national collision allocation');
          return Object.freeze({ tileId, sourceContentSha256, residentBytes, dispose: () => Reflect.apply(dispose, receiver, []) });
        });
        if (!this.validAllocation(committed, record.resident.descriptor) || committed.residentBytes !== stage.residentBytes) throw new Error('Invalid committed national collision allocation');
        record.committed = committed;
        record.ownership = 'installed';
      }
      this.assertCurrent(generation, signal);
      for (const record of records) {
        record.resident.installed = record.committed;
        record.ownership = 'transferred';
        this.reservations.delete(record.reservation);
      }
    } catch (error) { this.failAfterRollback(records, error); }
  }
  /** A new demand supersedes asynchronous work, while the last installed near coverage stays pinned. */
  async prepareCoverage(input: NationalDemand, retainIfInstalled?: NationalDemand, liveHandoff = false): Promise<NationalReadiness> {
    this.assertMutationAllowed('prepare national coverage');
    this.assertOpen();
    const request = { ...input, actorSpans: input.actorSpans?.map(span => ({ ...span })) };
    const required = this.required(request);
    const key = required.map(tile => tile.id).join(':');
    if (this.activePreparation?.key === key && this.activePreparation.generation === this.generation) return this.activePreparation.promise;
    if (!this.activePreparation && required.length === this.committedPins.size && required.every(tile => this.committedPins.has(tile.id)) && this.canAdvance(request)) return this.readiness(request);
    this.invalidatePending();
    // A tick can certify a smaller safe envelope than the last prefetch.
    // Only replace those pins if every tile is installed and also requested.
    if (retainIfInstalled) {
      const retained = this.readiness(retainIfInstalled);
      if (retained.ready && retained.requiredTileIds.every(id => required.some(tile => tile.id === id))) {
        this.committedPins = new Set(retained.requiredTileIds);
      }
    }
    // On a live handoff the caller has stopped the clock and explicitly
    // pinned all occupied bodies. Old speculative tiles may be released even
    // if the retention window itself straddles a still-unloaded seam.
    if (liveHandoff && this.occupiedPins.size && retainIfInstalled && !this.readiness(retainIfInstalled).ready) {
      this.committedPins = new Set(this.occupiedPins);
    }
    const union = new Set([...this.committedPins, ...this.occupiedPins, ...required.map(tile => tile.id)]);
    const unionCost = this.manifest.tiles.filter(tile => union.has(tile.id)).reduce((sum, tile) => sum + this.sourceCost(tile), 0);
    if (union.size > this.maximumResidentTiles || unionCost > this.sourceBudgetBytes) throw new Error('Requested and pinned national coverage exceed the configured budget');
    const generation = this.generation, controller = new AbortController();
    this.controllers.add(controller);
    this.requestedPins = new Set(required.map(tile => tile.id));
    // Defer work by one microtask so an immediate repeated frame request observes
    // the same in-flight generation before even the first fetch can start.
    const promise = Promise.resolve().then(() => this.prepareRequired(required, request, generation, controller, liveHandoff));
    this.activePreparation = { key, generation, promise };
    try { return await promise; } finally {
      if (this.activePreparation?.promise === promise) this.activePreparation = undefined;
    }
  }
  private async prepareRequired(required: readonly Readonly<NationalTileDescriptor>[], request: NationalDemand, generation: number, controller: AbortController, liveHandoff = false): Promise<NationalReadiness> {
    try {
      // Load and validate every adjoining seam before committing any new collision.
      const entries: Resident[] = [];
      for (const tile of required) entries.push(await this.load(tile, generation, controller.signal));
      if (entries.some(entry => nationalCollisionBlockers(this.manifest, entry.descriptor, entry.data, this.options.allowDevelopmentPilot === true).length)) return this.readiness(request);
      const staged = await this.stageBatch(entries, generation, controller.signal);
      // On a live handoff, retire installed tiles that nothing pins (no body, no retained safety
      // window, not requested) in the same synchronous step, before the new collision is
      // committed rather than after it, so a seam never holds three installed tiles at once.
      // The pins are those of the latest tick; no tick runs between this and the commit.
      if (liveHandoff && staged.length) {
        try {
          this.assertCurrent(generation, controller.signal);
          for (const [id, resident] of [...this.residents]) if (resident.installed && !this.pinned(id)) this.evict(id);
        } catch (error) { this.failAfterRollback(staged, error); }
      }
      this.commitBatch(staged, generation, controller.signal);
      this.assertCurrent(generation, controller.signal);
      const state = this.readiness(request);
      if (state.ready) {
        this.committedPins = new Set(state.requiredTileIds);
        for (const id of [...this.residents.keys()]) if (!this.pinned(id)) this.evict(id);
      }
      return state;
    } finally { this.controllers.delete(controller); }
  }
  /** Call at a simulation tick boundary. No callback may asynchronously finish a partial rebase. */
  rebase(origin: Geodetic, adapter: NationalRebaseAdapter): RigidFrameTransform {
    this.assertMutationAllowed('rebase the national frame');
    this.assertOpen();
    const oldFrame = this.currentFrame, newFrame = new LocalFrame(origin), transform = oldFrame.transformTo(newFrame);
    this.invalidatePending();
    this.rebasing = true;
    let rollback: (() => void) | undefined;
    try {
      const rawTransaction = this.runSyncCallback('national frame preparation', () => adapter.prepare(transform, { oldFrame, newFrame, installed: [...this.residents.values()].flatMap(value => value.installed ? [value.installed] : []) }));
      if (!rawTransaction || (typeof rawTransaction !== 'object' && typeof rawTransaction !== 'function')) throw new Error('Invalid national frame transaction');
      const rollbackCapture = this.runSyncCallback('national frame rollback capture', () => {
        const rollback = rawTransaction.rollback;
        if (typeof rollback !== 'function') throw new Error('Invalid national frame transaction');
        return { rollback: () => Reflect.apply(rollback, rawTransaction, []) };
      });
      rollback = rollbackCapture.rollback;
      this.runSyncCallback('national frame commit', () => {
        const commit = rawTransaction.commit;
        if (typeof commit !== 'function') throw new Error('Invalid national frame transaction');
        return Reflect.apply(commit, rawTransaction, []);
      });
      this.currentFrame = newFrame;
      return transform;
    } catch (error) {
      if (rollback) {
        try { this.runSyncCallback('national frame rollback', rollback); } catch (rollbackError) {
          if (!this.fatalError) this.fatalError = 'National frame rollback failed; collision state is unavailable';
          throw new AggregateError([error, rollbackError], this.fatalError);
        }
      }
      throw error;
    } finally { this.rebasing = false; }
  }
  private attemptRetainedCleanup(errors: unknown[]): void {
    for (const lease of [...this.cleanupLeases]) {
      try {
        this.runSyncCallback(lease.label, lease.cleanup);
        this.cleanupLeases.delete(lease);
        this.reservations.delete(lease.reservation);
      } catch (error) { errors.push(error); }
    }
  }
  /** Cancels in-flight work and attempts every resource cleanup even after one disposer fails. */
  clear(): void {
    this.assertMutationAllowed('clear national collision resources');
    if (this.rebasing) throw new Error('Cannot clear during a national frame transaction');
    this.invalidatePending();
    this.committedPins.clear(); this.requestedPins.clear(); this.occupiedPins.clear();
    const errors: unknown[] = [];
    this.attemptRetainedCleanup(errors);
    for (const id of [...this.residents.keys()]) try { this.evict(id); } catch (error) { errors.push(error); }
    if (errors.length) {
      const first = errors[0] instanceof Error ? errors[0].message : String(errors[0]);
      throw new AggregateError(errors, `National resource cleanup incomplete: ${first}`);
    }
    // A failed frame rollback may have changed dynamic bodies that this package
    // cache does not own. Cleanup cannot certify their coordinates; create a new
    // coordinator/world from a known snapshot after such an unrecoverable error.
  }
  dispose(): void {
    this.assertMutationAllowed('dispose the national coordinator');
    if (this.rebasing) throw new Error('Cannot dispose during a national frame transaction');
    this.closed = true;
    this.clear();
  }
}
