/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-this-alias -- a small fake of the browser's storage */
/**
 * G12: a drive the browser holds is never lost to a version or a world that cannot read it. When a save cannot be
 * used here it is set aside, and the store tries it again last, so the build (or the road) that wrote it can pick it
 * up again. Only the first one set aside is kept: a later unreadable save does not write over it.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { createCampaign } from '../src/race';
import { BrowserSaveStore } from '../src/storage';
import { encodeSave } from '../src/storage/save';
import { VEHICLES, createVehicleState } from '../src/vehicles';

/** Small IndexedDB with the parts BrowserSaveStore uses (as tests/storage-connection.test.ts). */
class FakeIDB {
  data = new Map<string, any>(); opens = 0; connections: any[] = []; private tail: Promise<unknown> = Promise.resolve(); quota = false;
  open() { this.opens++; const req: any = {}; const self = this;
    const db: any = { closed: false, objectStoreNames: { contains: () => true }, createObjectStore() {}, close() { db.closed = true; }, onversionchange: null, onclose: null,
      addEventListener(t: string, f: any) { if (t === 'close') db.onclose = f; },
      transaction(_s: string, mode: string) { if (db.closed) throw new DOMException('The database connection is closing.', 'InvalidStateError');
        const tx: any = { error: null, ops: [] as any[], aborted: false, abort() { tx.aborted = true; } };
        tx.objectStore = () => ({ get: (k: string) => { const r: any = {}; tx.ops.push(() => { r.result = work.get(k); r.onsuccess?.(); }); return r; }, put: (v: any, k: string) => tx.ops.push(() => work.set(k, v)), delete: (k: string) => tx.ops.push(() => work.delete(k)) });
        let work = new Map(); const run = async () => { await null; work = new Map(self.data); while (tx.ops.length && !tx.aborted) { tx.ops.shift()(); await null; } if (mode === 'readwrite' && self.quota && !tx.aborted) { tx.aborted = true; tx.error = new DOMException('full', 'QuotaExceededError'); }
          if (tx.aborted) tx.onabort?.(); else { if (mode === 'readwrite') self.data = work; tx.oncomplete?.(); } };
        self.tail = self.tail.then(run); return tx; } };
    this.connections.push(db); queueMicrotask(() => { req.result = db; req.onsuccess?.(); }); return req; }
}
const snap = (elapsedS: number, seed = 1): any => { const carId = VEHICLES[0]!.id, campaign = createCampaign({ carId, vehicleIds: VEHICLES.map(v => v.id), seed }); campaign.elapsedS = elapsedS; campaign.worldUtcMs += elapsedS * 1000; campaign.progressM = campaign.validatedProgressM = elapsedS * 30; return { schemaVersion: 1, releaseId: 'r', datasetId: 'd', routeHash: 'h', campaign, vehicle: createVehicleState(carId), globalPosition: { lat: 49, lon: -123, height: 5 }, settingsRef: 's' }; };
/** The same drive saved against another road (a different build's route, or another stage), which this one refuses. */
const otherRoad = async (elapsedS: number) => encodeSave({ ...snap(elapsedS), datasetId: 'd2', routeHash: 'h2' } as any);
const HERE = { datasetId: 'd', routeHash: 'h' }, THERE = { datasetId: 'd2', routeHash: 'h2' };
afterEach(() => vi.unstubAllGlobals());

it('gives back a save set aside for another road once that road is the one asking', async () => {
  const f = new FakeIDB(); vi.stubGlobal('indexedDB', f); const store = new BrowserSaveStore();
  const there = await otherRoad(9000);
  f.data.set('current', there);
  // This road cannot use it, and this build saves its own drive over the top.
  await expect(store.load(HERE)).rejects.toBeDefined();
  await store.save(snap(0));
  expect(f.data.get('current')).not.toBe(there);
  // Nothing else will do: the set-aside save is the last thing tried, and the road it belongs to gets it back.
  const back = await store.load(THERE);
  expect(back?.snapshot.campaign.elapsedS).toBe(9000);
  // A world that can read neither still gets a clear refusal rather than someone else's drive.
  await expect(store.load({ datasetId: 'd3', routeHash: 'h3' })).rejects.toBeDefined();
});

it('keeps the first save set aside and does not write a later one over it', async () => {
  const f = new FakeIDB(); vi.stubGlobal('indexedDB', f); const store = new BrowserSaveStore();
  const first = await otherRoad(9000), second = await encodeSave({ ...snap(9500), datasetId: 'd3', routeHash: 'h3' } as any);
  f.data.set('current', first); await expect(store.load(HERE)).rejects.toBeDefined(); await store.save(snap(0));
  expect(f.data.get('unreadable')).toBe(first);
  f.data.set('current', second); await expect(store.load(HERE)).rejects.toBeDefined(); await store.save(snap(1));
  expect(f.data.get('unreadable')).toBe(first);
  expect([...f.data.values()].includes(second)).toBe(false);
});
