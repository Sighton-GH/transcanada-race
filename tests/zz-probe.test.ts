// @vitest-environment happy-dom
/* eslint-disable */
// @ts-nocheck
import { appendFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
import { pickLane } from '../src/ai/police-driving';
import { createPursuit } from '../src/ai/pursuit';
import { createTraffic } from '../src/ai/traffic';
import { createWorldActors } from '../src/ai/world-actors';
import { crossSection, twoWayLaneCentres, undividedSection } from '../src/world/carriageway';
import { getVehicleDefinition } from '../src/vehicles';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/trials/pack-2', async orig => { const m = await orig(); for (const p of (process.env.TRY ?? '').split(',').filter(Boolean)) { const [k, v] = p.split(':'); m.trials[k] = v; } return m; });
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));
let made, game, initial;
beforeEach(async () => {
  mocks.create.mockImplementation(async (_c, route) => rendererStub(route)); vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  Object.defineProperty(navigator, 'hardwareConcurrency', { value: +(process.env.CORES ?? 20), configurable: true }); localStorage.clear(); made = await realGame(); game = made.game;
  const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation(a => { a.fill(77); return a; });
  game.ui.startOptions(game.vehicle);
  for (const [id, value] of [['#start-mode', 'free-drive'], ['#start-rivals', 'off']]) { const s = document.querySelector(id); s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); }
  await game.action('begin'); game.settings.cornerAssist = false; random.mockRestore(); initial = game.snapshot();
}, 240_000);
const WEATHER = { clear: { intensity: 0, wetness: 0, fog: .03 }, snow: { intensity: .8, wetness: 0, fog: .36 }, fog: { intensity: .8, wetness: 0, fog: .8 } };
const roadAt = m => { const width = game.route.sample(m).width; return game.route.twoWayAt(m) ? { lanes: twoWayLaneCentres(width).ours, edge: undividedSection(width).pavedRightM } : { lanes: crossSection(width).laneCentresM, edge: crossSection(width).pavedRightM }; };
const log = s => process.stderr.write(s + '\n');
async function chase(c) {
  const start = structuredClone(initial), weather = c.weather ?? 'clear', lane = roadAt(c.at).lanes.at(-1); let wanted = c.kmh / 3.6;
  start.campaign.traffic = Object.assign(createTraffic(c.seed ?? 77), { density: c.traffic ?? 0 }); start.campaign.police = true; if (weather !== 'clear') start.campaign.season = 'winter';
  Object.assign(start.campaign.weather, { kind: weather, target: weather, ...WEATHER[weather], nextChangeS: 1e9 });
  const snap = vi.spyOn(game, 'snapshot').mockImplementationOnce(() => start); await placeAt(game, c.at, { speed: wanted, lane }); snap.mockRestore();
  const g = game.campaign, def = getVehicleDefinition(game.vehicle.definitionId), level = c.level ?? 'balanced'; if (c.traffic) game.promoteGrid?.();
  g.pursuit = createPursuit(level); g.weather.nextChangeS = 1e9;
  const state = g.worldActors ??= createWorldActors(c.seed ?? 77, g.elapsedS); state.patrolDueM = c.at + 1e6; if (c.seed) state.rng = c.seed * 7919 >>> 0;
  if (c.units) g.pursuit.wanted.offences = g.pursuit.wanted.total = { relaxed: 4, balanced: 3, relentless: 2 }[level] + (c.units - 1) * (level === 'relaxed' ? 3 : 2);
  let goal = lane, looked = 0, target = wanted;
  const st = driver(game, 1, m => {
    if (g.elapsedS >= looked) { looked = g.elapsedS + .1; const me = game.physicalAgents.obstacles.find(o => o.id === 'player'), road = roadAt(m);
      if (me && c.steer !== 'hold') goal = pickLane({ id: 'player', progressM: me.progressM, lateralM: me.laneOffsetM, speedMps: me.speedMps, widthM: def.widthM, lengthM: def.lengthM, goalM: goal, lanesM: road.lanes, shoulderM: road.edge - def.widthM / 2 - .3, horizonM: 260, topMps: target }, game.physicalAgents.obstacles.map(o => ({ ...o, id: o.id === 'player' ? o.id : 'x' + o.id }))); }
    return goal; }, undefined, true);
  // variable speed: wrap the sampler
  const { routeFollowingControl } = await import('../src/ai/physical-agents');
  let at = g.progressM;
  const steer = game.input.sample; let off = m => goal;
  game.input.sample = () => { const t = g.elapsedS - began; target = c.stopAt && t > c.stopAt && !(c.goAt && t > c.goAt) ? 0 : wanted;
    steer(); // updates the goal
    const v = game.vehicle, p = game.route.project(v.position.x, v.position.z, at, 200); at = p.chainage;
    const i = routeFollowingControl(v, game.route, { progressM: at, laneOffsetM: goal, laneLimitsM: [-12, 12], targetSpeedMps: target, endM: game.route.length, lookaheadMaxM: 16, headwayS: .8, obstacles: game.physicalAgents.obstacles.filter(o => o.id !== 'player') }).input;
    return target === 0 && Math.abs(v.speedMps) < 1 ? { throttle: 0, brake: 0, steer: 0, handbrake: true, nitro: false } : { throttle: i.throttle, brake: i.brake, steer: i.steer, nitro: false }; };
  const began = g.elapsedS, from = g.progressM, impacts0 = game.physics.impactCount, tracks = new Map(), seconds = c.seconds ?? 60, cost = []; let before = performance.now(), end = '', t = 0, called = false, most = 0, levels = [];
  const lines = [], seenEv = new Set();
  await drive(game, 120 * seconds, i => {
    const now = performance.now(); cost.push(now - before); before = now; t = g.elapsedS - began;
    let on = 0;
    for (const a of state.ground) if (a.kind === 'police') { const resp = a.status === 'responding' && !a.quarryId; if (resp) { on++; called = true; }
      const gap = g.progressM - a.progressM; let r = tracks.get(a.id); if (!r) tracks.set(a.id, r = { id: a.id, model: a.model, dir: a.direction, first: gap, t0: t, min: gap, max: gap, passes: 0, left: 0, was: Math.sign(gap), away: 0, dmg: 0, near: 0, off: 0, log: [] });
      if (resp && a.direction > 0) { const s = Math.sign(gap); if (s < 0 && r.was > 0) { r.passes++; } r.was = s; if (gap < -150 && r.passes && a.vehicle.speedMps > game.vehicle.speedMps + 3) r.left = Math.max(r.left, -gap); }
      r.min = Math.min(r.min, gap); r.max = Math.max(r.max, gap); r.dmg = Math.max(r.dmg, a.vehicle.damage.structure); if (Math.abs(gap) < 40) r.near += 1 / 120; if (resp && a.direction > 0 && gap < -40 && a.vehicle.speedMps > game.vehicle.speedMps + 3) r.off += 1 / 120;
      if (i % (c.every ?? 120) === 0 && c.trace) r.log.push(`${t.toFixed(0)}:${gap.toFixed(0)}/${a.vehicle.speedMps.toFixed(0)}/${a.laneOffsetM.toFixed(1)}${a.status[0]}${a.post ? 'P' : ''}${a.backToM ? 'B' : ''}`); }
    if (c.ev) for (const e of game.physicalAgents.events) if (e.id.startsWith('police') && !seenEv.has(e)) { seenEv.add(e); lines.push(`${(e.elapsedS - began).toFixed(1)} ${e.id} ${e.kind} ${e.separationM?.toFixed(0) ?? ''}`); }
    most = Math.max(most, on);
    if (i % 600 === 0) levels.push(`${t.toFixed(0)}s h${g.pursuit.heat.toFixed(0)} o${g.pursuit.wanted?.offences} u${on} v${(game.vehicle.speedMps * 3.6).toFixed(0)}${state.strip ? ' strip@' + (state.strip.station - g.progressM).toFixed(0) : ''} c${g.pursuit.captureS.toFixed(1)}`);
    if (g.pursuit.stage === 'caught') end = 'caught'; else if (game.vehicle.destroyed) end = 'wreck'; else if (called && !on && !g.pursuit.requestedGroundUnits) end = 'escaped';
    return !!end; });
  cost.sort((a, b) => a - b);
  const flats = Object.keys(game.vehicle.damage.flats ?? {}).length;
  const row = { ...c, end: end || game.mode + (game.pauseReason ? ':' + game.pauseReason : ''), t: +t.toFixed(1), units: tracks.size, off: +[...tracks.values()].reduce((x, r) => x + r.off, 0).toFixed(0), udmg: +Math.max(0, ...[...tracks.values()].map(r => r.dmg)).toFixed(2), vend: +(game.vehicle.speedMps * 3.6).toFixed(0), most, km: +((g.progressM - from) / 1000).toFixed(2), impacts: game.physics.impactCount - impacts0, dmg: +game.vehicle.damage.structure.toFixed(2), flats, stepMs: +cost[cost.length >> 1].toFixed(2), p95: +cost[Math.floor(cost.length * .95)].toFixed(2), cars: state.ground.filter(a => a.kind === 'civilian').length, bodies: game.physicalAgents.states.size, mean: +(cost.reduce((a, b) => a + b, 0) / cost.length).toFixed(2), models: [...tracks.values()].map(r => r.model.replace('police-', '')).join(' ') };
  log('ROW ' + JSON.stringify(row)); if (process.env.OUT) appendFileSync(process.env.OUT, JSON.stringify(row) + '\n');
  if (c.trace === 0) log('  ' + levels.join(' | ')); if (c.trace) { log('  ' + levels.join(' | ')); for (const r of tracks.values()) log(`  ${r.id} ${r.model} dir${r.dir} t0=${r.t0.toFixed(0)} first=${r.first.toFixed(0)} passes=${r.passes} leftBehind=${r.left.toFixed(0)} near=${r.near.toFixed(0)}s driveOff=${r.off.toFixed(0)}s dmg=${r.dmg.toFixed(2)}\n     ${r.log.join(' ')}`); for (const h of state.history.slice(-(c.hist ?? 0))) log('   H ' + h.timeS.toFixed(0) + ' ' + h.id + ' ' + h.kind + ' ' + h.detail.slice(0, 90)); }
  if (c.ev) log('  EV ' + lines.slice(0, 60).join(' | '));
  if (made.errors.length) { log('ERR ' + made.errors.join('|')); made.errors.length = 0; }
}
it('probes', async () => { for (const c of JSON.parse(process.env.PLAN)) await chase(c); }, 600_000);
