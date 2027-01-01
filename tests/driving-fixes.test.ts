import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { DEFAULT_BINDINGS, validateSettings } from '../src/app/settings';
import { applyCollision, createVehicleState, IDLE_INPUT, steeringAssistFactor, VEHICLE_FIXED_DT } from '../src/vehicles';
import { carriagewayLayout, crossSection } from '../src/world/carriageway';
import { hopeCarriagewayWidth, HOPE_LANE_SECTIONS } from '../src/world/highway-lanes';

const flat = {
  positions: new Float32Array([-1000, 0, -1000, 1000, 0, -1000, -1000, 0, 5000, 1000, 0, 5000]),
  indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
};
const owned: PhysicsWorld[] = [];
afterEach(() => { for (const w of owned) w.dispose(); owned.length = 0; });

describe('driving fixes', () => {
  it('keeps custom bindings from older saves and adds the reset key', () => {
    const old: Record<string, string> = { ...DEFAULT_BINDINGS, camera: 'KeyB' };
    delete old.brakeOnly; delete old.reset;
    const settings = validateSettings({ version: 1, bindings: old });
    expect(settings.bindings.camera).toBe('KeyB');
    expect(settings.bindings.reset).toBe('KeyR');
  });

  it('preserves an existing R binding and assigns reset a free key across reloads', () => {
    const old: Record<string, string> = { ...DEFAULT_BINDINGS, camera: 'KeyR', photo: 'KeyB' };
    delete old.brakeOnly; delete old.reset;
    const settings = validateSettings({ version: 1, bindings: old });
    expect(settings.bindings).toMatchObject(old);
    expect(Object.values(old)).not.toContain(settings.bindings.reset);
    expect(validateSettings(settings).bindings).toEqual(settings.bindings);
  });

  it('lets small knocks and rough landings pass without structural damage', () => {
    const s = createVehicleState('atlas-v16');
    for (let n = 0; n < 40; n++) applyCollision(s, { deltaVMps: 2.8, side: 'left' });
    expect(s.damage.structure).toBe(0);
    applyCollision(s, { deltaVMps: 0, side: 'bottom', rollOver: true });
    expect(s.destroyed).toBe(false);
  });

  it('does not damage a car that drops onto the ground and grounds its chassis', async () => {
    const state = createVehicleState('atlas-v16', { x: 0, y: 2.5, z: 0 });
    const world = await PhysicsWorld.create(flat, null, state); owned.push(world);
    for (let n = 0; n < 240; n++) world.step(IDLE_INPUT);
    expect(world.state.damage.structure).toBe(0);
    expect(world.state.destroyed).toBe(false);
  });

  it('flags a car lying on its roof for recovery instead of writing it off', async () => {
    const state = createVehicleState('atlas-v16', { x: 0, y: 1.6, z: 0 });
    state.rotation = { x: 1, y: 0, z: 0, w: 0 };
    const world = await PhysicsWorld.create(flat, null, state); owned.push(world);
    for (let n = 0; n < Math.round(3.5 / VEHICLE_FIXED_DT); n++) world.step(IDLE_INPUT);
    expect(world.playerRolledOver).toBe(true);
    expect(world.state.destroyed).toBe(false);
  });

  it('reduces steering lock at highway speed', () => {
    expect(steeringAssistFactor(0)).toBe(1);
    expect(steeringAssistFactor(30)).toBeLessThan(.35);
    expect(steeringAssistFactor(10)).toBeGreaterThan(.7);
  });

  it('lays out one-way freeway lanes from the right', () => {
    const two = carriagewayLayout(9.2);
    expect(two.lanes).toBe(2);
    expect(two.laneCentresM[0]).toBeGreaterThan(two.laneCentresM[1]!);
    expect(two.laneCentresM[0]! - two.laneCentresM[1]!).toBeCloseTo(two.laneWidthM, 6);
  });

  it('uses the checked lane counts each way on the Hope route', () => {
    const lanesAt = (chainage: number, source: number) => carriagewayLayout(hopeCarriagewayWidth(chainage, source)).lanes;
    expect(lanesAt(36000, 12.8)).toBe(4); // Burnaby
    expect(lanesAt(45600, 7.2)).toBe(3); // Port Mann through lanes; the two collector lanes are separate mapped roads
    expect(lanesAt(55000, 9.2)).toBe(4); // Langley
    expect(lanesAt(120000, 9.2)).toBe(2); // Fraser Valley
    expect(lanesAt(5000, 7.2)).toBe(2); // never narrower than two full lanes
    expect(carriagewayLayout(hopeCarriagewayWidth(5000, 7.2)).laneWidthM).toBeGreaterThan(3.5);
    for (const s of HOPE_LANE_SECTIONS) expect(s.toM).toBeGreaterThan(s.fromM);
  });

  it('gives every carriageway a full paved outside shoulder and a median shoulder', () => {
    for (const width of [9.2, 12.8, 16.2, 19.8]) {
      const c = crossSection(width);
      expect(c.pavedRightM - c.rightEdgeM).toBeCloseTo(3, 6);
      expect(c.leftEdgeM - c.pavedLeftM).toBeCloseTo(1.2, 6);
      expect(c.vergeRightM).toBeGreaterThan(c.pavedRightM);
    }
  });
});
