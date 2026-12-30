import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { assignment, clearanceTime, crewWalk, emptyWalk } from '../src/ai/crew-motion';
import { responders } from '../src/ai/incident';
import { besideCar, CREW, CrewFigure, type CarBox } from '../src/render/crew-figures';
import { People } from '../src/render/people';
import { getVehicleDefinition } from '../src/vehicles';
import type { WorldRoute } from '../src/world/route';

/*
 * People who get out of a vehicle, watched frame by frame at 60 pictures a second. The rules are what an eye notices:
 * nobody jumps, slides, appears away from a door, stands in a vehicle or goes missing while the crew is out.
 */
const DT = 1 / 60;
interface Seen { t: number; who: 'leader' | 'partner'; x: number; y: number; z: number; heading: number; out: number; walked: number; swing: number }
interface Play { slot: number; model: string; heading?: number; endS: number; wreck?: { x: number; z: number; heading: number }; cars?: (t: number) => CarBox[]; floor?: (x: number, z: number) => number }
function play({ slot, model, heading = 0, endS, wreck, cars, floor }: Play): { frames: Seen[]; def: ReturnType<typeof getVehicleDefinition>; own: CarBox } {
  const engine = new NullEngine(), scene = new Scene(engine), def = getVehicleDefinition(model), frames: Seen[] = [];
  const own: CarBox = { x: 40, z: -60, heading, speedMps: 0, halfLengthM: def.lengthM / 2, halfWidthM: def.widthM / 2 };
  try {
    const people = new People(scene, { id: 'empty' } as WorldRoute), o = { x: 0, y: 0, z: 0 }; if (floor) people.floor = (x, z) => floor(x, z);
    const vehicle = { definitionId: model, position: { x: own.x, y: def.cogHeightM, z: own.z }, heading, speedMps: 0, crewTime: undefined as number | undefined };
    const actor = { id: 1, vehicle, ...(wreck ? { crew: { slot, job: 2, route: assignment(wreck.x - own.x, 0, wreck.z - own.z, heading, def.widthM, def.lengthM) } } : {}) };
    people.responders = new Map([['1', actor]]) as unknown as NonNullable<People['responders']>;
    const teams = people as unknown as { teams: WeakMap<object, { leader: CrewFigure; partner: CrewFigure }> };
    for (let n = 0; n * DT < endS; n++) {
      const t = n * DT; vehicle.crewTime = t;
      const box = wreck ? [{ ...wreck, speedMps: 0, halfLengthM: 2.3, halfWidthM: .92 }] : [];
      people.update({ camera: own as never, origin: o, plan: undefined, sunHeight: 1, timeS: 100 + t, progressM: 0, reducedMotion: false, dt: DT, cars: [...(cars?.(t) ?? []), own, ...box].map(c => ({ y: 0, ...c })) } as never, 1, 0, false);
      const team = teams.teams.get(actor); if (!team) continue;
      for (const who of ['leader', 'partner'] as const) { const p = team[who]; if (p.shown) frames.push({ t, who, x: p.x, y: p.y, z: p.z, heading: p.heading, out: p.out, walked: p.walked, swing: p.swing }); }
    }
  } finally { scene.dispose(); engine.dispose(); }
  return { frames, def, own };
}
const inside = (p: { x: number; z: number }, car: CarBox) => besideCar(p, car, -.02) !== p;
/** What is wrong with a person's way through the scene, in words; empty when nothing is. */
function faults(frames: Seen[], who: Seen['who'], solids: CarBox[]): string[] {
  const f = frames.filter(p => p.who === who), found = new Set<string>();
  f.forEach((p, i) => {
    const was = f[i - 1]; if (p.out === 1 && solids.some(car => inside(p, car))) found.add(`stands in a vehicle at ${p.t.toFixed(1)} s`);
    if (!was || p.t - was.t > DT * 1.5) { if (p.out > .1) found.add(`appears on their feet at ${p.t.toFixed(1)} s`); if (was && was.out > .1) found.add(`is gone on their feet at ${was.t.toFixed(1)} s`); return; }
    const m = Math.hypot(p.x - was.x, p.z - was.z), turn = Math.abs(Math.atan2(Math.sin(p.heading - was.heading), Math.cos(p.heading - was.heading)));
    if (m > CREW.runMps * DT * 1.05) found.add(`jumps ${m.toFixed(2)} m at ${p.t.toFixed(1)} s`);
    if (Math.abs(p.y - was.y) > .06) found.add(`jumps up or down at ${p.t.toFixed(1)} s`);
    if (turn > CREW.turnPerS * DT * 1.05) found.add(`spins at ${p.t.toFixed(1)} s`);
    if (p.out === 1 && was.out === 1 && Math.abs(m - (p.walked - was.walked)) > .002) found.add(`slides at ${p.t.toFixed(1)} s`);
  });
  if (f.length && f.at(-1)!.out > .1) found.add('is still out at the end');
  return [...found];
}
const kinds = [['a patrol officer', 0], ['the medics', 1], ['a firefighter', 2], ['a tow driver', 3]] as const;
for (const [name, slot] of kinds) for (const [where, wreck] of [['ahead', { x: 0, z: 17, heading: .5 }], ['behind', { x: 1.5, z: -19, heading: 2 }]] as const) for (const heading of [0, 2.2]) {
  it(`lets ${name} walk to a wreck ${where} and back without a jump, a slide or a step through a vehicle, vehicle facing ${heading}`, () => {
    const model = responders[slot]!, def = getVehicleDefinition(model), s = Math.sin(heading), c = Math.cos(heading), at = { x: 40 + c * wreck.x + s * wreck.z, z: -60 - s * wreck.x + c * wreck.z, heading: wreck.heading };
    const path = assignment(at.x - 40, 0, at.z + 60, heading, def.widthM, def.lengthM), endS = crewWalk(emptyWalk(), path, 0, def.widthM, def.lengthM);
    const { frames, own } = play({ slot, model, heading, endS: endS + 3, wreck: at }), solids = [own, { ...at, speedMps: 0, halfLengthM: 2.3, halfWidthM: .92 }];
    expect(faults(frames, 'leader', solids)).toEqual([]);
    const first = frames.find(p => p.who === 'leader' && p.out === 1)!, dx = first.x - own.x, dz = first.z - own.z;
    // Out at the driver's door: beside the vehicle and not past its nose.
    expect(Math.abs(dx * c - dz * s)).toBeLessThan(def.widthM / 2 + 1.4); expect(dx * s + dz * c).toBeLessThan(def.lengthM / 2 + .1);
    const near = Math.min(...frames.filter(p => p.who === 'leader').map(p => Math.hypot(p.x - at.x, p.z - at.z))); expect(near).toBeLessThan(slot === 2 ? 7 : 6);
    if (slot !== 1) return expect(frames.some(p => p.who === 'partner')).toBe(false);
    expect(faults(frames, 'partner', solids)).toEqual([]);
    // The second medic is there, at the stretcher, from the first minute until it is in the van.
    const loaded = clearanceTime(path, def.widthM, def.lengthM), mate = new Set(frames.filter(p => p.who === 'partner').map(p => Math.round(p.t / DT)));
    for (let t = 3; t < loaded - 3; t += .5) expect(mate.has(Math.round(t / DT)), `second medic at ${t} s`).toBe(true);
  });
}
it('brings an officer to the window of the driver who stopped, and back', () => {
  const model = responders[0]!, player: CarBox = { x: 40, z: -48, heading: 0, speedMps: 0, halfLengthM: 2.3, halfWidthM: .92 }, def = getVehicleDefinition(model), endS = 2 * (def.lengthM + 2) / 1.22 + 19;
  const { frames, own } = play({ slot: 0, model, endS: endS + 2, cars: () => [player] });
  expect(faults(frames, 'leader', [own, player])).toEqual([]);
  expect(Math.min(...frames.map(p => Math.hypot(p.x - (player.x - player.halfWidthM - .6), p.z - player.z)))).toBeLessThan(.3);
});
it('has somebody run out of the way of a car, not vanish or jump', () => {
  const model = responders[3]!, at = { x: 40, z: -43, heading: 0 }, car = (t: number): CarBox => ({ x: 38.4, z: -140 + 22 * (t - 6), heading: 0, speedMps: 22, halfLengthM: 2.4, halfWidthM: .95 });
  const { frames } = play({ slot: 3, model, endS: 16, wreck: at, cars: t => [car(t)] }), walk = frames.filter(p => p.who === 'leader');
  expect(faults(frames, 'leader', []).filter(f => f !== 'is still out at the end')).toEqual([]);
  expect(walk.filter(p => p.out === 1 && inside(p, car(p.t)))).toEqual([]);
});
it('keeps feet on a sloping road and on the grass beside it', () => {
  const floor = (x: number, z: number) => .05 * (x - 40) + .04 * (z + 60), model = responders[3]!, { frames } = play({ slot: 3, model, endS: 14, wreck: { x: 39, z: -42, heading: 0 }, floor });
  const walk = frames.filter(p => p.out === 1); expect(walk.length).toBeGreaterThan(300);
  expect(Math.max(...walk.map(p => Math.abs(p.y - floor(p.x, p.z))))).toBeLessThan(.06);
});
it('gets somebody out at a slow frame rate too, and leaves nobody behind after a freeze', () => {
  const seat = { x: 0, y: .3, z: 0, heading: 0 }, door = { x: -1, y: 0, z: 0, heading: 0 }, aim = { x: -1, y: 0, z: -3, heading: 0 }, slow = new CrewFigure(), smooth = new CrewFigure();
  for (let i = 0; i < 9; i++) slow.step(1 / 3, seat, door, aim, false, []);
  for (let i = 0; i < 360; i++) smooth.step(3 / 360, seat, door, aim, false, []);
  expect(slow.out).toBe(1); expect(Math.hypot(slow.x - smooth.x, slow.z - smooth.z)).toBeLessThan(.15);
  slow.step(6, seat, door, null, false, []); expect(slow.shown).toBe(false);
});
