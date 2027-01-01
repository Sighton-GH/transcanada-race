import { decodeSave, encodeSave, SaveError } from './save';
import { DEFAULT_SAVE_STORE } from './save-stores';
import type { GameSnapshot, SaveCompatibility } from './save';
const STORE = 'snapshots';
interface StoredPair { current: string | null; backup: string | null; aside: string | null }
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
  /** The stored save as this tab last read or wrote it, null for none; undefined before either. */
  private known: string | null | undefined;
  /** A stored save that reads well but that this world refused (`accept` in load): never kept as the backup. */
  private refused: string | null = null;
  constructor(readonly databaseName: string = DEFAULT_SAVE_STORE) {}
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
      // The browser itself can drop the connection (a disk error, a page back from the background): the next save opens a new one.
      this.db.onclose = () => { if (this.db === db) this.db = null; };
    } finally { if (this.opening === opening) this.opening = null; }
  }
  /** Opens storage and checks the connection still works: the browser may have closed it without telling. */
  private async connect(): Promise<void> {
    await this.open();
    try { this.db!.transaction(STORE, 'readonly').abort(); } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') throw error;
      this.db = null; await this.open();
    }
  }
  private async pair(): Promise<StoredPair> {
    await this.connect();
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(STORE, 'readonly');
      const store = tx.objectStore(STORE);
      const current = store.get('current'); const backup = store.get('backup'); const aside = store.get('unreadable');
      tx.oncomplete = () => resolve({ current: typeof current.result === 'string' ? current.result : null, backup: typeof backup.result === 'string' ? backup.result : null, aside: typeof aside.result === 'string' ? aside.result : null });
      tx.onerror = () => reject(storageError(tx.error)); tx.onabort = () => reject(storageError(tx.error));
    });
  }
  /** `accept` brings a save up to date for this world, or throws when it cannot be used here: the backup is tried then too. */
  async load(compatibility: SaveCompatibility = {}, accept: (snapshot: GameSnapshot<TVehicle>) => GameSnapshot<TVehicle> = snapshot => snapshot): Promise<{ snapshot: GameSnapshot<TVehicle>; usedBackup: boolean } | null> {
    const pair = await this.pair();
    this.known = pair.current;
    if (pair.current === null && pair.backup === null) return null;
    let primaryError: unknown;
    if (pair.current !== null) {
      try { return { snapshot: accept(await decodeSave<TVehicle>(pair.current, compatibility)), usedBackup: false }; }
      catch (error) { primaryError = error; this.refused = pair.current; }
    }
    if (pair.backup !== null) {
      try { return { snapshot: accept(await decodeSave<TVehicle>(pair.backup, compatibility)), usedBackup: true }; }
      catch (error) { primaryError ??= error; }
    }
    // A save this world could not use when it was read was set aside rather than thrown away: it is the last thing to try.
    if (pair.aside !== null) {
      try { return { snapshot: accept(await decodeSave<TVehicle>(pair.aside, compatibility)), usedBackup: true }; }
      catch (error) { primaryError ??= error; }
    }
    throw storageError(primaryError ?? new SaveError('invalid', 'No usable save or backup was found'));
  }
  /** Another tab has saved since this one last read or wrote the save. */
  async changedElsewhere(): Promise<boolean> {
    const { current } = await this.pair();
    // Startup may have failed to read storage. An existing drive is not safe to overwrite until it is read.
    return current !== (this.known ?? null);
  }
  /** `keepOthers` refuses (SaveError 'conflict') to write over a save that another tab made since this one last read or wrote it. */
  save(snapshot: GameSnapshot<TVehicle>, { keepOthers = false }: { keepOthers?: boolean } = {}): Promise<void> {
    // Detach synchronously, before another physics step or queued write can alter it.
    const detached = structuredClone(snapshot);
    const work = this.queue.then(async () => {
      const encoded = await encodeSave(detached);
      await this.open();
      for (let attempt = 0; attempt < 4; attempt++) {
        const pair = await this.pair();
        if (keepOthers && pair.current !== (this.known ?? null)) throw new SaveError('conflict', 'This browser holds a saved drive that this game has not opened. Pause to choose which one to keep.');
        let validPrevious: string | null = null, unreadable: string | null = null;
        if (pair.current !== null) { try { if (pair.current === this.refused) throw new Error('Refused when it was read'); await decodeSave(pair.current); validPrevious = pair.current; } catch { unreadable = pair.current; /* Keep an older valid backup. */ } }
        if (!validPrevious && pair.backup !== null) { try { await decodeSave(pair.backup); validPrevious = pair.backup; } catch { /* No valid previous snapshot. */ } }
        await this.connect();
        const written = await new Promise<boolean>((resolve, reject) => {
          const tx = this.db!.transaction(STORE, 'readwrite'); const store = tx.objectStore(STORE);
          const current = store.get('current'); let conflict = false;
          current.onsuccess = () => {
            const live = typeof current.result === 'string' ? current.result : null;
            if (live !== pair.current) { conflict = true; tx.abort(); return; }
            if (validPrevious) store.put(validPrevious, 'backup');
            else store.delete('backup');
            store.put(encoded, 'current');
            // A save this version cannot read (a newer game's, or another world's) is set aside once rather than lost to the next drive.
            // Only once: a later unreadable save does not write over the one already waiting there.
            if (unreadable !== null && (pair.aside === null || pair.aside === unreadable)) store.put(unreadable, 'unreadable');
          };
          tx.oncomplete = () => resolve(true);
          tx.onabort = () => conflict ? resolve(false) : reject(storageError(tx.error));
          tx.onerror = () => reject(storageError(tx.error));
        });
        if (written) { this.known = encoded; return; }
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
