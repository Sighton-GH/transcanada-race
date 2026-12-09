import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {build} from 'esbuild';

const [trace, expectedSha, callId, url] = process.argv.slice(2);
assert.ok(process.argv.length === 6, 'Usage: node scripts/replay-pilot-save.mjs TRACE.zip SHA256 CALL_ID LOCAL_PREVIEW_URL');
assert.match(expectedSha, /^[0-9a-f]{64}$/);
assert.match(callId, /^call@[0-9]+$/);
assert.match(url, /^http:\/\/127\.0\.0\.1:[0-9]+\/$/);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
assert.equal(digest(readFileSync(trace)), expectedSha, 'Trace checksum mismatch');

const require = createRequire(import.meta.url);
// A trace is an internal format; use the serializer from the pinned Playwright version.
const {parseSerializedValue} = require(join(dirname(require.resolve('playwright-core')), 'lib/protocol/serializers.js'));
const {outputFiles} = await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), entryPoints: ['src/storage/save.ts'],
  write: false, bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'silent',
});
const {encodeSave} = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const records = execFileSync('unzip', ['-p', trace, '0-trace.trace'], {
  encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
}).trimEnd().split('\n').map(line => JSON.parse(line));
const pair = records.filter(record => record.callId === callId && ['before', 'after'].includes(record.type));
assert.equal(pair.length, 2, 'Expected one recorded evaluation');
assert.equal(pair[0].params.expression, '() => window.__tcr.snapshot()');
const snapshot = parseSerializedValue(pair[1].result.value);
assert.equal(snapshot.campaign.paused, true, 'Select the paused snapshot after saving');
const save = await encodeSave(snapshot);

const gpu = process.env.TCR_CHROMIUM_GPU === '1';
const browser = await chromium.launch(gpu
  ? {headless: false, chromiumSandbox: true, args: ['--use-gl=angle', '--use-angle=gl']}
  : {args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
try {
  const page = await browser.newPage({viewport: {width: 1440, height: 900}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => globalThis.localStorage.setItem('transcanada-race:settings:v1', JSON.stringify({
    version: 1, quality: 'Minimum', api: 'webgl2', targetFps: 30, reducedMotion: true,
  })));
  const seed = new URL('restore-seed', url).href;
  await page.route(seed, route => route.fulfill({contentType: 'text/html', body: ''}));
  await page.goto(seed);
  // This browser context is disposable. Leave existing saves outside it untouched.
  await page.evaluate(encoded => new Promise((done, reject) => {
    const request = globalThis.indexedDB.open('transcanada-race-stream-pilot-saves', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('snapshots');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction('snapshots', 'readwrite');
      transaction.objectStore('snapshots').add(encoded, 'current');
      transaction.oncomplete = () => { db.close(); done(); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
    };
  }), save);
  await page.goto(`${url}?diagnostics&stream-pilot`);
  const button = page.getByRole('button', {name: /Continue journey/});
  await button.click({timeout: 45000});
  await page.waitForFunction(() => {
    const d = globalThis.__tcr?.diagnostics();
    return d?.readyToDrive || (d?.stalls > 0);
  }, undefined, {timeout: 30000});
  const result = await page.waitForFunction(start => {
    const d = globalThis.__tcr.diagnostics();
    if (d.stalls === 0 && d.simulationSeconds < start + .542) return false;
    const mark = globalThis.performance.getEntriesByName('tcr-restore:before-resume', 'mark').at(-1);
    const current = globalThis.__tcr.snapshot();
    return {restore: mark?.detail, current: {
      position: current.vehicle.position, runId: current.campaign.runId, elapsedS: current.campaign.elapsedS,
      distanceM: current.vehicle.distanceM, speedMps: current.vehicle.speedMps, structureDamage: current.vehicle.damage.structure,
      hitRivalStructureDamage: current.campaign.rivals.find(r => r.id === d.lastImpact?.otherActorId)?.vehicle.damage.structure,
      impactCount: d.impactCount, lastImpact: d.lastImpact, stalls: d.stalls, lastStall: d.lastStall,
    }};
  }, snapshot.campaign.elapsedS, {timeout: 20000}).then(handle => handle.jsonValue());
  const before = snapshot.vehicle.position;
  const drift = ({x, y, z}) => Math.hypot(x - before.x, y - before.y, z - before.z);
  const restoreDriftM = result.restore ? drift(result.restore.position) : null;
  console.log(JSON.stringify({traceCall: callId, saveSha256: digest(save), gpu, pageErrors: errors, ...result,
    restoreDriftM, resumedPositionChangeM: drift(result.current.position),
    resumedDistanceM: result.current.distanceM - snapshot.vehicle.distanceM}, null, 2));
  assert.ok(result.restore, 'The build did not record a restore boundary');
  assert.equal(result.restore.runId, snapshot.campaign.runId);
  assert.equal(result.restore.elapsedS, snapshot.campaign.elapsedS);
  assert.equal(result.restore.distanceM, snapshot.vehicle.distanceM);
  assert.equal(result.restore.clockPaused, true);
  assert.ok(restoreDriftM < 2);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
