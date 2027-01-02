import {expect,it} from 'vitest';
import {BrowserSaveStore} from '../src/storage/browser-store';
import {HOPE_PREVIEW_SAVE_STORE,SAVE_STORES,STREAM_PILOT_SAVE_STORE,deleteSaves} from '../src/storage/save-stores';
import {HOPE_DRIVE_SAVE_STORE,RACE_SAVE_STORE} from '../src/app/race-route';

/** Just the part of IDBFactory deleteSaves uses. */
function factory(behaviour: Record<string, 'ok' | 'error' | 'blocked'>, seen: string[] = []) {
  return {deleteDatabase(name: string) {
    seen.push(name);
    const request: {onsuccess?: () => void; onerror?: () => void; onblocked?: () => void} = {};
    queueMicrotask(() => request[({ok: 'onsuccess', error: 'onerror', blocked: 'onblocked'} as const)[behaviour[name] ?? 'ok']]?.());
    return request;
  }} as unknown as IDBFactory;
}

it('knows every store the code opens, so a rename cannot orphan a save',()=>{
  for(const name of [RACE_SAVE_STORE,HOPE_DRIVE_SAVE_STORE,STREAM_PILOT_SAVE_STORE,HOPE_PREVIEW_SAVE_STORE,new BrowserSaveStore().databaseName])
    expect(SAVE_STORES).toContain(name);
});

it('deletes every saved drive and reports the ones another tab still holds',async()=>{
  const seen: string[] = [];
  const result = await deleteSaves(factory({[RACE_SAVE_STORE]: 'blocked', [HOPE_PREVIEW_SAVE_STORE]: 'error'}, seen));
  expect(seen.sort()).toEqual([...SAVE_STORES].sort());
  expect(result.deleted.sort()).toEqual(SAVE_STORES.filter(name => name !== RACE_SAVE_STORE && name !== HOPE_PREVIEW_SAVE_STORE).sort());
  expect(result.failed.sort()).toEqual([RACE_SAVE_STORE, HOPE_PREVIEW_SAVE_STORE].sort());
});

it('deletes nothing and reports every store when the browser has no storage',async()=>{
  const result = await deleteSaves(undefined);
  expect(result.deleted).toEqual([]);
  expect(result.failed).toEqual([...SAVE_STORES]);
});
