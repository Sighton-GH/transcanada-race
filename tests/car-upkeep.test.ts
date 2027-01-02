/**
 * G06/G07/G14: fuel and charge cost money, the car wears from driving and is put right for money, and nobody is
 * stranded. The prices and rates themselves are game balance (docs/DAMAGE.md); these tests hold the rules.
 */
import { describe, expect, it } from 'vitest';
import { PIT_PLAN, PitPlanner, type AutopilotMoney } from '../src/ai/autopilot-pit';
import { createRivals, stepRivals } from '../src/ai/rivals';
import { repairCost, requestRepair, repairTick } from '../src/app/repair';
import { CarUpkeep, energyPrice, fillCost, fillPriceText, FREE_FILL, PRICES, repairPriceText, ROAD_PREMIUM, serviceBudget, wearCost } from '../src/app/service-bill';
import { createWallet, type WalletState } from '../src/race/wallet';
import { captureVehiclePresentation, replayVehicleState } from '../src/render/replay-vehicle';
import type { ReplayVehicle } from '../src/race';
import {
  applyCollision, createVehicleState, durabilityPercent, getVehicleDefinition, limpFactors, OUT_OF_MONEY, overallWear, partWear, requestService, stepVehicle,
  validateVehicleState, VEHICLE_FIXED_DT as dt, VEHICLES, WEAR_FADE_FROM, WEAR_PARTS, WEAR_SHARE, wearFactors, WHEEL_IDS, worstWear, type VehicleEnvironment, type VehicleState,
} from '../src/vehicles';
import type { FuelStation } from '../src/world/fuel-stations';

const PETROL = 'atlas-v16', ELECTRIC = VEHICLES.find(v => v.propulsion === 'electric')!.id, HYBRID = VEHICLES.find(v => v.propulsion === 'hybrid')!.id;
function worn(share: number, id = PETROL): VehicleState {
  const car = createVehicleState(id); car.wear = { engine: share, brakes: share, suspension: share };
  for (const wheel of WHEEL_IDS) car.wheels[wheel].wear = share;
  return car;
}
/** Holds a speed for a distance and returns the wear it cost. */
function wearOver(speedMps: number, km: number, environment: VehicleEnvironment = {}): VehicleState {
  const car = createVehicleState(PETROL); car.speedMps = car.cruiseTargetMps = speedMps; car.cruiseActive = true; car.gear = getVehicleDefinition(PETROL).gearRatios.length;
  while (car.distanceM < km * 1000) { car.fuelL = 50; stepVehicle(car, { throttle: 0, brake: 0, steer: 0, performanceMode: true }, environment); }
  return car;
}
/** Runs a fill to its end as the game does: budget, physics, bill. */
function fill(car: VehicleState, wallet: WalletState, mode: 'mobile' | 'stationary') {
  const upkeep = new CarUpkeep(), resource = getVehicleDefinition(car.definitionId).propulsion === 'electric' ? 'electric' as const : 'fuel' as const, news: string[] = [];
  expect(requestService(car, mode)).toBe(true);
  for (let i = 0; i < 300 / dt && !['complete', 'cancelled'].includes(car.service.phase); i++) {
    const budget = serviceBudget(car, wallet); upkeep.before(car);
    stepVehicle(car, { throttle: 0, brake: 1, steer: 0 }, { service: { partnerPresent: true, resource, relativeSpeedMps: 0, distanceM: 0, atStation: mode === 'stationary', ...budget } });
    const line = upkeep.after(car, wallet); if (line) news.push(line);
  }
  return news;
}

