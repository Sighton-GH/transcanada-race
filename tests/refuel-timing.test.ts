import { describe, expect, it } from 'vitest';
import { PitPlanner, PIT_PLAN, policeArrivalS, type PoliceView } from '../src/ai/autopilot-pit';
import { createVehicleState, getVehicleDefinition, type VehicleState } from '../src/vehicles';

// When autodrive calls the refuelling truck: at about a quarter tank, and at a good moment when the police are about. G08, G28.
const END = 900_000;
function car(share: number, id = 'atlas-v16'): VehicleState {
  const state = createVehicleState(id), def = getVehicleDefinition(id); state.fuelL = def.fuelCapacityL * share; state.batteryKwh = def.batteryCapacityKwh * share; return state;
}
const police = (over: Partial<PoliceView> = {}): PoliceView => ({ pursued: false, airborne: false, recent: false, units: [], patrols: [], ...over });
const chased = (gapM: number, over: Partial<PoliceView> = {}) => police({ pursued: true, units: [{ gapM, topMps: 80 }], ...over });
const calls = (share: number, view?: PoliceView, id?: string) => { const plan = new PitPlanner(), wants = plan.followTruck(car(share, id), 100_000, END, view); return { wants, plan }; };

describe('refuelling from the truck', () => {
  it('waits for about a quarter tank on a quiet road, petrol or electric', () => {
    for (const id of ['atlas-v16', 'aurora-e']) {
      expect(calls(.27, police(), id).wants, id).toBe(false); expect(calls(.24, police(), id).wants, id).toBe(true); expect(calls(.24, undefined, id).wants, id).toBe(true);
    }
  });
  it('does not call it when what is left reaches the finish', () => {
    const plan = new PitPlanner(), state = car(.24); expect(plan.followTruck(state, END - 5000, END)).toBe(false);
  });
  it('in a chase it holds off while a unit is close, and takes a gap', () => {
    const close = calls(.2, chased(120)); expect(close.wants).toBe(false); expect(close.plan.waiting).toBe(true);
    const gap = calls(.2, chased(2500)); expect(gap.wants).toBe(true); expect(gap.plan.reason).toBe('gap');
    // The emptier the tank, the smaller the gap it takes: this one is too small at a fifth, and enough at an eighth.
    expect(calls(.2, chased(900)).wants).toBe(false); expect(calls(.125, chased(900)).wants).toBe(true);
  });
  it('never holds off below the floor, so waiting cannot leave it stranded', () => {
    for (const gap of [10, 60, -40]) { const { wants, plan } = calls(PIT_PLAN.floorFraction - .005, chased(gap)); expect(wants).toBe(true); expect(plan.reason).toBe('floor'); }
  });
  it('takes a quiet moment early: just after getting away, and to pass a patrol at a legal speed', () => {
    expect(calls(.38, police({ recent: true })).wants).toBe(true); expect(calls(.42, police({ recent: true })).wants).toBe(false);
    const patrol = calls(.48, police({ patrols: [{ gapM: -800 }] })); expect(patrol.wants).toBe(true); expect(patrol.plan.reason).toBe('patrol');
    expect(calls(.48, police({ patrols: [{ gapM: 800 }] })).wants).toBe(false); expect(calls(.55, police({ patrols: [{ gapM: -800 }] })).wants).toBe(false);
  });
  it('breaks off with half a tank when the police close in, but not with less, nor when they are far off', () => {
    const during = (share: number, view: PoliceView) => { const plan = new PitPlanner(), state = car(share); plan.truckWanted = true; state.service = { ...state.service, mode: 'mobile', phase: 'transferring' }; plan.followTruck(state, 100_000, END, view); return plan.breakOff; };
    expect(during(.55, chased(150))).toBe(true); expect(during(.45, chased(150))).toBe(false); expect(during(.55, chased(2500))).toBe(false); expect(during(.55, police())).toBe(false);
  });
  it('reckons how soon a unit would be beside it, from behind and ahead, and expects more when none is on the map', () => {
    expect(policeArrivalS(police())).toBe(Infinity); expect(policeArrivalS(police({ pursued: true }))).toBe(40); expect(policeArrivalS(police({ pursued: true, airborne: true }))).toBe(25);
    expect(policeArrivalS(chased(470))).toBeCloseTo(470 / (72 - 25), 6); expect(policeArrivalS(chased(-200))).toBeCloseTo(10, 6);
  });
  it('settles for less on arrival in a chase before it stops at a station', () => {
    const station = (chainageM: number) => ({ id: `s${chainageM}`, chainageM, services: ['fuel'] }) as never, stations = [station(2000), station(152_000)];
    const plan = (share: number, pursued: boolean) => { const planner = new PitPlanner(); return planner.plan(car(share), stations, 0, END, 200, false, pursued); };
    const def = getVehicleDefinition('atlas-v16'), need = PIT_PLAN.seedFuelLPerM * PIT_PLAN.usageMargin * 152_000 / def.fuelCapacityL;
    expect(plan(need + .06, false)).not.toBeNull(); expect(plan(need + .06, true)).toBeNull();
  });
});
