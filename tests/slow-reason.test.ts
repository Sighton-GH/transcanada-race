import { describe, expect, it } from 'vitest';
import { applyCollision, createVehicleState, durabilityPercent, restoreDamage, stepVehicle, VEHICLES, type CollisionEvent, type VehicleInput, type VehicleState } from '../src/vehicles';
import { puncture } from '../src/vehicles/puncture';
import { heldBack, slowReason, type SlowContext } from '../src/ui/slow-reason';

// G06/G07/G17: whatever takes speed from the car says so on the driving display, with the way out.
const context: SlowContext = { credits: 500, atStation: false, repairing: false, keys: { repair: 'G', service: 'F', limiter: 'L' } };
const GAS: VehicleInput = { throttle: 1, brake: 0, steer: 0 };
const car = (id = 'atlas-v16') => createVehicleState(id);
function crash(state: VehicleState, side: CollisionEvent['side'], toPercent: number): VehicleState {
  for (let i = 0; i < 400 && durabilityPercent(state) > toPercent && !state.destroyed; i++) applyCollision(state, { deltaVMps: 5, side, increment: .01, along: 0 });
  expect(state.destroyed).toBe(false); return state;
}
/** Speed after so many seconds of full gas, on a copy. */
function speedAfter(state: VehicleState, seconds: number): number { const s = structuredClone(state); for (let i = 0; i < seconds * 120; i++) stepVehicle(s, GAS); return s.speedMps; }

describe('what slows the car is said on the driving display', () => {
  it('says nothing about a sound car', () => {
    for (const def of VEHICLES) expect(slowReason(createVehicleState(def), context)).toBeNull();
    expect(heldBack(car(), { throttleHeld: true }, context)).toBeNull();
  });
  it.each(['front', 'rear', 'left', 'right'] as const)('names crash damage at 29%% after hits on the %s, which really are slower', side => {
    const hurt = crash(car(), side, 29); expect(slowReason(hurt, context)).toBe('SLOWED BY CRASH DAMAGE · PRESS G TO REPAIR');
    expect(speedAfter(hurt, 40)).toBeLessThan(speedAfter(car(), 40) * .85);
  });
  it('leaves no loss of a tenth of the speed unexplained, on every side of every car, from the first scratch on', () => {
    for (const def of VEHICLES) { const sound = speedAfter(createVehicleState(def), 20); for (const side of ['front', 'rear', 'left'] as const) for (const percent of [99, 97, 95, 90, 75, 50]) {
      const hurt = crash(createVehicleState(def), side, percent); if (speedAfter(hurt, 20) < sound * .9) expect(slowReason(hurt, context), `${def.id} ${side} ${percent}%`).toMatch(/^SLOWED BY CRASH DAMAGE/); } }
  }, 60_000);
  it('gives the way out that is open to the driver', () => {
    const hurt = crash(car(), 'rear', 60);
    expect(slowReason(hurt, { ...context, keys: { ...context.keys!, repair: 'H' } })).toMatch(/PRESS H TO REPAIR$/);
    expect(slowReason(hurt, { ...context, credits: 0 })).toMatch(/FREE REPAIR AT A FUEL STOP$/);
    expect(slowReason(hurt, { ...context, credits: 0, atStation: true })).toMatch(/PRESS G TO REPAIR$/);
    expect(slowReason(hurt, { ...context, repairing: true })).toMatch(/REPAIRING$/);
    expect(slowReason(hurt, { ...context, keys: null })).toMatch(/MORE, THEN REPAIR$/);
    restoreDamage(hurt); expect(slowReason(hurt, context)).toBeNull();
  });
  it('names flat tyres, and the damage beside them', () => {
    const flat = car(); puncture(flat.damage, 'frontLeft'); expect(slowReason(flat, context)).toBe('SLOWED BY A FLAT TYRE · PRESS G TO REPAIR'); expect(speedAfter(flat, 6)).toBeLessThan(speedAfter(car(), 6));
    puncture(flat.damage, 'rearLeft'); expect(slowReason(flat, context)).toMatch(/^SLOWED BY FLAT TYRES ·/);
    crash(flat, 'rear', 60); expect(slowReason(flat, context)).toMatch(/^SLOWED BY FLAT TYRES AND DAMAGE ·/);
  });
  it('warns while a crushed nose loses its coolant, and says so once there is none', () => {
    const leaking = car(); leaking.collapse = { front: .42, rear: 0, left: 0, right: 0, coolant: 1 };
    const seen: string[] = []; for (let i = 0; i < 120 * 150; i++) { stepVehicle(leaking, GAS); const line = slowReason(leaking, context); if (line && line !== seen.at(-1)) seen.push(line); }
    expect(seen).toEqual(['RADIATOR LEAKS, ENGINE WILL OVERHEAT · PRESS G TO REPAIR', 'ENGINE HAS NO COOLANT · PRESS G TO REPAIR']);
    expect(leaking.speedMps).toBeLessThan(speedAfter(car(), 60) * .5); expect(leaking.speedMps).toBeGreaterThan(15);
    restoreDamage(leaking); expect(slowReason(leaking, context)).toBeNull();
  });
  it('says when a wheel is off', () => { const three = car(); three.damage.loose = Array<number>(42).fill(0); three.damage.loose[6] = 1; expect(slowReason(three, context)).toBe('A WHEEL IS OFF · PRESS G TO REPAIR'); });
  it('names heat, a worn engine, an empty tank and an empty battery', () => {
    const hot = car(); hot.temperatureC = 130; expect(slowReason(hot, context)).toBe('SLOWED BY ENGINE HEAT · STOP OR EASE OFF TO COOL IT');
    const worn = car(); worn.wear = { engine: .9, brakes: 0, suspension: 0 }; expect(slowReason(worn, context)).toBe('SLOWED BY A WORN ENGINE · PRESS G TO REPAIR'); expect(slowReason(worn, { ...context, credits: 0 })).toMatch(/EARN MONEY FOR NEW PARTS$/);
    const dry = car(); dry.fuelL = 0; expect(slowReason(dry, context)).toBe('OUT OF FUEL · PRESS F FOR THE TRUCK');
    const electric = createVehicleState(VEHICLES.find(v => v.propulsion === 'electric')!); expect(slowReason(electric, context)).toBeNull(); electric.batteryKwh = 0; expect(slowReason(electric, context)).toMatch(/^BATTERY EMPTY ·/);
    const hybrid = createVehicleState(VEHICLES.find(v => v.propulsion === 'hybrid')!); expect(slowReason(hybrid, context)).toBeNull(); hybrid.batteryKwh = 0; expect(slowReason(hybrid, context)).toBe('HYBRID BATTERY EMPTY · EASE OFF TO CHARGE IT');
  });
  it('says what holds the car back while the gas is down', () => {
    const limited = car(); limited.limiterEnabled = true; limited.limiterTargetMps = 30; limited.speedMps = 20; expect(heldBack(limited, { throttleHeld: true }, context)).toBeNull();
    limited.speedMps = 29.8; expect(heldBack(limited, { throttleHeld: true }, context)).toBe('HELD BY YOUR SPEED LIMIT · PRESS L TO END IT'); expect(heldBack(limited, {}, context)).toBeNull();
    expect(heldBack(car(), { cornerAssist: true }, context)).toBe('CORNER ASSIST · SLOWING FOR THE BEND');
  });
  it('leaves a wreck to its own message', () => { const wreck = crash(car(), 'front', 20); wreck.destroyed = true; expect(slowReason(wreck, context)).toBeNull(); });
});