describe('wear from driving', () => {
  it('builds with distance in every part, and faster with speed, load and rough ground', () => {
    const gentle = wearOver(28, 3), fast = wearOver(95, 3), rough = wearOver(28, 3, { rough: true });
    for (const part of ['engine', 'tyres', 'suspension'] as const) expect(partWear(gentle, part)).toBeGreaterThan(0);
    expect(partWear(fast, 'engine')).toBeGreaterThan(1.2 * partWear(gentle, 'engine'));
    const floored = createVehicleState(PETROL); while (floored.distanceM < 3000) { floored.nitro = 60; stepVehicle(floored, { throttle: 1, brake: 0, steer: 0, nitro: true, performanceMode: true }); }
    expect(partWear(floored, 'engine')).toBeGreaterThan(3 * partWear(gentle, 'engine'));
    expect(partWear(fast, 'tyres')).toBeGreaterThan(2 * partWear(gentle, 'tyres'));
    expect(partWear(rough, 'tyres')).toBeGreaterThan(3 * partWear(gentle, 'tyres')); expect(partWear(rough, 'suspension')).toBeGreaterThan(3 * partWear(gentle, 'suspension'));
    const braked = createVehicleState(PETROL); braked.speedMps = 90; while (braked.speedMps > 1) stepVehicle(braked, { throttle: 0, brake: 1, steer: 0 });
    expect(partWear(braked, 'brakes')).toBeGreaterThan(0); expect(partWear(gentle, 'brakes')).toBe(0);
    const parked = createVehicleState(PETROL); for (let i = 0; i < 1200; i++) stepVehicle(parked, { throttle: 0, brake: 1, steer: 0 });
    expect(overallWear(parked)).toBeLessThan(1e-6);
  });
  it('changes nothing at first, then fades step by step, down to a floor', () => {
    const fresh = limpFactors(createVehicleState(PETROL).damage), at = (share: number) => limpFactors(worn(share).damage, 35, worn(share).wear);
    expect(at(WEAR_FADE_FROM)).toEqual(fresh); expect(wearFactors(undefined).power).toBe(1);
    let last = fresh.power;
    for (const share of [.4, .6, .8, 1]) { const now = at(share); expect(now.power).toBeLessThan(last); expect(last - now.power).toBeLessThan(.12); last = now.power; }
    expect(at(1).power).toBeGreaterThan(.65); expect(at(1).brakes).toBeGreaterThan(.6); expect(at(1).cornering).toBeGreaterThan(.75);
  });
  it.each(VEHICLES.map(v => v.id))('%s worn right through still drives, keeps its durability and is never totalled', id => {
    const car = worn(1, id);
    for (let i = 0; i < 30 / dt; i++) stepVehicle(car, { throttle: 1, brake: 0, steer: 0 });
    expect(car.speedMps).toBeGreaterThan(25); expect(car.destroyed).toBe(false); expect(durabilityPercent(car)).toBe(100);
    for (const part of WEAR_PARTS) expect(partWear(car, part)).toBeLessThanOrEqual(1);
  });
  it('loads cars from saves and replays made before it, as new, and refuses nonsense', () => {
    const old = createVehicleState(PETROL); delete old.wear;
    expect(validateVehicleState(old)).toBe(true); expect(overallWear(old)).toBe(0);
    old.speedMps = 40; for (let i = 0; i < 120; i++) stepVehicle(old, { throttle: .5, brake: 0, steer: 0 });
    expect(partWear(old, 'engine')).toBeGreaterThan(0); expect(validateVehicleState(structuredClone(old))).toBe(true);
    const bad = createVehicleState(PETROL); bad.wear!.engine = 1.2; expect(validateVehicleState(bad)).toBe(false); bad.wear!.engine = NaN; expect(validateVehicleState(bad)).toBe(false);
    // A replay holds the car as it was drawn: wear is not part of it, so the frames keep their form.
    const presentation = captureVehiclePresentation(worn(.7)); expect(presentation).not.toHaveProperty('wear');
    expect(overallWear(replayVehicleState({ id: 'player', carId: PETROL, x: 0, y: 0, z: 0, heading: 0, speedMps: 0, steer: 0, wheelAngle: 0, damage: 0, presentation } as ReplayVehicle))).toBe(0);
  });
  it('the shares of a service add up to one', () => { expect(Object.values(WEAR_SHARE).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12); });
});

