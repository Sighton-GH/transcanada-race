/**
 * G06/G07/G14 round 6: race money, the gradual repair, the crash sequence and the visible damage
 * shape. Headless (NullEngine where a scene is needed).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { createCampaign, stepCampaign, campaignWallet } from '../src/race/campaign';
import { CREDITS_PER_KM, CLEAN_KM_BONUS, CHECKPOINT_BONUS, MAX_CREDITS, awardCheckpoint, awardFinish, createWallet, finishBonus, formatMoney, spend, stepWallet, validateWallet } from '../src/race/wallet';
import { decodeSave, encodeSave, type GameSnapshot } from '../src/storage/save';
import { REPAIR_FULL_WORK, repairCost, requestRepair, repairTick } from '../src/app/repair';
import { CrashSequence, TOTALLED_SEQUENCE_S, TOTALLED_SLOW_MOTION_S } from '../src/app/crash-sequence';
import { DEFAULT_BINDINGS, defaultSettings, validateSettings } from '../src/app/settings';
import { CrashEffects, CRASH_POOL, smokeRate } from '../src/render/crash-effects';
import { damageKey, damageZones, deformBody, looseBumper, wheelTilt, MAX_CRUMPLE_M } from '../src/render/damage-shape';
import { createCarVisual } from '../src/render/car';
import { VEHICLES, applyCollision, createVehicleState, type VehicleState, dentBody, validateVehicleState } from '../src/vehicles';
import type { PlayerTelemetry, RouteMetadata } from '../src/race/types';

const route: RouteMetadata = { id: 'synthetic-unit-fixture', hash: 'fixture-sha', lengthM: 1_000_000, availableLengthM: 1_000_000, complete: true, progressIsContinuous: true, region: 'Coastal British Columbia' };
const carId = VEHICLES[0]!.id;
const options = { carId, vehicleIds: VEHICLES.map(v => v.id), seed: 77, startUtcMs: Date.UTC(2026, 5, 21, 14) };
const telemetry = (progressM: number, speedMps: number, extra: Partial<PlayerTelemetry> = {}): PlayerTelemetry => ({ progressM, speedMps, onRoad: true, damage: 0, energyFraction: 1, ...extra });
const damaged = (hits: Array<[number, 'front' | 'rear' | 'left' | 'right']>): VehicleState => {
  const state = createVehicleState(carId);
  for (const [deltaVMps, side] of hits) applyCollision(state, { deltaVMps, side });
  return state;
};

describe('race money', () => {
  it('pays for repairs from driving alone: a full repair within 16 clean km, a light scrape within 2 km', () => {
    const w = createWallet();
    for (let i = 0; i < 2000; i++) stepWallet(w, 1, false); // 2 km at 1 m per tick
    const scrape = damaged([[4, 'left']]);
    expect(repairCost(scrape)).toBeGreaterThan(0);
    expect(w.credits).toBeGreaterThanOrEqual(repairCost(scrape));
    for (let i = 0; i < 14_010; i++) stepWallet(w, 1, false);
    expect(w.credits).toBeGreaterThanOrEqual(REPAIR_FULL_WORK);
  });
  it('earns for distance and clean kilometres, resets the clean streak on a collision', () => {
    const w = createWallet();
    for (let i = 0; i < 100; i++) stepWallet(w, 20, false); // 2 km clean
    expect(w.credits).toBeCloseTo(2 * CREDITS_PER_KM + 2 * CLEAN_KM_BONUS, 6);
    stepWallet(w, 900, false); stepWallet(w, 50, true);
    expect(w.cleanM).toBe(0);
    stepWallet(w, 990, false);
    expect(w.credits).toBeCloseTo(2 * CREDITS_PER_KM + 2 * CLEAN_KM_BONUS + 1.94 * CREDITS_PER_KM, 6);
    stepWallet(w, -500, false); stepWallet(w, Number.NaN, false);
    expect(w.credits).toBeCloseTo(w.earned, 6);
  });
  it('pays checkpoint and finishing bonuses by place and never passes the cap', () => {
    const w = createWallet(MAX_CREDITS - 50);
    expect(awardCheckpoint(w, 'interval')).toBe(CHECKPOINT_BONUS.interval);
    expect(w.credits).toBe(MAX_CREDITS);
    expect(finishBonus(1, 16)).toBe(16 * 100 + 500);
    expect(finishBonus(16, 16)).toBe(100);
    expect(finishBonus(0, 16)).toBe(0);
    const v = createWallet(); expect(awardFinish(v, 3, 16)).toBe(1400); expect(v.credits).toBe(1400);
  });
  it('spends only what is there and formats whole dollars', () => {
    const w = createWallet(500);
    expect(spend(w, 600)).toBe(false); expect(w.credits).toBe(500);
    expect(spend(w, 450)).toBe(true); expect(w.credits).toBe(50); expect(w.spent).toBe(450);
    expect(formatMoney(1250.7)).toBe('$1,250'); // whole dollars you can actually spend
    expect(validateWallet({ credits: -1, earned: 0, spent: 0, repairs: 0, cleanM: 0 })).toBe(false);
    expect(validateWallet(createWallet(10))).toBe(true);
  });
  it('the campaign earns money from validated progress and keeps it through a save round trip', async () => {
    const state = createCampaign(options);
    const dt = 1 / 120;
    for (let i = 0; i < 120 * 60; i++) stepCampaign(state, dt, telemetry(state.progressM + 30 * dt, 30), route);
    const wallet = campaignWallet(state);
    expect(state.validatedProgressM).toBeGreaterThan(1500);
    expect(wallet.credits).toBeGreaterThan(state.validatedProgressM / 1000 * CREDITS_PER_KM - 1);
    const snapshot: GameSnapshot = { schemaVersion: 1, releaseId: 'unit', datasetId: state.datasetId ?? 'synthetic', routeHash: state.routeHash ?? 'hash', campaign: state, vehicle: createVehicleState(carId), globalPosition: { lat: 49, lon: -123, height: 0 }, settingsRef: 'settings-v1' };
    const restored = await decodeSave(await encodeSave(snapshot));
    expect(restored.campaign.wallet).toEqual(wallet);
    // A save from before round 6 has no wallet: it loads and starts at $0.
    const legacy = structuredClone(snapshot); delete legacy.campaign.wallet;
    const loaded = await decodeSave(await encodeSave(legacy));
    expect(campaignWallet(loaded.campaign).credits).toBe(0);
    const broken = structuredClone(snapshot); broken.campaign.wallet!.credits = Number.POSITIVE_INFINITY;
    await expect(encodeSave(broken)).rejects.toThrow();
  });
  it('a damaged car never restarts the run; only a totalled one does', () => {
    const state = createCampaign(options);
    stepCampaign(state, 1 / 120, telemetry(10, 20, { damage: 1 }), route);
    expect(state.status).not.toBe('restart-required');
    stepCampaign(state, 1 / 120, telemetry(10, 0, { damage: 1, totalled: true }), route);
    expect(state.status).toBe('restart-required');
  });
});

describe('gradual repair', () => {
  it('costs more for more damage, is refused without money and changes nothing then', () => {
    const light = damaged([[9, 'front']]), heavy = damaged([[20, 'front'], [20, 'front'], [15, 'left']]);
    expect(repairCost(createVehicleState(carId))).toBe(0);
    expect(repairCost(light)).toBeGreaterThan(0);
    expect(repairCost(heavy)).toBeGreaterThan(repairCost(light));
    const wallet = createWallet(0);
    const before = structuredClone(heavy.damage);
    expect(requestRepair(heavy,wallet,false)).toMatchObject({ok:false,reason:'funds'});
    wallet.credits=50;
    heavy.speedMps=30;
    expect(requestRepair(heavy,wallet,false)).toMatchObject({ok:true,free:false});
    expect(heavy.damage).toEqual(before);
    const cost=repairCost(heavy);
    for(let i=0;i<50;i++)expect(repairTick(heavy,wallet)).toBeNull();
    expect(wallet.credits).toBe(0);
    expect(repairTick(heavy,wallet)).toMatch(/money/);
    expect(heavy.damage.structure).toBeLessThan(before.structure);
    expect(heavy.damage.structure).toBeGreaterThan(0);
    expect(repairCost(heavy)).toBe(cost-50);
    wallet.credits=cost-50;
    for(let i=50;i<cost;i++)repairTick(heavy,wallet);
    expect(heavy.damage.structure).toBe(0);
    expect(wallet.spent).toBe(cost);
  });
  it('is free stopped at a fuel stop, refused when undamaged or totalled', () => {
    const car = damaged([[16, 'rear']]), wallet = createWallet(0);
    expect(requestRepair(car, wallet, true)).toMatchObject({ ok: true, free: true, cost: 0 });
    expect(requestRepair(car, wallet, true)).toMatchObject({ ok: false, reason: 'undamaged' });
    const repairable = damaged([[27, 'front']]);
    expect(requestRepair(repairable, createWallet(1e6), false)).toMatchObject({ ok: true });
    const wreck = damaged([[60, 'front']]);
    expect(wreck.destroyed).toBe(true);
    expect(requestRepair(wreck, createWallet(1e6), false)).toMatchObject({ ok: false, reason: 'totalled' });
    expect(wreck.destroyed).toBe(true);
  });
  it('has its own default key and older settings gain it', () => {
    expect(DEFAULT_BINDINGS.repair).toBe('KeyG');
    expect(new Set(Object.values(DEFAULT_BINDINGS)).size).toBe(Object.keys(DEFAULT_BINDINGS).length);
    const old = defaultSettings() as unknown as { bindings: Record<string, string> };
    delete old.bindings.repair;
    expect(validateSettings(old).bindings.repair).toBe('KeyG');
  });
});

describe('crash sequence (headless state machine)', () => {
  it('queues bursts scaled by severity and ignores tiny knocks', () => {
    const crash = new CrashSequence();
    expect(crash.impact(1, 'front', { x: 0, y: 0, z: 0 })).toBeNull();
    const small = crash.impact(5, 'front', { x: 0, y: 0, z: 0 })!, big = crash.impact(22, 'left', { x: 0, y: 0, z: 0 })!;
    expect(big.sparks).toBeGreaterThan(small.sparks); expect(big.severity).toBeGreaterThan(small.severity);
    expect(crash.drainBursts()).toHaveLength(2); expect(crash.drainBursts()).toHaveLength(0);
    const v = crash.view(1 / 60); expect(Math.hypot(v.shake.x, v.shake.y, v.shake.z)).toBeGreaterThan(0);
    for (let i = 0; i < 120; i++) crash.view(1 / 60);
    const still = crash.view(1 / 60).shake; expect(Math.hypot(still.x, still.y, still.z)).toBe(0);
  });
  it('totalled: slow motion, freeze, orbit, message, then finished', () => {
    const crash = new CrashSequence();
    crash.startTotalled('violent-crash');
    expect(crash.phase).toBe('slow-motion');
    let physicsSteps = 0, steps = 0;
    while (!crash.totalledFinished && steps < 1000) { if (crash.advanceTotalled(1 / 120)) physicsSteps++; steps++; }
    expect(steps).toBeGreaterThanOrEqual(Math.floor(TOTALLED_SEQUENCE_S * 120) - 1);
    expect(physicsSteps).toBeCloseTo(TOTALLED_SLOW_MOTION_S * 120 / 4, -1);
    expect(crash.phase).toBe('finished');
    const view = crash.view(1 / 60);
    expect(view.message).toMatch(/^TOTALLED\..*last checkpoint\.$/);
    expect(view.orbit).not.toBeNull();
    crash.setReducedMotion(true);
    expect(crash.view(1 / 60).orbit).toBeNull();
    crash.reset(); expect(crash.phase).toBe('idle'); expect(crash.view(0).message).toBeNull();
  });
});

const engines: Array<{ engine: NullEngine; scene: Scene }> = [];
afterEach(() => { for (const { engine, scene } of engines.splice(0)) { scene.dispose(); engine.dispose(); } });
const nullScene = () => { const engine = new NullEngine(), scene = new Scene(engine); engines.push({ engine, scene }); return scene; };

describe('crash visuals', () => {
  it('pooled particles burst, fall, expire and bonnet smoke follows engine damage', () => {
    // No instancedMesh import here on purpose: the module must register it itself, as in the game bundle.
    const scene = nullScene(), effects = new CrashEffects(scene);
    const crash = new CrashSequence();
    effects.burst(crash.impact(20, 'front', { x: 0, y: 0, z: 0 })!, Vector3.Zero(), 0);
    const c = effects.counts;
    expect(c.spark).toBeGreaterThan(0); expect(c.debris).toBeGreaterThan(0);
    expect(c.spark).toBeLessThanOrEqual(CRASH_POOL.spark);
    for (let i = 0; i < 600; i++) effects.update(1 / 60, null, null, 0);
    expect(effects.counts).toEqual({ spark: 0, debris: 0, smoke: 0 });
    const healthy = createVehicleState(carId), engine = createVehicleState(carId);
    engine.damage.powertrain = .8;
    expect(smokeRate(healthy)).toBe(0); expect(smokeRate(engine)).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) effects.update(1 / 60, engine, new Vector3(0, 1, 2), 0);
    expect(effects.counts.smoke).toBeGreaterThan(0);
    effects.dispose();
  });
  it('damage zones follow the struck side and wheel wear alone crumples nothing', () => {
    const front = damageZones(damaged([[18, 'front']]).damage);
    expect(front.front).toBeGreaterThan(.1); expect(front.rear).toBe(0); expect(front.left).toBe(0);
    const left = damageZones(damaged([[18, 'left']]).damage);
    expect(left.left).toBeGreaterThan(.1); expect(left.front).toBe(0); expect(left.right).toBe(0);
    const worn = createVehicleState(carId); worn.damage.wheels.frontLeft = worn.damage.wheels.frontRight = .9;
    expect(damageZones(worn.damage).front).toBe(0);
    expect(wheelTilt('frontLeft', .3)).toEqual({ camberRad: 0, toeRad: 0 });
    expect(Math.abs(wheelTilt('frontLeft', 1).camberRad)).toBeGreaterThan(.1);
    expect(looseBumper(.4)).toBe(0); expect(looseBumper(1)).toBe(1);
  });
  it('deformBody shortens a crushed nose, leaves an undamaged body exactly as authored', () => {
    const base = [0, .5, 2.2, 0, .5, 0, -.9, .5, 0, 0, .5, -2.2];
    const frame = { lengthM: 4.4, widthM: 1.9, minY: 0, maxY: 1.2, minZ: -2.2, maxZ: 2.2 };
    expect(deformBody(base, [], frame, { front: 0, rear: 0, left: 0, right: 0, body: 0 })).toEqual(base);
    const out = deformBody(base, [], frame, { front: 1, rear: 0, left: 1, right: 0, body: 1 });
    expect(out[2]).toBeLessThan(2.2 - MAX_CRUMPLE_M * .9);
    expect(out[6]).toBeGreaterThan(-.9);           // left door pushed in
    expect(out[11]).toBeCloseTo(-2.2 + .065, 3); // rear only has the original uniform dent
  });
  it('updates the actual body when the right-side damage and first dent would otherwise collide in the cache key', () => {
    const state=(right:number,dent:number)=>{
      const car=createVehicleState(carId);car.damage.body=1;
      car.damage.wheels.frontRight=car.damage.wheels.rearRight=right/400;
      car.damage.dents=Array<number>(46).fill(0);car.damage.dents[0]=(dent-.25)/60;
      expect(validateVehicleState(structuredClone(car))).toBe(true);
      return car;
    };
    const a=state(1,23),b=state(12,3),scene=nullScene(),visual=createCarVisual(scene,VEHICLES[0]!,false);
    try{
      visual.update(a);const body=scene.getMeshByName('sculpted-body')!,first=Array.from(body.getVerticesData(VertexBuffer.PositionKind)!);
      visual.update(b);const second=Array.from(body.getVerticesData(VertexBuffer.PositionKind)!);
      expect(second).not.toEqual(first);
      visual.update(createVehicleState(carId));visual.update(b);
      expect(Array.from(body.getVerticesData(VertexBuffer.PositionKind)!)).toEqual(second);
      expect(damageKey(damageZones(a.damage))).not.toBe(damageKey(damageZones(b.damage)));
      // Both states still use the same quantisation for identical shapes.
      expect(damageKey(damageZones(b.damage))).toBe(damageKey(damageZones(structuredClone(b.damage))));
    }finally{visual.dispose();}
  });
  it('the car rig shows torn bumpers and leaning wheels only when badly hit', () => {
    const scene = nullScene(), visual = createCarVisual(scene, VEHICLES[0]!, false);
    const bumper = () => scene.getTransformNodeByName('torn-front-bumper-hinge')!;
    const clean = createVehicleState(carId); visual.update(clean);
    expect(bumper().isEnabled()).toBe(false);
    expect(visual.wheels[0]!.steer.rotation.z).toBe(0);
    const wreck = damaged([[20, 'front'], [20, 'front'], [19, 'front']]);
    expect(wreck.destroyed).toBe(false);
    visual.update(wreck);
    expect(bumper().isEnabled()).toBe(true);
    expect(Math.abs(visual.wheels[0]!.steer.rotation.z)).toBeGreaterThan(.05);
    visual.update(clean);
    expect(bumper().isEnabled()).toBe(false);
    visual.dispose();
  });
  it('a mirror that is struck off leaves its side, and the other stays', () => {
    const visual = createCarVisual(nullScene(), VEHICLES[0]!, false), drawn = (left: boolean) => visual.meshes.reduce((sum, m) => {
      const p = m.getVerticesData('position'), i = m.getIndices(); if (!p || !i || m.name === 'side-mirror-surface' || !m.isEnabled()) return sum; const w = m.computeWorldMatrix(true).m, half = VEHICLES[0]!.widthM * .5 + .03; let area = 0;
      for (let k = 0; k < i.length; k += 3) { const [a, b, c] = [0, 1, 2].map(j => { const v = i[k + j]! * 3; return [0, 1, 2].map(n => p[v]! * w[n]! + p[v + 1]! * w[4 + n]! + p[v + 2]! * w[8 + n]! + w[12 + n]!); }) as [number[], number[], number[]]; if ([a, b, c].some(q => q[1]! < .1 || (left ? q[0]! > -half : q[0]! < half))) continue; area += Math.hypot(...[0, 1, 2].map(n => (b[(n + 1) % 3]! - a[(n + 1) % 3]!) * (c[(n + 2) % 3]! - a[(n + 2) % 3]!) - (b[(n + 2) % 3]! - a[(n + 2) % 3]!) * (c[(n + 1) % 3]! - a[(n + 1) % 3]!))) / 2; }
      return sum + area; }, 0);
    const clean = createVehicleState(carId), hit = createVehicleState(carId); hit.damage.body = 1; hit.damage.wheels.frontLeft = hit.damage.wheels.rearLeft = .85;
    visual.update(clean); const left = drawn(true), right = drawn(false); expect(left).toBeGreaterThan(.02); expect(right).toBeGreaterThan(.02);
    visual.update(hit); expect(drawn(true)).toBeLessThan(left * .1); expect(drawn(false)).toBeGreaterThan(right * .5);
    visual.update(clean); expect(drawn(true)).toBeGreaterThan(left * .95); visual.dispose();
  });
  it('scratches the side that rubbed, and only that one', () => {
    const visual = createCarVisual(nullScene(), VEHICLES[0]!, false), state = createVehicleState(carId), marks = () => visual.meshes.filter(m => /^cracked-(left|right)-paint$/.test(m.name) && m.isEnabled()).map(m => m.name);
    dentBody(state, { at: { x: 0, y: 0, z: 9 }, side: 'front', dv: 12, increment: .12 }); state.damage.body = .15; visual.update(state); expect(marks()).toEqual([]);
    dentBody(state, { at: { x: .2, y: 0, z: .3 }, side: 'right', dv: 1, increment: .004 }); visual.update(state); expect(marks()).toEqual(['cracked-right-paint']);
    const mesh = visual.meshes.find(m => m.name === 'cracked-right-paint')!, p = mesh.getVerticesData('position')!, few = p.length; for (let i = 0; i < p.length; i += 3) expect(p[i]!).toBeGreaterThan(VEHICLES[0]!.widthM * .3);
    for (let i = 0; i < 20; i++) dentBody(state, { at: { x: .2, y: 0, z: .3 }, side: 'right', dv: 1, increment: .004 }); visual.update(state); expect(mesh.getVerticesData('position')!.length).toBeGreaterThan(few);
    visual.update(createVehicleState(carId)); expect(marks()).toEqual([]); visual.dispose();
  });
  it('dents the end or the side that was hit, whatever the place read', () => {
    const state = createVehicleState(carId), at = { x: .1, y: 0, z: 1 }; dentBody(state, { at, side: 'front', dv: 10, increment: .1 });
    expect(state.damage.dents!.flatMap((v, i) => v ? [i] : [])).toEqual([40, 41, 42, 43, 44]);
    const tree = createVehicleState(carId); dentBody(tree, { at, side: 'front', dv: 10, increment: .1, narrow: true }); expect(tree.damage.dents!.flatMap((v, i) => v ? [i] : [])).toEqual([41, 42, 43]);
    const side = createVehicleState(carId); dentBody(side, { at, side: 'left', dv: 2, increment: .01 }); expect(side.damage.dents!.findIndex(v => v > 0) % 5).toBe(0);
    const roof = createVehicleState(carId); dentBody(roof, { at, side: 'bottom', dv: 3, increment: .02 }); expect(roof.damage.dents!.findIndex(v => v > 0)).toBe(45);
    expect(validateVehicleState(structuredClone(state))).toBe(true);
  });
});
