/**
 * Visual audit: opens the built game, puts the car at chosen places on the race route by
 * importing a seeded save, and saves a screenshot of each. For looking at, not a test.
 *
 *   npm run build
 *   node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4195 --strictPort
 *   node scripts/visual-audit.mjs --list                        places, tunnels, bridges and joins with their km
 *   node scripts/visual-audit.mjs --out shots --set tour        one of the sets below
 *   node scripts/visual-audit.mjs --out shots --only yale,hope  some shots of any set
 *   node scripts/visual-audit.mjs --out shots --shot '{"id":"x","km":12.5,"hour":21,"view":"cockpit"}'
 *
 * Options: --url (default http://127.0.0.1:4195), --quality Minimum|Low|Medium|High|..., --size 1280x720,
 * --hud (keep the HUD on screen), --menu (menu and garage views of every car), --settle MS.
 * TCR_CHROMIUM_PATH names another Chromium than Playwright's own; TCR_CHROMIUM_GPU=1 uses a real display and GPU.
 * --part 1/3 runs a third of a set, so that each invocation stays short on a software renderer.
 *
 * A shot: id, km (joined race chainage), view chase|cockpit, hour (local solar-ish hour, UTC-7),
 * month (1-12), season, weather clear|rain|snow|fog, turn (degrees the car is turned from the road
 * direction), lane (metres right of the centre line), car, race (true: rivals placed around the car).
 * The save goes through the game's own import and validation. Nothing in the game is changed.
 */
/* global document, window, localStorage, Response */
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {build} from 'esbuild';

const args = process.argv.slice(2), has = name => args.includes('--' + name);
const option = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args[i + 1]; };
const root = fileURLToPath(new URL('..', import.meta.url)), url = option('url', 'http://127.0.0.1:4195');
const out = resolve(option('out', 'visual-audit')), quality = option('quality', 'Medium'), settle = Number(option('settle', 2500));
const [width, height] = option('size', '1280x720').split('x').map(Number);
if(has("fleet")){
 const {fleet}=await import("./fleet-audit.mjs");
 await fleet(out,width,height,Number(option("level",5)),option("only"));
 process.exit(0);
}
if(has("vehicle")){
 const {inspectVehicle}=await import("./vehicle-audit.mjs");
 await inspectVehicle(out,option("vehicle"),width,height,Number(option("level",5)),option("views","0,1,2,3,4,5,6,7,8,9,10,11,low,top,under,driver,door,wheel").split(","),Number(option("model",0)),has("compare"));
 process.exit(0);
}

/** Every shot by set. Kilometres are joined race chainage (--list). */
export const SETS = {
  tour: [
    {id: 'start', km: 0.12}, {id: 'upper-levels', km: 8}, {id: 'metro-interchange', km: 20.5}, {id: 'port-mann', km: 45.2},
    {id: 'fraser-valley', km: 90}, {id: 'station', km: 91.9}, {id: 'hope', km: 169.5}, {id: 'hope-join', km: 171.24},
    {id: 'yale', km: 194.6}, {id: 'canyon-outside', km: 195.72}, {id: 'canyon-portal', km: 195.84}, {id: 'canyon-inside', km: 196},
    {id: 'alexandra-bridge', km: 214}, {id: 'lytton', km: 278.7}, {id: 'cache-creek', km: 363.5}, {id: 'cache-creek-join', km: 364.1},
    {id: 'kamloops', km: 443.4}, {id: 'kamloops-join', km: 448.34}, {id: 'chase', km: 501.4}, {id: 'salmon-arm', km: 556.3},
    {id: 'sicamous', km: 583.8}, {id: 'revelstoke', km: 655.4}, {id: 'snowshed', km: 701.7}, {id: 'rogers-pass', km: 723.6},
    {id: 'golden', km: 804.5}, {id: 'kicking-horse', km: 812.9}, {id: 'field', km: 858.5}, {id: 'lake-louise', km: 884.3},
    {id: 'castle', km: 909.7}, {id: 'banff-finish', km: 943.3},
  ],
  light: [
    {id: 'cockpit-day', km: 8, view: 'cockpit'}, {id: 'cockpit-canyon', km: 194.6, view: 'cockpit'}, {id: 'cockpit-tunnel', km: 196, view: 'cockpit'},
    {id: 'dawn', km: 90, hour: 5.4}, {id: 'dusk', km: 90, hour: 20.6}, {id: 'dusk-mountain', km: 723.6, hour: 19.5}, {id: 'night', km: 90, hour: 1},
    {id: 'night-town', km: 443.4, hour: 1}, {id: 'night-cockpit', km: 20.5, hour: 23, view: 'cockpit'}, {id: 'night-tunnel', km: 196, hour: 1},
    {id: 'rain', km: 8, weather: 'rain'}, {id: 'rain-cockpit', km: 45.2, weather: 'rain', view: 'cockpit'}, {id: 'fog', km: 90, weather: 'fog'},
    {id: 'snow', km: 723.6, weather: 'snow'}, {id: 'winter-clear', km: 884.3, season: 'winter'}, {id: 'autumn', km: 655.4, season: 'autumn'},
    {id: 'look-back', km: 8, turn: 180}, {id: 'look-right', km: 8, turn: 90}, {id: 'look-left', km: 45.2, turn: -90}, {id: 'low-sun-ahead', km: 90, hour: 7},
  ],
};