describe('paying for fuel and charge', () => {
  it.each([[PETROL, 'stationary'], [PETROL, 'mobile'], [ELECTRIC, 'stationary'], [ELECTRIC, 'mobile'], [HYBRID, 'stationary']] as const)('%s fills up %s for the price shown before', (id, mode) => {
    const car = createVehicleState(id), wallet = createWallet(20_000); car.fuelL *= .3; car.batteryKwh *= .3;
    const price = fillCost(car, mode === 'mobile'), news = fill(car, wallet, mode), electric = getVehicleDefinition(id).propulsion === 'electric';
    expect(price).toBeGreaterThan(100); expect(Math.abs(wallet.spent - price) / price).toBeLessThan(.02);
    expect(wallet.credits + wallet.spent).toBeCloseTo(20_000, 6); expect(news).toHaveLength(1); expect(news[0]).toMatch(electric ? /^Full: \d+ kWh for \$/ : /^Full: \d+ litres for \$/);
    expect(energyPrice(car, true).each).toBe(ROAD_PREMIUM * (electric ? PRICES.chargePerKwh : PRICES.fuelPerL));
  });
  it('stops at what the money buys, without debt', () => {
    const car = createVehicleState(PETROL), wallet = createWallet(400); car.fuelL = 40;
    const news = fill(car, wallet, 'stationary');
    expect(car.fuelL).toBeCloseTo(40 + 400 / PRICES.fuelPerL, 0); expect(wallet.credits).toBeCloseTo(0, 6); expect(wallet.credits).toBeGreaterThanOrEqual(0);
    expect(car.service).toMatchObject({ phase: 'complete', reason: OUT_OF_MONEY }); expect(news[0]).toMatch(/^Out of money after 20 litres for \$/);
  });
  it.each([[PETROL, 'mobile'], [PETROL, 'stationary'], [ELECTRIC, 'mobile'], [ELECTRIC, 'stationary']] as const)('an empty %s with no money still gets a free start from a %s service, once', (id, mode) => {
    const car = createVehicleState(id), wallet = createWallet(0), def = getVehicleDefinition(id); car.fuelL = 0; car.batteryKwh = 0;
    const left = () => def.propulsion === 'electric' ? car.batteryKwh / def.batteryCapacityKwh : car.fuelL / def.fuelCapacityL;
    const news = fill(car, wallet, mode); expect(left()).toBeCloseTo(FREE_FILL, 2); expect(wallet.spent).toBe(0); expect(news[0]).toMatch(/free/);
    car.service.cooldownS = 0; const again = fill(car, wallet, mode); expect(left()).toBeCloseTo(FREE_FILL, 2); expect(again[0]).toMatch(/cannot pay/);
  });
  it('costs other road users nothing: a fill without a budget has no limit', () => {
    const car = createVehicleState(PETROL); car.fuelL = 5; requestService(car, 'stationary');
    for (let i = 0; i < 120 / dt && car.service.phase !== 'complete'; i++) stepVehicle(car, { throttle: 0, brake: 1, steer: 0 }, { service: { partnerPresent: true, resource: 'fuel', relativeSpeedMps: 0, distanceM: 0, atStation: true } });
    expect(car.fuelL).toBeCloseTo(getVehicleDefinition(PETROL).fuelCapacityL, 2);
  });
  it('says once when a part is half worn and once when it is nearly through, with the price', () => {
    const car = worn(.49), wallet = createWallet(), upkeep = new CarUpkeep(), say = () => { upkeep.before(car); return upkeep.after(car, wallet); };
    expect(say()).toBeNull(); car.wear!.engine = .51; expect(say()).toMatch(/^The engine is half worn\. New parts are cheapest at a fuel stop: about \$[\d,]+\.$/); expect(say()).toBeNull();
    car.wear!.engine = .81; expect(say()).toMatch(/nearly worn out/); expect(say()).toBeNull();  });
  it('calls an electric car\'s worn engine a motor, and charge rather than fuel', () => {
    const car = worn(.49, ELECTRIC), wallet = createWallet(), upkeep = new CarUpkeep(), say = () => { upkeep.before(car); return upkeep.after(car, wallet); };
    say(); car.wear!.engine = .51; expect(say()).toMatch(/^The motor is half worn\. New parts are cheapest at a fuel stop: about \$[\d,]+\.$/);
    car.wear!.engine = .81; expect(say()).toMatch(/^The motor is nearly worn out and has lost power and uses more charge\./);
    expect(say()).toBeNull();
    // A restored checkpoint is no news.
    const restored = structuredClone(car); restored.wear!.brakes = .9; upkeep.before(restored); expect(upkeep.after(restored, wallet)).toBeNull();
  });
});

