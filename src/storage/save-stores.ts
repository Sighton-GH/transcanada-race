/**
 * Every save store this game has written, oldest name included. One list, so a store renamed or
 * retired in a later build can never be left on a player's device with nothing able to remove it.
 * `deleteSaves` walks this list; the save tests assert that every name the code opens is in it.
 */
export const SAVE_STORES = [
  'transcanada-race-saves',
  'transcanada-race-saves-v2',
  'transcanada-race-stream-pilot-saves',
  'transcanada-race-hope-saves',
  'transcanada-race-handoff-pilot-saves',
] as const;
export type SaveStore = (typeof SAVE_STORES)[number];
/** The store a browser with no race or preview uses. */
export const DEFAULT_SAVE_STORE: SaveStore = 'transcanada-race-saves';
/** The streaming pilot's store, and the Horseshoe Bay preview's. */
export const STREAM_PILOT_SAVE_STORE: SaveStore = 'transcanada-race-stream-pilot-saves';
export const HOPE_PREVIEW_SAVE_STORE: SaveStore = 'transcanada-race-hope-saves';

export interface SaveDeletion {
  /** Stores the browser confirmed are gone. */
  deleted: SaveStore[];
  /** Stores still there: another tab holds one open, or the browser refused. */
  failed: SaveStore[];
}

/**
 * Delete every saved drive on this device. There is no undo, so the caller asks first. A store
 * another tab has open counts as failed rather than hanging, and every store is tried.
 */
export function deleteSaves(factory: IDBFactory | undefined = typeof indexedDB === 'undefined' ? undefined : indexedDB): Promise<SaveDeletion> {
  const deleted: SaveStore[] = [], failed: SaveStore[] = [];
  if (!factory) return Promise.resolve({ deleted, failed: [...SAVE_STORES] });
  return new Promise(resolve => {
    let left = SAVE_STORES.length;
    for (const name of SAVE_STORES) {
      let settled = false;
      const done = (ok: boolean): void => {
        if (settled) return;
        settled = true;
        (ok ? deleted : failed).push(name);
        if (--left === 0) resolve({ deleted, failed });
      };
      try {
        const request = factory.deleteDatabase(name);
        request.onsuccess = () => done(true);
        request.onerror = () => done(false);
        // Another tab has it open: say so now rather than wait for a versionchange that may never come.
        request.onblocked = () => done(false);
      } catch { done(false); }
    }
  });
}
