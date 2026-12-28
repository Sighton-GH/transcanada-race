import { describe, expect, it } from 'vitest';
import { aheadMps, assignParts, behindMps, blockadeModel, blockingUnits, crosswiseRad, dispatchPace, followM, LEVEL_HEAT, LEVEL_UNITS, meetM, openLane, responseLevel, TACTICS, type TacticInput } from '../src/ai/police-tactics';
import { crossStrip, dragStrip, STRIP, stripPlace } from '../src/ai/roadblock';
import { createPursuit, PURSUIT_PRESETS, pursuitStatusLabel, stepPursuit, wantedHeat } from '../src/ai/pursuit';
import type { PlayerTelemetry, PursuitDifficulty } from '../src/race/types';
import { createVehicleState, getVehicleDefinition } from '../src/vehicles';

const levels = ['relaxed', 'balanced', 'relentless'] as const;
const unit = (part: Partial<TacticInput>): TacticInput => ({ role: 'tail', rank: 0, difficulty: 'balanced', gapM: 40, bumpersM: 5, speedMps: 30, quarryMps: 30, topMps: 68, patrolMps: 25, grip: 1, inSight: true, clear: false, rider: false, dt: 1 / 120, ...part });

describe('the response level', () => {
  it('rises with the crimes and brings more units, sooner, at each step and each harder setting', () => {
    expect([0, 24, 25, 40, 55, 70, 85, 100].map(responseLevel)).toEqual([0, 0, 1, 2, 3, 4, 5, 5]);
    // Each unit the record calls for is one level more.
    expect([1, 2, 3, 4, 5].map(units => responseLevel(wantedHeat(units)))).toEqual([1, 2, 3, 4, 5]); expect(LEVEL_HEAT).toHaveLength(5);
    for (let level = 1; level < 5; level++) { for (const d of levels) expect(LEVEL_UNITS[d][level + 1]!).toBeGreaterThan(LEVEL_UNITS[d][level]!); expect(dispatchPace((level + 1) as 2)).toBeLessThan(dispatchPace(level as 1)); }
    for (let level = 2; level <= 5; level++) expect(LEVEL_UNITS.relentless[level]!).toBeGreaterThan(LEVEL_UNITS.relaxed[level]!);
  });
  it('comes down a level at a time while nobody sees the car, says so, and ends', () => {
    const state = createPursuit('balanced'), at = (seen: boolean): PlayerTelemetry => ({ progressM: 1000, speedMps: 30, seenByPolice: seen, nearbyPursuers: 0 }) as PlayerTelemetry;
    state.heat = 90; state.wanted!.offences = PURSUIT_PRESETS.balanced.offenceThreshold + 4 * PURSUIT_PRESETS.balanced.offencesPerUnit;
    let t = 0; const run = (seconds: number, seen: boolean) => { for (let i = 0; i < seconds * 20; i++) stepPursuit(state, .05, t += .05, at(seen), true); };
    run(2, true); expect(responseLevel(state.heat)).toBe(5); expect(pursuitStatusLabel(state)).toMatch(/^PURSUIT · LEVEL 5/);
    const seen: number[] = []; for (let i = 0; i < 6; i++) { run(PURSUIT_PRESETS.balanced.escapeS / 4 + .05, false); seen.push(responseLevel(state.heat)); }
    for (let i = 1; i < seen.length; i++) { expect(seen[i]!).toBeLessThanOrEqual(seen[i - 1]!); expect(seen[i - 1]! - seen[i]!).toBeLessThanOrEqual(2); }
    expect(seen[0]).toBeGreaterThan(0); expect(seen.at(-1)).toBe(0); expect(state.requestedGroundUnits).toBe(0);
  });
  it('calls vans at level 4 and armoured vehicles only at 5', () => {
    expect(blockadeModel(3, .9)).toBeUndefined(); expect(blockadeModel(4, .9)).toBe('police-van'); expect([blockadeModel(5, .2), blockadeModel(5, .8)]).toEqual(['police-swat', 'police-armoured']);
  });
});