const bundle = await build({
  absWorkingDir: root, write: false, bundle: true, format: 'esm', platform: 'node', target: 'node22', logLevel: 'silent',
  stdin: {resolveDir: join(root, 'scripts'), loader: 'ts', contents: `
    export {loadRaceWorld} from '../src/world/race-world';
    export {localVerticalAt} from '../src/world/race-vertical';
    export {tunnelSpans} from '../src/world/tunnel-lining';
    export {racePlaces, RACE_SECTIONS} from '../src/race/legs';
    export {stationsForRoute} from '../src/world/fuel-stations';
    export {createVehicleState, getVehicleDefinition, VEHICLES} from '../src/vehicles';
    export {createCampaign} from '../src/race';
    export {encodeSave, ROAD_GEOMETRY_VERSION} from '../src/storage/save';
    export {ROAD_SURFACE_RISE_M} from '../src/world/road-surface';`},
});
const game = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const race = await game.loadRaceWorld(async input => new Response(Uint8Array.from(readFileSync(join(root, 'dist', String(input))))));
const {route, manifest} = race;

if (has('list')) {
  const km = m => (m / 1000).toFixed(2).padStart(8), rows = [];
  for (const place of game.racePlaces()) rows.push([place.startM, `place    ${place.name}`]);
  for (const section of game.RACE_SECTIONS) rows.push([section.startM, `join     ${section.leg.title}`]);
  for (const [a, b] of game.tunnelSpans(route)) rows.push([a, `tunnel   ${(b - a).toFixed(0)} m`]);
  for (const station of game.stationsForRoute(route.id)) rows.push([station.chainageM ?? 0, `station  ${station.name ?? station.id}`]);
  let open;
  for (const p of route.points) {
    if (p.structure === 'bridge') open ??= p.chainage;
    else if (open !== undefined) { if (p.chainage - open > 150) rows.push([open, `bridge   ${(p.chainage - open).toFixed(0)} m`]); open = undefined; }
  }
  for (const [m, text] of rows.sort((a, b) => a[0] - b[0])) console.log(km(m), text);
  process.exit(0);
}

const quat = (a, b) => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});
/** A paused save with the car standing at a shot's place, time and weather. */
async function seedSave(shot) {
  const def = game.getVehicleDefinition(shot.car ?? 'atlas-v16'), at = shot.km * 1000, p = route.sample(at);
  const lane = shot.lane ?? Math.min(2.2, p.width * .23), heading = p.heading + (shot.turn ?? 0) * Math.PI / 180;
  const vehicle = game.createVehicleState(def, {
    x: p.x + Math.cos(p.heading) * lane, y: p.y + game.ROAD_SURFACE_RISE_M + .05 + def.cogHeightM, z: p.z - Math.sin(p.heading) * lane,
  });
  vehicle.heading = heading;
  const {rotation} = game.localVerticalAt(route.frame, vehicle.position);
  const pitch = Math.atan(p.grade) * Math.cos((shot.turn ?? 0) * Math.PI / 180);
  vehicle.rotation = quat(quat(rotation, {x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2)}), {x: Math.sin(-pitch / 2), y: 0, z: 0, w: Math.cos(pitch / 2)});
  const season = shot.season ?? (shot.weather === 'snow' ? 'winter' : 'summer'), month = shot.month ?? {spring: 4, summer: 7, autumn: 10, winter: 1}[season];
  const startUtcMs = Date.UTC(2026, month - 1, 15, 0) + ((shot.hour ?? 11) + 7) * 3600e3;
  const offset = route.data.nationalChainageOffsetMetres ?? 0;
  const campaign = game.createCampaign({
    carId: def.id, vehicleIds: game.VEHICLES.map(v => v.id), mode: 'free-drive', seed: 0xaca2026, season, startUtcMs,
    initialWeather: shot.weather ?? 'clear', canonicalChainageOffsetM: offset,
  });
  if (!shot.traffic) campaign.traffic.density = 0;
  const every = campaign.nextCheckpointM || 10_000;
  Object.assign(campaign, {
    paused: true, elapsedS: 1, worldUtcMs: startUtcMs + 1000, progressM: at, validatedProgressM: at, datasetId: route.id, routeHash: manifest.route.sha256,
    checkpointM: Math.floor(at / every) * every, nextCheckpointM: (Math.floor(at / every) + 1) * every,
  });
  Object.assign(campaign.weather, {nextChangeS: 1e6, ...(shot.weatherState ?? {})});
  return game.encodeSave({
    schemaVersion: 1, canyonVersion: game.ROAD_GEOMETRY_VERSION, releaseId: 'development-v0.1', datasetId: route.id, routeHash: manifest.route.sha256, campaign, vehicle,
    globalPosition: route.frame.toGlobal(vehicle.position), settingsRef: 'settings:v1', runtime: {performanceMode: false, camera: shot.view ?? 'chase'},
  });
}

