/* global indexedDB, navigator, isSecureContext, structuredClone */
/** Actual Chromium/IndexedDB persistence audit. Run: node tests/storage-browser.mjs */
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const executablePath = process.env.TCR_CHROME_PATH ?? '/tmp/tcr-chrome/opt/google/chrome/chrome';
const profile = await mkdtemp(join(tmpdir(), 'tcr-storage-audit-'));
const server = await createServer({ server: { host: '127.0.0.1', port: 4182, strictPort: true }, logLevel: 'error' });
await server.listen();
let browser;
const consoleErrors = [];
async function launch() {
  browser = await chromium.launchPersistentContext(profile, { executablePath, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', error => consoleErrors.push(error.message));
  await page.route('http://127.0.0.1:4182/storage-audit', route => route.fulfill({ body: '<!doctype html><title>Persistence audit</title><p>Actual browser IndexedDB fixture</p>', contentType: 'text/html' }));
  await page.goto('http://127.0.0.1:4182/storage-audit');
  return page;
}
try {
  const page = await launch();
  const report = await page.evaluate(async () => {
    const { BrowserSaveStore, encodeSave } = await import('/src/storage/index.ts');
    const { createCampaign } = await import('/src/race/campaign.ts');
    const { createVehicleState, VEHICLES } = await import('/src/vehicles/index.ts');
    const assert = (condition, message) => { if (!condition) throw new Error(message); };
    const source = { schemaVersion: 1, releaseId: 'browser-storage-fixture', datasetId: 'test-world', routeHash: 'test-route', campaign: createCampaign({ carId: VEHICLES[0].id, vehicleIds: VEHICLES.map(v => v.id), seed: 99 }), vehicle: createVehicleState(VEHICLES[0].id), globalPosition: { lat: 49.37, lon: -123.27, height: 5 }, settingsRef: 'settings-v1' };
    const store = new BrowserSaveStore('tcr-browser-audit');
    assert(await store.load() === null, 'Fresh store must be empty');
    await store.save(source);
    let loaded = await store.load();
    assert(loaded.snapshot.campaign.rivals.length === 15 && !loaded.usedBackup, 'Initial save should preserve all rivals');
    source.campaign.stats.retries = 1; await store.save(source);
    const exported = await store.export();
    assert(typeof exported === 'string' && exported.includes('transcanada-race-save'), 'Export should contain actual save envelope');
    const corrupt = JSON.parse(exported); corrupt.snapshot.campaign.stats.retries = 99;
    let rejected = false; try { await store.import(JSON.stringify(corrupt)); } catch { rejected = true; }
    assert(rejected, 'Import must reject checksum corruption');
    assert((await store.load()).snapshot.campaign.stats.retries === 1, 'Rejected import must preserve existing save');
    const second = new BrowserSaveStore('tcr-browser-audit');
    const firstConcurrent = structuredClone(source); firstConcurrent.campaign.stats.retries = 2;
    const secondConcurrent = structuredClone(source); secondConcurrent.campaign.stats.retries = 3;
    await Promise.all([store.save(firstConcurrent), second.save(secondConcurrent)]);
    loaded = await store.load();
    assert([2, 3].includes(loaded.snapshot.campaign.stats.retries), 'Concurrent writer result must be complete');
    const liveRetry = loaded.snapshot.campaign.stats.retries;
    // Deliberately corrupt raw browser storage; the production loader must recover its backup.
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('tcr-browser-audit', 1);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => { const db = request.result; const tx = db.transaction('snapshots', 'readwrite'); tx.objectStore('snapshots').put('{broken', 'current'); tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => reject(tx.error); };
    });
    const recovered = await store.load();
    assert(recovered.usedBackup && [2, 3].includes(recovered.snapshot.campaign.stats.retries) && recovered.snapshot.campaign.stats.retries !== liveRetry, 'Corrupted current must recover the previous atomic snapshot');
    // A new valid save after corruption must retain that valid backup, not the corrupt current.
    source.campaign.stats.retries = 4; await store.save(source);
    assert((await store.load()).snapshot.campaign.stats.retries === 4, 'Recovery must permit later saving');
    const version = JSON.parse(await encodeSave(source)); version.version = 100;
    rejected = false; try { await store.import(JSON.stringify(version)); } catch { rejected = true; }
    assert(rejected && (await store.load()).snapshot.campaign.stats.retries === 4, 'Unsupported import must not replace save');
    second.close(); store.close();
    return { freshStore: 'PASS', atomicSave: 'PASS', all15Rivals: 'PASS', export: 'PASS', invalidImportPreservedSave: 'PASS', concurrentWriters: 'PASS', corruptedPrimaryRecoveredBackup: 'PASS', saveAfterCorruption: 'PASS', unsupportedVersionPreservedSave: 'PASS', userAgent: navigator.userAgent, secureContext: isSecureContext };
  });
  await browser.close();
  const reopened = await launch();
  const persisted = await reopened.evaluate(async () => {
    const { BrowserSaveStore } = await import('/src/storage/index.ts');
    const store = new BrowserSaveStore('tcr-browser-audit'); const saved = await store.load(); store.close();
    return { retries: saved?.snapshot.campaign.stats.retries, rivals: saved?.snapshot.campaign.rivals.length, usedBackup: saved?.usedBackup };
  });
  assert.equal(persisted.retries, 4); assert.equal(persisted.rivals, 15); assert.equal(persisted.usedBackup, false);
  assert.deepEqual(consoleErrors, []);
  console.log(JSON.stringify({ ...report, actualBrowserRestart: 'PASS', pageErrors: consoleErrors, scope: 'Actual Chromium persistence fixture; not full gameplay, real GPU, quota exhaustion or release certification.' }, null, 2));
} finally {
  await browser?.close(); await server.close(); await rm(profile, { recursive: true, force: true });
}
