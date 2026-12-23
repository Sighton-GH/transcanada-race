/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-this-alias -- a small fake of the browser's storage */
import { afterEach, expect, it, vi } from 'vitest';
import { createCampaign } from '../src/race';
import { BrowserSaveStore } from '../src/storage';
import { encodeSave } from '../src/storage/save';
import { VEHICLES, createVehicleState } from '../src/vehicles';

/** Small IndexedDB with the parts BrowserSaveStore uses, incl. rollback, serial read-write transactions and a connection the browser can close. */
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
  /** What Chrome and Safari do on a backing-store error, cleared site data or a lost storage process. */
  browserClosesConnections() { for (const db of this.connections) { db.closed = true; db.onclose?.(); } }
}
const snap = (elapsedS: number, seed = 1): any => { const carId = VEHICLES[0]!.id, campaign = createCampaign({ carId, vehicleIds: VEHICLES.map(v => v.id), seed }); campaign.elapsedS = elapsedS; campaign.worldUtcMs += elapsedS * 1000; campaign.progressM = campaign.validatedProgressM = elapsedS * 30; return { schemaVersion: 1, releaseId: 'r', datasetId: 'd', routeHash: 'h', campaign, vehicle: createVehicleState(carId), globalPosition: { lat: 49, lon: -123, height: 5 }, settingsRef: 's' }; };
afterEach(() => vi.unstubAllGlobals());
it('saving works again after the browser closed the storage connection', async () => {
  const f = new FakeIDB(); vi.stubGlobal('indexedDB', f); const s = new BrowserSaveStore(); await s.save(snap(1)); f.browserClosesConnections();
  const results: string[] = []; for (const t of [100, 200, 300]) results.push(await s.save(snap(t)).then(() => 'saved', e => `${e.name}: ${e.message}`));
  expect(results).toEqual(['saved', 'saved', 'saved']);
});
it('a save from a newer version of the game is not destroyed by an older one', async () => {
  const f = new FakeIDB(); vi.stubGlobal('indexedDB', f); const s = new BrowserSaveStore(); const text = JSON.parse(await encodeSave(snap(9000))); text.version = 2; const newer = JSON.stringify(text); f.data.set('current', newer); f.data.set('backup', newer);
  const message = await s.load().then(() => 'loaded', e => e.message); await s.save(snap(0));
  expect({ message, kept: [...f.data.values()].includes(newer) }).toEqual({ message, kept: true });
});
