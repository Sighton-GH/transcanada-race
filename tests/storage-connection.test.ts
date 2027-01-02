/* eslint-disable @typescript-eslint/no-explicit-any -- saves made by hand */
import { afterEach, expect, it, vi } from 'vitest';
import { createCampaign } from '../src/race';
import { BrowserSaveStore, DriveTab } from '../src/storage';
import { encodeSave } from '../src/storage/save';
import { VEHICLES, createVehicleState } from '../src/vehicles';
import { FakeIDB } from './support/fake-storage';

const snap = (elapsedS: number, seed = 1): any => { const carId = VEHICLES[0]!.id, campaign = createCampaign({ carId, vehicleIds: VEHICLES.map(v => v.id), seed }); campaign.elapsedS = elapsedS; campaign.worldUtcMs += elapsedS * 1000; campaign.progressM = campaign.validatedProgressM = elapsedS * 30; return { schemaVersion: 1, releaseId: 'r', datasetId: 'd', routeHash: 'h', campaign, vehicle: createVehicleState(carId), globalPosition: { lat: 49, lon: -123, height: 5 }, settingsRef: 's' }; };
afterEach(() => vi.unstubAllGlobals());
it('times out a silent IndexedDB open and closes any eventual late connection before a fresh open',async()=>{
  vi.useFakeTimers();const requests:any[]=[];vi.stubGlobal('indexedDB',{open:()=>{const request:any={};requests.push(request);return request;}});
  const store=new BrowserSaveStore(),opening=store.open().catch(error=>error);try{
   await vi.advanceTimersByTimeAsync(10_001);
   expect(await Promise.race([opening,Promise.resolve('still pending')])).toMatchObject({code:'unavailable',message:expect.stringMatching(/timed out/i)});
   const old={close:vi.fn()};requests[0].result=old;requests[0].onsuccess();expect(old.close).toHaveBeenCalledOnce();
   const fresh=store.open(),next={close:vi.fn()};requests[1].result=next;requests[1].onsuccess();await fresh;store.close();expect(next.close).toHaveBeenCalledOnce();
  }finally{store.close();vi.useRealTimers();}
});
it('settles a silent open immediately on close without waiting for a browser callback',async()=>{
  const request:any={};vi.stubGlobal('indexedDB',{open:()=>request});const store=new BrowserSaveStore(),opening=store.open().catch(error=>error);
  store.close();for(let i=0;i<10;i++)await Promise.resolve();
  expect(await Promise.race([opening,Promise.resolve('still pending')])).toMatchObject({code:'unavailable',message:expect.stringMatching(/closed/i)});
  const late={close:vi.fn()};request.result=late;request.onsuccess();expect(late.close).toHaveBeenCalledOnce();
});
it('times out a silent readonly pair and allows a later fresh read without acknowledging it',async()=>{
  const f=new FakeIDB();vi.stubGlobal('indexedDB',f);const store=new BrowserSaveStore();await store.save(snap(100));
  const db=f.connections[0],transaction=db.transaction.bind(db);let reads=0;const hung={abort:vi.fn(),objectStore:()=>({get:()=>({})})};
  db.transaction=(name:string,mode:string)=>mode==='readonly'&&++reads===2?hung:transaction(name,mode);
  vi.useFakeTimers();const reading=store.load().catch(error=>error);try{
   await vi.advanceTimersByTimeAsync(10_001);expect(await Promise.race([reading,Promise.resolve('still pending')])).toMatchObject({code:'unavailable',message:expect.stringMatching(/timed out/i)});
   expect(hung.abort).toHaveBeenCalledOnce();expect((await store.load())!.snapshot.campaign.elapsedS).toBe(100);
  }finally{store.close();vi.useRealTimers();}
});
it('settles a silent readonly pair immediately on close and does not acknowledge stale data',async()=>{
  const f=new FakeIDB();vi.stubGlobal('indexedDB',f);const store=new BrowserSaveStore(),other=new BrowserSaveStore();await store.load();await other.save(snap(500));
  const db=f.connections[0],transaction=db.transaction.bind(db);let reads=0;let waiting:()=>void=()=>undefined;const reached=new Promise<void>(resolve=>{waiting=resolve;});const hung={abort:vi.fn(),objectStore:()=>({get:()=>({})})};
  db.transaction=(name:string,mode:string)=>{if(mode==='readonly'&&++reads===2){waiting();return hung;}return transaction(name,mode);};
  const reading=store.load().catch(error=>error);await reached;store.close();for(let i=0;i<10;i++)await Promise.resolve();
  expect(await Promise.race([reading,Promise.resolve('still pending')])).toMatchObject({code:'unavailable',message:expect.stringMatching(/closed/i)});expect(hung.abort).toHaveBeenCalledOnce();
  await expect(store.save(snap(100),{keepOthers:true})).rejects.toMatchObject({code:'conflict'});expect((await other.load())!.snapshot.campaign.elapsedS).toBe(500);
});
it('saving works again after the browser closed the storage connection', async () => {
  const f = new FakeIDB(); vi.stubGlobal('indexedDB', f); const s = new BrowserSaveStore(); await s.save(snap(1)); f.browserClosesConnections();
  const results: string[] = []; for (const t of [100, 200, 300]) results.push(await s.save(snap(t)).then(() => 'saved', e => `${e.name}: ${e.message}`));
  expect(results).toEqual(['saved', 'saved', 'saved']);
});
it('does not reopen storage for a write still queued when that store is closed', async () => {
  const f = new FakeIDB(); vi.stubGlobal('indexedDB', f); const store = new BrowserSaveStore(); await store.save(snap(100));
  const opens = f.opens, queued = store.save(snap(200)); store.close();
  await expect(queued).rejects.toMatchObject({ code: 'unavailable' });expect(f.opens).toBe(opens);
  // A deliberate fresh operation can reconnect; the abandoned queued write never replaced the old save.
  expect((await store.load())!.snapshot.campaign.elapsedS).toBe(100);await store.save(snap(300),{keepOthers:true});expect((await store.load())!.snapshot.campaign.elapsedS).toBe(300);
});
it('does not retry an authorized replacement after closing the store while its original pair was being read', async () => {
  const f = new FakeIDB(); vi.stubGlobal('indexedDB', f); const store = new BrowserSaveStore(), other = new BrowserSaveStore(); await store.save(snap(100));
  const raw = store as any, pair = raw.pair.bind(raw); let release:()=>void=()=>undefined, obtained:()=>void=()=>undefined;
  const gate=new Promise<void>(resolve=>{release=resolve;}), reading=new Promise<void>(resolve=>{obtained=resolve;});
  vi.spyOn(raw,'pair').mockImplementationOnce(async(...args:unknown[])=>{const result=await pair(...args);obtained();await gate;return result;});
  const replacing=store.save(snap(200));try{
   await reading;store.close();await other.save(snap(500));release();
   await expect(replacing).rejects.toMatchObject({code:'unavailable'});expect((await other.load())!.snapshot.campaign.elapsedS).toBe(500);
  }finally{release();}
});
it('accepts a committed write receipt after close without resetting a newer connection’s known save', async () => {
  const f=new FakeIDB();vi.stubGlobal('indexedDB',f);const store=new BrowserSaveStore(),other=new BrowserSaveStore();await store.save(snap(100));
  const db=f.connections[0],transaction=db.transaction.bind(db);let release:()=>void=()=>undefined,committed:()=>void=()=>undefined,intercept=true;
  const gate=new Promise<void>(resolve=>{release=resolve;}),written=new Promise<void>(resolve=>{committed=resolve;});
  db.transaction=(name:string,mode:string)=>{
   const tx=transaction(name,mode);if(mode==='readwrite'&&intercept){intercept=false;let complete:()=>void=()=>undefined;
    Object.defineProperty(tx,'oncomplete',{set:(handler:()=>void)=>{complete=handler;},get:()=>()=>{committed();void gate.then(complete);}});
   }return tx;
  };
  const saving=store.save(snap(200));try{
   await written;store.close();expect((await other.load())!.snapshot.campaign.elapsedS).toBe(200);await other.save(snap(500));
   expect((await store.load())!.snapshot.campaign.elapsedS).toBe(500);release();await saving;
   await store.save(snap(600),{keepOthers:true});expect((await other.load())!.snapshot.campaign.elapsedS).toBe(600);
  }finally{release();}
});
it('does not acknowledge a save if its connection closes between decoding and acceptance',async()=>{
  const f=new FakeIDB();vi.stubGlobal('indexedDB',f);const store=new BrowserSaveStore(),other=new BrowserSaveStore();await store.load();await other.save(snap(500));
  expect(await store.load({},snapshot=>{store.close();return snapshot;})).toBeNull();
  await expect(store.save(snap(100),{keepOthers:true})).rejects.toMatchObject({code:'conflict'});expect((await other.load())!.snapshot.campaign.elapsedS).toBe(500);
});
it('does not reopen a closed store for a file import that was still decoding',async()=>{
  const f=new FakeIDB();vi.stubGlobal('indexedDB',f);const store=new BrowserSaveStore();await store.save(snap(100));const text=await encodeSave(snap(500)),opens=f.opens;
  const importing=store.import(text);store.close();await expect(importing).rejects.toMatchObject({code:'unavailable'});expect(f.opens).toBe(opens);
  expect((await store.load())!.snapshot.campaign.elapsedS).toBe(100);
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
it('does not acknowledge the current save if a read is abandoned during decoding', async () => {
  const f = new FakeIDB(); vi.stubGlobal('indexedDB', f); const one = new BrowserSaveStore(), two = new BrowserSaveStore();
  await one.load(); await two.save(snap(200)); let current = true;
  expect(await one.load({}, snapshot => { current = false; return snapshot; }, () => current)).toBeNull();
  await expect(one.save(snap(10), { keepOthers: true })).rejects.toMatchObject({ code: 'conflict' });
  expect((await two.load())!.snapshot.campaign.elapsedS).toBe(200);
  // A later intentional read can safely acknowledge and continue the other drive.
  expect((await one.load())!.snapshot.campaign.elapsedS).toBe(200); await one.save(snap(210), { keepOthers: true });
  expect((await two.load())!.snapshot.campaign.elapsedS).toBe(210);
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
it('cancels released pending drive locks and cannot adopt a superseded grant for a new drive',async()=>{
 const pending:{signal?:AbortSignal;grant:()=>Promise<void>}[]=[],locks={request:(_name:string,options:{signal?:AbortSignal},grant:()=>Promise<void>)=>{pending.push({signal:options.signal,grant});return new Promise(()=>undefined);},query:async()=>({held:[]})};
 vi.stubGlobal('navigator',{locks});const tab=new DriveTab();
 for(let i=0;i<100;i++){tab.set(true);tab.set(false);}tab.set(true);
 expect(pending).toHaveLength(101);expect(pending.slice(0,-1).every(request=>request.signal?.aborted)).toBe(true);expect(pending.at(-1)!.signal?.aborted).toBe(false);
 // Some implementations may ignore cancellation; a queued stale grant must still be released immediately.
 const stale=pending[0]!.grant(),current=pending.at(-1)!.grant();await expect(stale).resolves.toBeUndefined();expect(await Promise.race([current.then(()=>true),Promise.resolve(false)])).toBe(false);
 tab.set(false);await expect(current).resolves.toBeUndefined();
});
it('does not break driving when a partial Web Locks implementation throws synchronously',()=>{
 const locks={request:vi.fn(()=>{throw new Error('Web Locks unavailable');}),query:async()=>({held:[]})};vi.stubGlobal('navigator',{locks});const tab=new DriveTab();
 expect(()=>tab.set(true)).not.toThrow();expect(()=>tab.set(false)).not.toThrow();expect(locks.request).toHaveBeenCalledOnce();
});
it('bounds stalled advisory lock queries, releases cancelled callers, and retries once the native query settles',async()=>{
 vi.useFakeTimers();let finish:(value:{held:{name:string}[]})=>void=()=>undefined;
 const query=vi.fn(()=>new Promise<{held:{name:string}[]}>(resolve=>{finish=resolve;}));vi.stubGlobal('navigator',{locks:{query}});const tab=new DriveTab(),lifetime=new AbortController();
 try{const first=tab.another(lifetime.signal);lifetime.abort();await expect(first).resolves.toBe(false);expect(query).toHaveBeenCalledOnce();
  const waiting=Array.from({length:20},()=>tab.another());await vi.advanceTimersByTimeAsync(2000);await expect(Promise.all(waiting)).resolves.toEqual(Array(20).fill(false));expect(query).toHaveBeenCalledOnce();
  finish({held:[]});await Promise.resolve();await Promise.resolve();query.mockResolvedValueOnce({held:[{name:'transcanada-race:drive'}]});await expect(tab.another()).resolves.toBe(true);expect(query).toHaveBeenCalledTimes(2);
 }finally{finish({held:[]});vi.useRealTimers();}
});
