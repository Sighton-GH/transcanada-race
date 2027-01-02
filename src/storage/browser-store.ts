import { decodeSave, encodeSave, SaveError } from './save';
import type { GameSnapshot, SaveCompatibility } from './save';
const STORE = 'snapshots';
const STORAGE_READ_TIMEOUT_MS = 10_000;
interface StoredPair { current: string | null; backup: string | null }
function storageError(error: unknown): Error {
  if (error instanceof SaveError) return error;
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return new SaveError('quota', 'Browser storage is full. Export your save before clearing other data.');
  return new SaveError('unavailable', error instanceof Error ? error.message : 'Browser save storage is unavailable');
}
/** Local, atomic current+backup store. No network or remote account dependency. */
export class BrowserSaveStore<TVehicle = unknown> {
  private db: IDBDatabase | null = null;
  private opening: Promise<IDBDatabase> | null = null;
  private cancelOpening: (() => void) | null = null;
  private readonly cancelReads = new Set<() => void>();
  private connectionGeneration = 0;
  private queue: Promise<unknown> = Promise.resolve();
  /** The stored save as this tab last read or wrote it, null for none; undefined before either. */
  private known: string | null | undefined;
  /** A stored save that reads well but that this world refused (`accept` in load): never kept as the backup. */
  private refused: string | null = null;
  constructor(private readonly databaseName = 'transcanada-race-saves') {}
  async open(): Promise<void> {
    if (this.db) return;
    if (typeof indexedDB === 'undefined') throw new SaveError('unavailable', 'This browser does not expose IndexedDB');
    const generation = this.connectionGeneration;
    if (!this.opening) this.opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(this.databaseName, 1); let settled = false;
      const fail = (error: Error) => { if (settled) return; settled = true; clearTimeout(timeout); reject(error); };
      const timeout = setTimeout(() => fail(new SaveError('unavailable', 'Opening save storage timed out. Try again or export your drive.')), STORAGE_READ_TIMEOUT_MS);
      this.cancelOpening = () => fail(new SaveError('unavailable', 'Save storage was closed while opening'));
      request.onupgradeneeded = () => {
        if (settled || generation !== this.connectionGeneration) { try { request.transaction?.abort(); } catch { /* Already ended. */ } return; }
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
      };
      request.onsuccess = () => {
        if (settled || generation !== this.connectionGeneration) { request.result.close(); fail(new SaveError('unavailable', 'Save storage was closed while opening')); return; }
        settled = true; clearTimeout(timeout); resolve(request.result);
      };
      request.onerror = () => fail(storageError(request.error));
      request.onblocked = () => fail(new SaveError('unavailable', 'Close older TransCanada Race tabs to update save storage'));
    });
    const opening = this.opening;
    try {
      const db = await opening;
      if (generation !== this.connectionGeneration) { db.close(); throw new SaveError('unavailable', 'Save storage connection changed'); }
      this.db = db;
      this.db.onversionchange = () => this.close();
      // The browser itself can drop the connection (a disk error, a page back from the background): the next save opens a new one.
      this.db.onclose = () => { if (this.db === db) this.db = null; };
    } finally { if (this.opening === opening) { this.opening = null; this.cancelOpening = null; } }
  }
  private ensureCurrent(generation: number): void {
    if (generation !== this.connectionGeneration) throw new SaveError('unavailable', 'Save storage was closed before the operation could finish');
  }
  /** Opens storage and checks the connection still works: the browser may have closed it without telling. */
  private async connect(generation = this.connectionGeneration): Promise<void> {
    this.ensureCurrent(generation); await this.open(); this.ensureCurrent(generation);
    try { this.db!.transaction(STORE, 'readonly').abort(); } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') throw error;
      this.ensureCurrent(generation); this.db = null; await this.open(); this.ensureCurrent(generation);
    }
  }
  private async pair(generation = this.connectionGeneration): Promise<StoredPair> {
    await this.connect(generation); this.ensureCurrent(generation);
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(STORE, 'readonly');
      const store = tx.objectStore(STORE);
      const current = store.get('current'); const backup = store.get('backup');
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return; settled = true; clearTimeout(timeout); this.cancelReads.delete(closed);
        if (error) reject(error); else resolve({ current: typeof current.result === 'string' ? current.result : null, backup: typeof backup.result === 'string' ? backup.result : null });
      };
      const cancel = (error: Error) => { if (settled) return; finish(error); try { tx.abort(); } catch { /* A finished read has no changes to roll back. */ } };
      const closed = () => cancel(new SaveError('unavailable', 'Save storage was closed while reading'));
      const timeout = setTimeout(() => cancel(new SaveError('unavailable', 'Reading save storage timed out. Try again or export your drive.')), STORAGE_READ_TIMEOUT_MS);
      this.cancelReads.add(closed);
      tx.oncomplete = () => finish();
      tx.onerror = () => finish(storageError(tx.error)); tx.onabort = () => finish(storageError(tx.error));
    });
  }
  /** `accept` brings a save up to date for this world, or throws when it cannot be used here: the backup is tried then too.
   * An abandoned menu read must not acknowledge an unseen save; only a still-current reader can permit later overwrites. */
  async load(compatibility: SaveCompatibility = {}, accept: (snapshot: GameSnapshot<TVehicle>) => GameSnapshot<TVehicle>|Promise<GameSnapshot<TVehicle>> = snapshot => snapshot, stillCurrent: () => boolean = () => true): Promise<{ snapshot: GameSnapshot<TVehicle>; usedBackup: boolean } | null> {
    const generation = this.connectionGeneration, current = () => generation === this.connectionGeneration && stillCurrent();
    const pair = await this.pair(generation);
    let refused: string | null = null;
    const acknowledge = () => { if (!current()) return false; this.known = pair.current; if (refused !== null) this.refused = refused; return true; };
    if (!current()) return null;
    if (pair.current === null && pair.backup === null) { acknowledge(); return null; }
    let primaryError: unknown;
    if (pair.current !== null) {
      try { const decoded=await decodeSave<TVehicle>(pair.current,compatibility);if(!current())return null;const snapshot=await accept(decoded);return acknowledge() ? { snapshot, usedBackup: false } : null; }
      catch (error) { primaryError = error; refused = pair.current; }
    }
    if (!current()) return null;
    if (pair.backup !== null) {
      try { const decoded=await decodeSave<TVehicle>(pair.backup,compatibility);if(!current())return null;const snapshot=await accept(decoded);return acknowledge() ? { snapshot, usedBackup: true } : null; }
      catch (error) { primaryError ??= error; }
    }
    if (!acknowledge()) return null;
    throw storageError(primaryError ?? new SaveError('invalid', 'No usable save or backup was found'));
  }
  /** Another tab has saved since this one last read or wrote the save. */
  async changedElsewhere(): Promise<boolean> {
    const generation = this.connectionGeneration, { current } = await this.pair(generation); this.ensureCurrent(generation);
    // Startup may have failed to read storage. An existing drive is not safe to overwrite until it is read.
    return current !== (this.known ?? null);
  }
  /** `keepOthers` refuses (SaveError 'conflict') to write over a save that another tab made since this one last read or wrote it. */
  save(snapshot: GameSnapshot<TVehicle>, { keepOthers = false }: { keepOthers?: boolean } = {}): Promise<void> {
    // Detach synchronously, before another physics step or queued write can alter it.
    const detached = structuredClone(snapshot), generation = this.connectionGeneration;
    const work = this.queue.then(async () => {
      this.ensureCurrent(generation); const encoded = await encodeSave(detached); this.ensureCurrent(generation);
      await this.open(); this.ensureCurrent(generation);
      for (let attempt = 0; attempt < 4; attempt++) {
        const pair = await this.pair(generation); this.ensureCurrent(generation);
        if (keepOthers && pair.current !== (this.known ?? null)) throw new SaveError('conflict', 'Another tab has saved a drive since. Pause to choose which one to keep.');
        let validPrevious: string | null = null, unreadable: string | null = null;
        if (pair.current !== null) { try { if (pair.current === this.refused) throw new Error('Refused when it was read'); await decodeSave(pair.current); validPrevious = pair.current; } catch { unreadable = pair.current; /* Keep an older valid backup. */ } }
        if (!validPrevious && pair.backup !== null) { try { await decodeSave(pair.backup); validPrevious = pair.backup; } catch { /* No valid previous snapshot. */ } }
        await this.connect(generation); this.ensureCurrent(generation);
        const written = await new Promise<boolean>((resolve, reject) => {
          const tx = this.db!.transaction(STORE, 'readwrite'); const store = tx.objectStore(STORE);
          const current = store.get('current'); let conflict = false, cancelled = false;
          current.onsuccess = () => {
            if (generation !== this.connectionGeneration) { cancelled = true; tx.abort(); return; }
            const live = typeof current.result === 'string' ? current.result : null;
            if (live !== pair.current) { conflict = true; tx.abort(); return; }
            if (validPrevious) store.put(validPrevious, 'backup');
            else store.delete('backup');
            store.put(encoded, 'current');
            // A save this version cannot read (a newer game's) is set aside once rather than lost to the next drive.
            if (unreadable !== null) store.put(unreadable, 'unreadable');
          };
          tx.oncomplete = () => resolve(true);
          tx.onabort = () => cancelled ? reject(new SaveError('unavailable', 'Save storage was closed before the operation could finish')) : conflict ? resolve(false) : reject(storageError(tx.error));
          tx.onerror = () => reject(storageError(tx.error));
        });
        if (written) { if (generation === this.connectionGeneration) this.known = encoded; return; }
      }
      throw new SaveError('conflict', 'Another tab is repeatedly saving. Keep one game tab open and retry.');
    });
    this.queue = work.catch(() => undefined);
    return work;
  }
  async import(text: string, compatibility: SaveCompatibility = {}): Promise<GameSnapshot<TVehicle>> {
    const generation = this.connectionGeneration, snapshot = await decodeSave<TVehicle>(text, compatibility); this.ensureCurrent(generation); await this.save(snapshot); return snapshot;
  }
  async export(compatibility: SaveCompatibility = {}): Promise<string | null> {
    const result = await this.load(compatibility); return result ? encodeSave(result.snapshot) : null;
  }
  close(): void { this.connectionGeneration++; this.cancelOpening?.(); this.cancelOpening = null; for (const cancel of this.cancelReads) cancel(); this.db?.close(); this.db = null; this.opening = null; }
}