describe('paying for worn parts', () => {
  const work = (car: VehicleState, wallet: WalletState, atStation: boolean) => { let ticks = 0, end: string | null = null; while (!end && ticks < 10_000) { end = repairTick(car, wallet, atStation); ticks++; } return { ticks, end }; };
  it('puts every part right gradually for the price shown, and costs half as much again on the road', () => {
    for (const atStation of [true, false]) {
      const car = worn(.6), wallet = createWallet(50_000), price = repairCost(car, atStation);
      expect(price).toBe(Math.ceil(.6 * PRICES.wearService * (atStation ? 1 : ROAD_PREMIUM) - 1e-6));
      expect(requestRepair(car, wallet, atStation)).toMatchObject({ ok: true, paid: true });
      expect(repairTick(car, wallet, atStation)).toBeNull(); expect(overallWear(car)).toBeGreaterThan(.59);
      expect(work(car, wallet, atStation).end).toBe('Repair complete.'); expect(overallWear(car)).toBe(0); expect(wallet.spent).toBeCloseTo(price, -1);
    }
  });
  it('a fuel stop repairs crash damage for free but not worn parts', () => {
    const car = worn(.6), wallet = createWallet(0); applyCollision(car, { deltaVMps: 16, side: 'rear' });
    expect(requestRepair(car, wallet, true)).toMatchObject({ ok: true, free: true, paid: false, cost: 0 }); expect(durabilityPercent(car)).toBe(100); expect(overallWear(car)).toBeCloseTo(.6, 6);
    expect(requestRepair(car, wallet, true)).toMatchObject({ ok: false, reason: 'funds' });
  });
  it('repairs the crash first, then the wear, and keeps what little money bought', () => {
    const car = worn(.5), wallet = createWallet(3000); applyCollision(car, { deltaVMps: 20, side: 'front' });
    const crash = Math.ceil(car.damage.loss! * 2400); requestRepair(car, wallet, false);
    expect(work(car, wallet, false).end).toMatch(/Out of money/); expect(durabilityPercent(car)).toBe(100);
    expect(overallWear(car)).toBeCloseTo(.5 - (3000 - crash) / (PRICES.wearService * ROAD_PREMIUM), 2); expect(wallet.credits).toBeGreaterThanOrEqual(0);
  });
  it('names one price everywhere: in the messages and on the Repair key', () => {
    const car = worn(.55), wallet = createWallet(50_000), upkeep = new CarUpkeep(), figures = (text: string) => text.match(/\$\d[\d,]*\d/g); car.wear!.engine = .49;
    upkeep.before(car); car.wear!.engine = .51; const news = upkeep.after(car, wallet)!, stop = repairPriceText(car, true), road = repairPriceText(car, false);
    expect(figures(news)).toEqual([stop]); expect(repairCost(car, true)).toBeLessThanOrEqual(Number(stop.replace(/\D/g, ''))); expect(Number(stop.replace(/\D/g, '')) - repairCost(car, true)).toBeLessThan(100);
    expect(figures(requestRepair(car, wallet, true).message)).toEqual([stop]); expect(figures(requestRepair(car, wallet, false).message)).toEqual([road]);
    // With crash damage the road price holds both, and the message, which speaks of a stop where that is free, does not change.
    applyCollision(car, { deltaVMps: 16, side: 'rear' }); expect(repairPriceText(car, true)).toBe(stop); expect(repairCost(car)).toBeGreaterThan(repairCost(worn(.54)));
    expect(figures(requestRepair(car, wallet, false).message)).toEqual([repairPriceText(car, false)]); expect(figures(requestRepair(car, wallet, true).message)).toEqual([stop]);
    // A small crash repair is named to the dollar, as before.
    const scratched = createVehicleState(PETROL); scratched.damage.loss = .12; expect(repairPriceText(scratched, false)).toBe('$288');
  });
  it('asks nothing for a car that is hardly worn', () => { expect(repairCost(worn(.05))).toBe(0); expect(requestRepair(worn(.05), createWallet(1e5), false)).toMatchObject({ ok: false, reason: 'undamaged' }); });
});