describe('the parts of a chase', () => {
  const parts = (units: Parameters<typeof assignParts>[0], block: number, mayPass = true) => Object.fromEntries([...assignParts(units, block, mayPass)].map(([id, part]) => [id, part.role + part.rank]));
  it('puts one on the tail, two beside the car and the rest behind them, and never a rider in front to slow it', () => {
    expect(parts([{ id: 'a', gapM: 20 }, { id: 'b', gapM: 60 }, { id: 'c', gapM: 90 }, { id: 'd', gapM: 200 }, { id: 'e', gapM: -80 }], 1)).toEqual({ a: 'tail0', b: 'wing1', c: 'wing2', d: 'support3', e: 'pace0' });
    expect(parts([{ id: 'bike', gapM: -10, rider: true }], 2)).toEqual({ bike: 'hold0' });
    expect(parts([{ id: 'b', gapM: 20 }, { id: 'a', gapM: 20 }], 0)).toEqual({ a: 'tail0', b: 'wing1' });
  });
  it('sends the nearest past when nobody is in front, with another left on the tail', () => {
    expect(parts([{ id: 'a', gapM: 20 }, { id: 'b', gapM: 60 }], 1)).toEqual({ a: 'overtake0', b: 'tail0' });
    expect(parts([{ id: 'a', gapM: 20 }], 1)).toEqual({ a: 'tail0' }); // Somebody has to be behind.
    expect(parts([{ id: 'a', gapM: 20, heavy: true }, { id: 'b', gapM: 60 }], 1)).toEqual({ a: 'tail0', b: 'overtake0' });
    expect(parts([{ id: 'a', gapM: 20 }, { id: 'b', gapM: 60 }], 1, false)).toEqual({ a: 'tail0', b: 'wing1' });
  });
  it('lets the one in the car\'s own lane lead the block, and no more than the block needs', () => {
    expect(parts([{ id: 'a', gapM: -30 }, { id: 'b', gapM: -45, inLane: true }, { id: 'c', gapM: -200 }], 2)).toEqual({ a: 'pace1', b: 'pace0', c: 'hold2' });
  });
  it('always leaves a lane: neither a rolling block nor a blockade shuts them all', () => {
    for (const d of levels) for (let level = 0; level <= 5; level++) for (let lanes = 2; lanes <= 4; lanes++) expect(blockingUnits(d, level as 0, lanes)).toBeLessThan(lanes);
    for (let lanes = 1; lanes <= 4; lanes++) for (const pick of [0, .5, .999]) { expect(openLane(lanes, pick)).toBeGreaterThanOrEqual(0); expect(openLane(lanes, pick)).toBeLessThan(lanes); }
    // A vehicle turned across its lane stays inside it.
    for (const [length, width] of [[7.4, 2.5], [6.9, 2.7], [5.7, 2]] as const) { const a = crosswiseRad(length, width, 3.6); expect(length * Math.sin(a) + width * Math.cos(a)).toBeLessThanOrEqual(3.6001); expect(a).toBeGreaterThan(.05); }
  });
});

