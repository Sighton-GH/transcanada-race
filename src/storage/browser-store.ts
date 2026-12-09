import { decodeSave, encodeSave, SaveError } from './save';
import type { GameSnapshot, SaveCompatibility } from './save';
const STORE = 'snapshots';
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
  private connectionGeneration = 0;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly databaseName = 'transcanada-race-saves') {}
  async open(): Promise<void> {
    if (this.db) return;
    if (typeof indexedDB === 'undefined') throw new SaveError('unavailable', 'This browser does not expose IndexedDB');
    const generation = this.connectionGeneration;
    if (!this.opening) this.opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(this.databaseName, 1); let settled = false;
      request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE); };
      request.onsuccess = () => {
        if (settled || generation !== this.connectionGeneration) { request.result.close(); reject(new SaveError('unavailable', 'Save storage was closed while opening')); return; }
        settled = true; resolve(request.result);
      };
      request.onerror = () => { settled = true; reject(storageError(request.error)); };
      request.onblocked = () => { settled = true; reject(new SaveError('unavailable', 'Close older TransCanada Race tabs to update save storage')); };
    });
    const opening = this.opening;
    try {
      const db = await opening;
      if (generation !== this.connectionGeneration) { db.close(); throw new SaveError('unavailable', 'Save storage connection changed'); }
      this.db = db;
      this.db.onversionchange = () => this.close();
    } finally { if (this.opening === opening) this.opening = null; }
  }
  private async pair(): Promise<StoredPair> {
    await this.open();
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(STORE, 'readonly');
      const store = tx.objectStore(STORE);
      const current = store.get('current'); const backup = store.get('backup');
      tx.oncomplete = () => resolve({ current: typeof current.result === 'string' ? current.result : null, backup: typeof backup.result === 'string' ? backup.result : null });
      tx.onerror = () => reject(storageError(tx.error)); tx.onabort = () => reject(storageError(tx.error));
    });
  }
  async load(compatibility: SaveCompatibility = {}): Promise<{ snapshot: GameSnapshot<TVehicle>; usedBackup: boolean } | null> {
    const pair = await this.pair();
    if (pair.current === null && pair.backup === null) return null;
    let primaryError: unknown;
    if (pair.current !== null) {
      try { return { snapshot: await decodeSave<TVehicle>(pair.current, compatibility), usedBackup: false }; }
      catch (error) { primaryError = error; }
    }
    if (pair.backup !== null) {
      try { return { snapshot: await decodeSave<TVehicle>(pair.backup, compatibility), usedBackup: true }; }
      catch (error) { primaryError ??= error; }
    }
    throw storageError(primaryError ?? new SaveError('invalid', 'No usable save or backup was found'));
  }
  save(snapshot: GameSnapshot<TVehicle>): Promise<void> {
    // Detach synchronously, before another physics step or queued write can alter it.
    const detached = structuredClone(snapshot);
    const work = this.queue.then(async () => {
      const encoded = await encodeSave(detached);
      await this.open();
      for (let attempt = 0; attempt < 4; attempt++) {
        const pair = await this.pair();
        let validPrevious: string | null = null;
        if (pair.current !== null) { try { await decodeSave(pair.current); validPrevious = pair.current; } catch { /* Keep an older valid backup. */ } }
        if (!validPrevious && pair.backup !== null) { try { await decodeSave(pair.backup); validPrevious = pair.backup; } catch { /* No valid previous snapshot. */ } }
        const written = await new Promise<boolean>((resolve, reject) => {
          const tx = this.db!.transaction(STORE, 'readwrite'); const store = tx.objectStore(STORE);
          const current = store.get('current'); let conflict = false;
          current.onsuccess = () => {
            const live = typeof current.result === 'string' ? current.result : null;
            if (live !== pair.current) { conflict = true; tx.abort(); return; }
            if (validPrevious) store.put(validPrevious, 'backup');
            else store.delete('backup');
            store.put(encoded, 'current');
          };
          tx.oncomplete = () => resolve(true);
          tx.onabort = () => conflict ? resolve(false) : reject(storageError(tx.error));
          tx.onerror = () => reject(storageError(tx.error));
        });
        if (written) return;
      }
      throw new SaveError('conflict', 'Another tab is repeatedly saving. Keep one game tab open and retry.');
    });
    this.queue = work.catch(() => undefined);
    return work;
  }
  async import(text: string, compatibility: SaveCompatibility = {}): Promise<GameSnapshot<TVehicle>> {
    const snapshot = await decodeSave<TVehicle>(text, compatibility); await this.save(snapshot); return snapshot;
  }
  async export(compatibility: SaveCompatibility = {}): Promise<string | null> {
    const result = await this.load(compatibility); return result ? encodeSave(result.snapshot) : null;
  }
  close(): void { this.connectionGeneration++; this.db?.close(); this.db = null; this.opening = null; }
}