describe('the autopilot minds the money', () => {
  const stations = [{ id: 'a', chainageM: 20_000, exit: '1', place: 'A', services: ['fuel'], status: 'modelled', evidence: '' }, { id: 'b', chainageM: 150_000, exit: '2', place: 'B', services: ['fuel'], status: 'modelled', evidence: '' }] as unknown as FuelStation[];
  const money = (credits: number, repairCost = 0): AutopilotMoney => ({ credits, truckEach: 30, repairCost });
  const planner = (credits: number) => { const pit = new PitPlanner(); pit.money = money(credits); return pit; };
  it('calls the truck while it can pay for it, and stops at the cheaper station when it cannot', () => {
    const car = createVehicleState(PETROL); car.fuelL = 20;
    const rich = planner(20_000); expect(rich.plan(car, stations, 18_000, 900_000, 200, true)).toBeNull(); expect(rich.followTruck(car, 18_000, 900_000)).toBe(true);
    const poor = planner(200); expect(poor.plan(car, stations, 18_000, 900_000, 200, true)?.id).toBe('a'); expect(poor.truckWanted).toBe(false);
  });
  it('calls the truck for the free start when it is nearly dry with no money', () => {
    const car = createVehicleState(PETROL); car.fuelL = 2;
    expect(planner(0).followTruck(car, 40_000, 900_000)).toBe(true);
    car.fuelL = 20; expect(planner(0).followTruck(car, 40_000, 900_000)).toBe(false);
  });
  it('drives on from the pumps when the money buys no more', () => {
    const car = createVehicleState(PETROL), pit = planner(0); car.fuelL = 20; Object.assign(pit, { station: stations[0], phase: 'stopped' });
    let asked = 0; for (let i = 0; i < 5 / dt && pit.phase === 'stopped'; i++) { if (pit.update(car, null as never, 20_000, 0, i * dt, dt)) { asked++; Object.assign(car.service, { phase: 'complete', reason: OUT_OF_MONEY, cooldownS: 5 }); } }
    expect(asked).toBe(1); expect(pit.phase).toBe('leaving');
  });
  it('has worn parts and damage repaired, but keeps the price of a tank', () => {
    const pit = new PitPlanner(), car = worn(PIT_PLAN.repairWear + .01), tank = getVehicleDefinition(PETROL).fuelCapacityL * 30, cost = Math.ceil(wearCost(car, true));
    expect(pit.wantsRepair(car, false)).toBe(false); // Nothing costs money: nothing to decide.
    pit.money = money(tank + 5000, cost); expect(pit.wantsRepair(car, false)).toBe(true); expect(pit.wantsRepair(car, true)).toBe(true);
    pit.money = money(tank + 100, cost); expect(pit.wantsRepair(car, false)).toBe(false); expect(pit.wantsRepair(car, true)).toBe(true);
    pit.money = money(tank, cost); expect(pit.wantsRepair(car, true)).toBe(false);
    // Done is done, though the next metres wear the new parts a little.
    pit.money = money(50_000, 1); expect(pit.wantsRepair(worn(.001), true)).toBe(false);
    const light = worn(PIT_PLAN.repairWearInService + .01); pit.money = money(50_000, 5000); expect(pit.wantsRepair(light, false)).toBe(false);
    light.service.phase = 'transferring'; expect(pit.wantsRepair(light, false)).toBe(true);
  });
});

it('rivals wear by the same rules and have it put right when they stop for fuel', () => {
  const [rival] = createRivals([PETROL]); rival!.status = 'racing'; rival!.vehicle.fuelL = 8; rival!.energy = .08; rival!.vehicle.speedMps = 40;
  rival!.vehicle.wear = { engine: .4, brakes: .4, suspension: .4 };
  const route = { id: 'r', hash: 'h', lengthM: 400_000, availableLengthM: 400_000, complete: false, servicePointsM: [3000], roadSpeedMps: 27.8 };
  for (let i = 0; i < 400 * 30 && !rival!.history.some(entry => entry.kind === 'service-end'); i++) stepRivals([rival!], 1 / 30, i / 30, route, 1);
  expect(rival!.history.map(entry => entry.kind)).toContain('service-end'); expect(worstWear(rival!.vehicle).wear).toBeLessThan(.05);
  const before = overallWear(rival!.vehicle); for (let i = 0; i < 60 * 30; i++) stepRivals([rival!], 1 / 30, 400 + i / 30, route, 1); expect(overallWear(rival!.vehicle)).toBeGreaterThan(before);
});

describe('charging an explicitly requested hybrid battery',()=>{
  it('budgets and labels the requested kWh, not the car’s usual litres',()=>{
    const car=createVehicleState(HYBRID),def=getVehicleDefinition(HYBRID);
    car.fuelL=def.fuelCapacityL;car.batteryKwh=0;
    expect(requestService(car,'stationary','electric')).toBe(true);
    expect(serviceBudget(car,createWallet(PRICES.chargePerKwh)).maxAmount).toBeCloseTo(Math.max(1,def.batteryCapacityKwh*FREE_FILL));
    expect(fillPriceText(car,false)).toContain('$5 a kWh');
    car.fuelL=0;car.batteryKwh=def.batteryCapacityKwh/2;
    expect(serviceBudget(car,createWallet(0)).maxAmount).toBe(0);
    // The ordinary pre-service fuel estimate is still based on the car, not a past battery fill.
    expect(fillCost(car,false)).toBe(def.fuelCapacityL*PRICES.fuelPerL);
  });
  it('charges the hybrid’s delivered kWh correctly and reports the right unit on completion',()=>{
    const car=createVehicleState(HYBRID),wallet=createWallet(100),upkeep=new CarUpkeep();
    car.batteryKwh=0;expect(requestService(car,'stationary','electric')).toBe(true);
    car.service.phase='transferring';upkeep.before(car);
    car.service.deliveredKwh=1;car.batteryKwh=1;car.service.phase='complete';car.service.reason='Energy replenished';
    const message=upkeep.after(car,wallet);
    expect(wallet.spent).toBe(PRICES.chargePerKwh);
    expect(message).toBe('Full: 1 kWh for $5.');
  });
});