describe('speeds', () => {
  it('a unit behind keeps close, closer on harder settings, stops behind a stopped car and never outruns its own engine', () => {
    expect(behindMps(unit({ gapM: 6, quarryMps: 0, speedMps: 5 }))).toBe(0);
    expect(followM(unit({ difficulty: 'relentless' }))).toBeLessThan(followM(unit({ difficulty: 'relaxed' }))); expect(followM(unit({ grip: .4 }))).toBeGreaterThan(followM(unit({})));
    expect(behindMps(unit({ gapM: 5000, quarryMps: 120 }))).toBe(68); expect(behindMps(unit({ role: 'overtake', gapM: 20, clear: true, quarryMps: 65 }))).toBe(68);
    // Beside the car it draws level; behind it in the same lane it holds back.
    expect(behindMps(unit({ role: 'wing', rank: 1, gapM: 12, clear: true }))).toBeGreaterThan(30); expect(behindMps(unit({ role: 'wing', rank: 1, gapM: 12 }))).toBeLessThan(30);
  });
  it('a unit ahead waits until the car is near, sooner for a faster one and with the helicopter up, and is then always slower than it', () => {
    expect(meetM(100, false)).toBeGreaterThan(meetM(40, false) * 3); expect(meetM(60, true)).toBeGreaterThan(meetM(60, false));
    for (const quarry of [10, 20, 40, 90]) {
      const far = aheadMps({ ...unit({ role: 'pace', gapM: -meetM(quarry, false) - 20, quarryMps: quarry }), guided: false }); expect(far).toEqual({ speedMps: 0, waits: true });
      for (let gap = -meetM(quarry, false) + 1; gap < -20; gap += 7) expect(aheadMps({ ...unit({ role: 'pace', gapM: gap, quarryMps: quarry, speedMps: quarry * .8 }), guided: false }).speedMps, `${quarry} ${gap}`).toBeLessThan(quarry);
    }
    expect(aheadMps({ ...unit({ role: 'pace', gapM: -50, quarryMps: 0 }), guided: false }).speedMps).toBe(0);
  });
  it('brings the car down with it to a walk, harder on harder settings, and always leaves it room to brake', () => {
    const slow = (difficulty: PursuitDifficulty) => {
      // The car keeps its distance as a driver would: 30 m/s at first, brakes at 4 m/s2 when within a second of the unit.
      let car = 30, police = 28, gap = 45, block: number | undefined, t = 0, least = 1e9;
      while (car > 6 && t < 90) {
        const front = aheadMps({ ...unit({ role: 'pace', difficulty, gapM: -gap, quarryMps: car, speedMps: police, ...(block === undefined ? {} : { blockMps: block }) }), guided: false });
        block = front.blockMps; police = Math.max(police - 7 / 120, Math.min(police + 3 / 120, front.speedMps));
        if (gap - 5 < 4 + car * .9) car = Math.max(0, car - 4 / 120); gap += (police - car) / 120; t += 1 / 120; least = Math.min(least, gap - 5);
      }
      expect(least, difficulty).toBeGreaterThan(1); return t;
    };
    const [relaxed, balanced, relentless] = levels.map(slow); expect(relaxed).toBeLessThan(90); expect(balanced!).toBeLessThan(relaxed!); expect(relentless!).toBeLessThanOrEqual(balanced!);
    expect(TACTICS.relaxed.stagger).toBeGreaterThan(TACTICS.relentless.stagger); // The way through between two cars side by side is longer.
  });
});

describe('the spike strip', () => {
  it('punctures the wheels that cross it, the front ones first, and spares a car that goes round it', () => {
    const def = getVehicleDefinition('atlas-v16'), v = createVehicleState(def); v.heading = 0; v.wheels.frontLeft.grounded = true;
    const strip = { station: 0, offset: 0, x: v.position.x, y: v.position.y, z: v.position.z + def.wheelbaseM * (1 - def.frontWeightFraction), heading: 0, expires: 100 };
    crossStrip({ ...strip, x: strip.x + 3.2 }, v, 1 / 120); expect(v.damage.wheels.frontLeft).toBe(0);
    crossStrip(strip, v, 1 / 120); expect(v.damage.wheels.frontLeft).toBe(1); expect(v.damage.wheels.rearLeft).toBe(0);
  });
  it('covers less than a lane and is pulled in to the right', () => {
    expect(STRIP.widthM).toBeLessThan(3.6);
    const strip = stripPlace({ x: 0, y: 0, z: 0, heading: 0 }, 500, 1.8, .02, 60); for (let i = 0; i < 120 * 5; i++) dragStrip(strip, 1 / 120);
    expect(strip.pulledM).toBeCloseTo(STRIP.dragM, 6); expect(strip.offset).toBeCloseTo(1.8 + STRIP.dragM, 6); expect(strip.x).toBeCloseTo(1.8 + STRIP.dragM, 6);
  });
});