let shots = option('shot') ? [].concat(JSON.parse(option('shot'))) : SETS[option('set', 'tour')];
if (option('only')) { const ids = option('only').split(','); shots = Object.values(SETS).flat().filter(shot => ids.includes(shot.id)); }
if (option('part')) { const [n, of] = option('part').split('/').map(Number), size = Math.ceil(shots.length / of); shots = shots.slice((n - 1) * size, n * size); }
mkdirSync(out, {recursive: true});

const browser = await chromium.launch(process.env.TCR_CHROMIUM_GPU === '1' ? {headless: false} : {...(process.env.TCR_CHROMIUM_PATH ? {executablePath: process.env.TCR_CHROMIUM_PATH} : {}), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']});
const report = [];
try {
  const page = await browser.newPage({viewport: {width, height}});
  page.setDefaultTimeout(120_000);
  const errors=[];
  page.on('pageerror', error => {errors.push(error.message);console.log('page error:',error.message.slice(0,300));});
  page.on('console', message => {if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(preset => localStorage.setItem('transcanada-race:settings:v1', JSON.stringify({version: 1, quality: preset, api: 'webgl2', targetFps: 30, reducedMotion: true, muted: true})), quality);
  await page.goto(url + '/?diagnostics');
  await page.waitForFunction(() => typeof window.__tcr === 'object');
  const save = async name => {
    assert.deepEqual(errors,[],'Cannot use a view with browser errors as visual audit evidence');
    const png=await page.screenshot();
    assert.deepEqual(errors,[],'Browser error during visual capture');
    writeFileSync(join(out,name+'.png'),png);console.log('saved',name);
  };
  if (has('menu')) {
    if (!has('hud')) await page.addStyleTag({content: 'body>*:not(#app){visibility:hidden}#menu,#overlay,#toast{opacity:0!important}'});
    for (const def of game.VEHICLES.filter(v => !option('car') || option('car').split(',').includes(v.id))) {
      await page.evaluate(id => { const b = document.createElement('button'); b.dataset.action = 'select-car'; b.dataset.value = b.dataset.car = id; b.id = 'audit-car'; document.querySelector('#app').append(b); b.click(); b.remove(); }, def.id);
      await page.waitForTimeout(settle); await save('car-' + def.id);
    }
  } else {
    if (!has('hud')) await page.addStyleTag({content: '#hud,#toast,#overlay,#story,#place-sign,#menu,#crash-banner,#watch-banner,#race-countdown{opacity:0!important}'});
    await page.evaluate(() => { const input = document.createElement('input'); input.type = 'file'; input.id = 'import-save'; input.style.cssText = 'position:fixed;left:-99px'; document.body.append(input); });
    for (const shot of shots) {
      const started = Date.now();
      await page.setInputFiles('#import-save', {name: 'audit.json', mimeType: 'application/json', buffer: Buffer.from(await seedSave(shot))});
      const expected={m:shot.km*1000,view:shot.view??'chase'};
      await page.waitForFunction(({m,view}) => { const t = window.__tcr.driveTelemetry(); return t.mode === 'driving' && !t.paused && t.cameraMode===view && Math.abs(t.progressM - m) < 5; }, expected);
      await page.waitForTimeout(shot.settle ?? settle);
      const state = await page.evaluate(() => { const d=window.__tcr.diagnostics(); return {render:d.render,toast:document.querySelector('#toast')?.textContent,telemetry:window.__tcr.driveTelemetry()}; });
      const t=state.telemetry;
      assert.equal(t.mode,'driving',`${shot.id}: not driving`);assert.equal(t.paused,false,`${shot.id}: drive paused`);
      assert.equal(t.cameraMode,expected.view,`${shot.id}: wrong camera`);
      assert.ok(Math.abs(t.progressM-expected.m)<5,`${shot.id}: requested ${expected.m}m, actual ${t.progressM}m`);
      await save(shot.id);
      const {drawTrace, ...render} = state.render; delete render.frameQueue; delete render.renderer;
      report.push({...shot,quality,actualM:t.progressM,heading:t.heading,viewHeading:t.viewHeading,seconds:(Date.now()-started)/1000,toast:state.toast,cpuMs:drawTrace.at(-1)?.cpuMs,...render});
      const last = report.at(-1); console.log(shot.id, JSON.stringify({s: last.seconds, draws: last.drawCalls, active: last.activeMeshes, triangles: last.activeIndices / 3, trees: last.trees, toast: last.toast}));
    }
  }
} finally { await browser.close(); }
if (report.length) writeFileSync(join(out, `report-${Date.now()}.json`), JSON.stringify(report, null, 1));
