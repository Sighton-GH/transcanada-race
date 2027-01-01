// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { estimateSetup, estimateVehicle } from '../src/vehicles/estimates';
import { STOCK_TUNING, TUNING_PRESETS } from '../src/vehicles/tuning';
import { VEHICLES, createVehicleState } from '../src/vehicles';
import { GameUI } from '../src/ui/interface';

// The garage shows what a setup does on a straight road (src/vehicles/estimates.ts). These are the figures the
// simulation itself produces, so the display cannot drift away from the physics it is meant to explain, and the
// one-way trade at the top of the final-drive slider stays visible instead of being a trap.
const ATLAS = 'atlas-v16', NORTHSTAR = 'northstar-rs';
const near = (value: number, expected: number, tolerance = 4) => expect(Math.abs(value - expected), `${value} vs ${expected}`).toBeLessThanOrEqual(tolerance);

describe('the straight-line estimate is the physics the car is driven with', () => {
  it('reproduces the measured top speed of each setup', () => {
    near(estimateSetup(ATLAS, STOCK_TUNING).topSpeedKmh, 421);
    near(estimateSetup(ATLAS, { ...STOCK_TUNING, power: 1.12 }).topSpeedKmh, 429);
    near(estimateSetup(ATLAS, { ...STOCK_TUNING, aero: 0.8 }).topSpeedKmh, 425);
    // The trap: the shortest final drive costs 19 km/h on the Atlas and 33 on the Northstar.
    near(estimateSetup(ATLAS, { ...STOCK_TUNING, finalDrive: 1.15 }).topSpeedKmh, 402);
    near(estimateSetup(NORTHSTAR, STOCK_TUNING).topSpeedKmh, 419);
    near(estimateSetup(NORTHSTAR, { ...STOCK_TUNING, finalDrive: 1.15 }).topSpeedKmh, 386);
  }, 120_000);

  it('gives the same answer every time, and caches it for the garage', () => {
    const first = estimateSetup(ATLAS, STOCK_TUNING), again = estimateSetup(ATLAS, STOCK_TUNING);
    expect(again).toBe(first);
    expect(estimateVehicle({ definitionId: ATLAS, tuning: STOCK_TUNING })).toBe(first);
    expect(Number.isFinite(first.topSpeedKmh)).toBe(true);
    expect(first.zeroTo200S).not.toBeNull();
  }, 120_000);

  it('reaches 200 km/h in a time a hypercar can believe', () => {
    const stock = estimateSetup(ATLAS, STOCK_TUNING);
    expect(stock.zeroTo200S!).toBeGreaterThan(4);
    expect(stock.zeroTo200S!).toBeLessThan(8);
  }, 120_000);
});

describe('the speed preset is the good choice the sliders do not make obvious', () => {
  it('is no slower than stock in a straight line and quicker than the trap setup', () => {
    const stock = estimateSetup(ATLAS, STOCK_TUNING), speed = estimateSetup(ATLAS, TUNING_PRESETS.speed!);
    const trap = estimateSetup(ATLAS, { ...STOCK_TUNING, power: 1.12, aero: 1.3, finalDrive: 1.15 });
    expect(speed.topSpeedKmh).toBeGreaterThanOrEqual(stock.topSpeedKmh);
    expect(speed.topSpeedKmh).toBeGreaterThan(trap.topSpeedKmh + 15);
    expect(speed.zeroTo200S!).toBeLessThanOrEqual(stock.zeroTo200S! + .1);
  }, 120_000);

  it('is offered in the garage beside the other presets', () => {
    expect(Object.keys(TUNING_PRESETS)).toContain('speed');
  });
});

describe('the garage shows the figures', () => {
  it('renders them in the tuning panel and follows a slider that has been let go', () => {
    document.body.innerHTML = '<div id="app"></div>';
    const ui = new GameUI(() => undefined), vehicle = createVehicleState(VEHICLES[0]!);
    ui.garage(vehicle);
    const shown = () => document.querySelector('#tuning-figures')!.textContent ?? '';
    const stock = estimateSetup(VEHICLES[0]!.id, STOCK_TUNING);
    expect(shown()).toContain('Top speed');
    expect(shown()).toContain(String(stock.topSpeedKmh));
    expect(shown()).toContain(stock.zeroTo200S!.toFixed(1));
    // The Speed preset is offered beside the others.
    expect([...document.querySelectorAll<HTMLOptionElement>('#tuning-preset option')].map(option => option.value)).toContain('speed');
    // A change to the final drive, once the slider is released, moves the figures and names the stock figure beside them.
    vehicle.tuning = { ...STOCK_TUNING, finalDrive: 1.15 };
    ui.garagePower(vehicle, true);
    const trap = estimateSetup(VEHICLES[0]!.id, vehicle.tuning);
    expect(shown()).toContain(String(trap.topSpeedKmh));
    expect(shown()).toContain(`stock ${stock.topSpeedKmh}`);
    ui.dispose();
  }, 120_000);
});

describe('the garage reads its figures from the estimate', () => {
  it('asks the estimate rather than writing numbers of its own', () => {
    const source = readFileSync('src/ui/interface.ts', 'utf8');
    expect(source).toContain('estimateVehicle(vehicle)');
    expect(source).toContain('estimateSetup(vehicle.definitionId,STOCK_TUNING)');
    expect(source).toContain('id="tuning-figures"');
  });
});
