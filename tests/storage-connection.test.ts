/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-this-alias -- a small fake of the browser's storage */
import { afterEach, expect, it, vi } from 'vitest';
import { createCampaign } from '../src/race';
import { BrowserSaveStore, DriveTab } from '../src/storage';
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
it('never writes over a drive another tab has saved since, unless told to', async () => {
  const f = new FakeIDB(); vi.stubGlobal('indexedDB', f); const one = new BrowserSaveStore(), two = new BrowserSaveStore(), kept = { keepOthers: true };
  const at = async (s: BrowserSaveStore) => (await s.load())!.snapshot.campaign.elapsedS;
  expect(await one.load()).toBeNull(); expect(await two.load()).toBeNull();
  await one.save(snap(100), kept); await one.save(snap(200), kept);
  expect(await one.changedElsewhere()).toBe(false); expect(await two.changedElsewhere()).toBe(true);
  await expect(two.save(snap(5, 2), kept)).rejects.toMatchObject({ code: 'conflict' });
  await expect(two.save(snap(6, 2), kept)).rejects.toMatchObject({ code: 'conflict' });
  // Having read it, this tab may go on from it; then the first one is held back in turn.
  expect(await at(two)).toBe(200); await two.save(snap(300), kept);
  await expect(one.save(snap(250), kept)).rejects.toMatchObject({ code: 'conflict' });
  await one.save(snap(250)); expect(await at(one)).toBe(250); expect(await two.changedElsewhere()).toBe(true);
  // The drive that was replaced on purpose is still the backup.
  const live = f.data.get('current'); f.data.set('current', 'broken'); expect((await two.load())!.snapshot.campaign.elapsedS).toBe(300); f.data.set('current', live);
});
it('preserves an existing drive if another tab could not read storage during startup', async () => {
  const f = new FakeIDB(); vi.stubGlobal('indexedDB', f);
  const owner = new BrowserSaveStore(), unseen = new BrowserSaveStore();
  await owner.save(snap(100), { keepOthers: true });
  // A fresh store has no known saved copy (as after a failed initial read).
  expect(await unseen.changedElsewhere()).toBe(true);
  await expect(unseen.save(snap(0, 2), { keepOthers: true })).rejects.toMatchObject({ code: 'conflict' });
  expect((await owner.load())!.snapshot.campaign.elapsedS).toBe(100);
  // The owner can explicitly read, then continue or intentionally replace it.
  expect((await unseen.load())!.snapshot.campaign.elapsedS).toBe(100);
  await unseen.save(snap(200), { keepOthers: true });
  expect((await owner.load())!.snapshot.campaign.elapsedS).toBe(200);
});
it('lets only one of two saves made at the same moment through', async () => {
  const f = new FakeIDB(); vi.stubGlobal('indexedDB', f); const one = new BrowserSaveStore(), two = new BrowserSaveStore(); await one.load(); await two.load();
  const done = await Promise.allSettled([one.save(snap(1), { keepOthers: true }), two.save(snap(2, 2), { keepOthers: true })]);
  expect(done.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
});
it('knows whether another tab has a drive under way, from Web Locks where the browser has them', async () => {
  const held: Array<{ name: string }> = [];
  const locks = { request: async (name: string, _o: unknown, run: () => Promise<void>) => { await null; const lock = { name }; held.push(lock); await run(); held.splice(held.indexOf(lock), 1); }, query: async () => ({ held: [...held] }) };
  const one = new DriveTab(), two = new DriveTab(), settle = async () => { for (let i = 0; i < 9; i++) await null; };
  vi.stubGlobal('navigator', {}); // Node 24.5 and newer has Web Locks of its own.
  one.set(true); await settle(); expect(await two.another()).toBe(false);
  one.set(false); vi.stubGlobal('navigator', { locks });
  one.set(true); await settle(); expect(await one.another()).toBe(false); expect(await two.another()).toBe(true);
  two.set(true); await settle(); expect(await one.another()).toBe(true);
  two.set(false); await settle(); expect(await one.another()).toBe(false);
  // Given up before the browser answered.
  one.set(false); two.set(true); two.set(false); await settle(); expect(held).toEqual([]);
});
