import { expect, it } from 'vitest';
import { Crash, incidence, WallLoad } from '../src/vehicles/contact';

const DT = 1 / 120, once = (dv: number, normal: number, slide: number) => new Crash().add(0, dv, normal, slide);
it('G08 tells a scrape from a crash by its angle, without a jump between them', () => {
  expect(incidence(1, 20)).toBe(0); expect(incidence(20, 1)).toBe(1);
  let last = 0; for (let deg = 0; deg <= 90; deg++) { const now = incidence(Math.sin(deg * Math.PI / 180), Math.cos(deg * Math.PI / 180)); expect(now - last).toBeGreaterThanOrEqual(0); expect(now - last).toBeLessThan(.08); last = now; }
});
it('G08 adds up a blow that the solver spreads over several steps to what it does in one', () => {
  const spread = new Crash(); let damage = 0;
  for (let i = 0; i < 6; i++) damage += spread.add(i * DT, 2, 12, 0);
  expect(damage / once(12, 12, 0)).toBeGreaterThan(.7); expect(damage / once(12, 12, 0)).toBeLessThanOrEqual(1);
});
it('G08 gives every hit some damage, and each harder one more', () => {
  let last = 0; for (const dv of [.5, 1, 2, 4, 8, 16, 30]) { const now = once(dv, dv, 0); expect(now).toBeGreaterThan(last * 2); last = now; }
});
it('G08 wears a car held against a wall slowly, however long it lasts', () => {
  const held = new Crash(); let damage = 0; for (let i = 0; i < 1200; i++) damage += held.add(i * DT, .05, .05, 40);
  expect(damage).toBeGreaterThan(.005); expect(damage).toBeLessThan(.08);
});
it('G08 tells the game of one crash once, when its worst is over, and of a much harder one after it again', () => {
  const crash = new Crash(), told: number[] = []; const run = (steps: readonly number[], from: number) => steps.forEach((dv, i) => { const t = from + i * DT; crash.add(t, dv, 20, 0); if (crash.report(dv, t)) told.push(crash.sum); });
  run([1, 4, 3, .4, .1, .1, .1], 0); expect(told).toHaveLength(1); expect(told[0]).toBeGreaterThan(7);
  run([20, .2, .2], .06); expect(told).toHaveLength(2); expect(told[1]).toBeGreaterThan(20);
});
it('G08 tells a wall of a blow once it is over, or at once when the car is through', () => {
  const load = new WallLoad(0); for (let i = 0; i < 6; i++) load.add(i / 120, .55);
  expect(load.ready(.05)).toBe(false); expect(load.ready(.13)).toBe(true); expect(load.sum).toBeCloseTo(3.3);
  const hard = new WallLoad(0); hard.add(0, 12); expect(hard.ready(0)).toBe(true);
});
