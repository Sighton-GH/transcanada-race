import { describe, expect, it } from 'vitest';
import { FuelStop } from '../src/app/fuel-stop';
import { createVehicleState, getVehicleDefinition, stepVehicle, VEHICLE_FIXED_DT as dt, type VehicleState } from '../src/vehicles';
import { crossSection } from '../src/world/carriageway';
import { stationAt, stationHint, stationsForRoute, stationStopOffsetM, STATION_HALF_LENGTH_M } from '../src/world/fuel-stations';
import { HOPE_HIGHWAY_1_STATIONS } from '../src/world/generated/hope-highway-1-stations';

const HOPE = 'nrn-bc-hope-offline-v1';
const width = { width: 16.2 };

describe('G10 fuel and charging stops on Highway 1', () => {
  it('lists modelled stops at real Highway 1 exits, in order and never further apart than the file allows', () => {
    const stations = stationsForRoute(HOPE);
    expect(stations.length).toBeGreaterThanOrEqual(5);
    const at = [0, ...stations.map(s => s.chainageM), 171_360];
    for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeLessThanOrEqual(HOPE_HIGHWAY_1_STATIONS.maxGapM);
    for (const s of stations) { expect(s.status).toBe('modelled'); expect(s.exit).toMatch(/^\d/); expect(s.services).toContain('fuel'); }
    expect(stationsForRoute('unknown-route')).toEqual([]);
  });

  it('counts only a car on the shoulder beside the pumps, not one in a lane or past the stop', () => {
    const [first] = stationsForRoute(HOPE), c = crossSection(width.width);
    const stop = stationStopOffsetM(width, 2.1);
    expect(stop).toBeGreaterThan(c.rightEdgeM); expect(stop).toBeLessThan(c.pavedRightM);
    expect(stationAt(stationsForRoute(HOPE), first!.chainageM, width, stop)).toBe(first);
    expect(stationAt(stationsForRoute(HOPE), first!.chainageM, width, c.laneCentresM[0]!)).toBeNull();
    expect(stationAt(stationsForRoute(HOPE), first!.chainageM + STATION_HALF_LENGTH_M + 5, width, stop)).toBeNull();
    expect(stationHint(stationsForRoute(HOPE), first!.chainageM - 8_400, 'fuel')).toBe(`FUEL 8.4 KM · EXIT ${first!.exit}`);
    expect(stationHint(stationsForRoute(HOPE), first!.chainageM, 'electric')).toBe(`CHARGER HERE · EXIT ${first!.exit}`);
  });

  for (const carId of ['atlas-v16', 'aurora-e']) it(`fills a low ${carId} after stopping at a stop, and only there`, () => {
    const def = getVehicleDefinition(carId), stations = stationsForRoute(HOPE), stop = new FuelStop(stations), station = stations[1]!;
    const car = createVehicleState(carId, { x: 0, y: 0, z: 0 });
    const electric = def.propulsion === 'electric', level = (s: VehicleState) => electric ? s.batteryKwh / def.batteryCapacityKwh : s.fuelL / def.fuelCapacityL;
    if (electric) car.batteryKwh = def.batteryCapacityKwh * .1; else car.fuelL = def.fuelCapacityL * .1;
    const lane = { chainage: station.chainageM, lateral: crossSection(width.width).laneCentresM[0]!, sample: width };
    const shoulder = { ...lane, lateral: stationStopOffsetM(width, def.widthM) };
    const step = (position: typeof lane, seconds: number) => {
      const messages: string[] = [];
      for (let i = 0; i < seconds / dt; i++) {
        const text = stop.update(car, position, dt); if (text) messages.push(text);
        stepVehicle(car, { throttle: 0, brake: 1, steer: 0 }, { service: { partnerPresent: !!stop.station(car, position), resource: electric ? 'electric' : 'fuel', relativeSpeedMps: 0, distanceM: 0, atStation: !!stop.station(car, position) } }, dt);
      }
      return messages;
    };
    expect(step(lane, 3)).toEqual([]);
    expect(car.service.phase).toBe('idle');
    const messages = step(shoulder, 2);
    expect(messages).toHaveLength(1); expect(messages[0]).toContain(`Exit ${station.exit}`);
    step(shoulder, 120);
    expect(car.service.phase).toBe('complete'); expect(level(car)).toBeGreaterThan(.999);
    // Already full: staying on does not start another transfer.
    expect(step(shoulder, 3)).toEqual([]);
  });

  it('burns fuel at credible highway rates, so a full tank covers the Hope drive at a steady pace', () => {
    for (const [carId, kmh, low, high] of [['atlas-v16', 100, 8, 22], ['atlas-v16', 250, 20, 45], ['boreal-absolut', 100, 7, 18]] as const) {
      const def = getVehicleDefinition(carId), s = createVehicleState(carId, { x: 0, y: 0, z: 0 });
      s.speedMps = kmh / 3.6;
      for (let i = 0; i < 60 / dt; i++) stepVehicle(s, { throttle: Math.max(0, Math.min(1, (kmh / 3.6 - s.speedMps) * .5 + .25)), brake: 0, steer: 0 }, {}, dt);
      const litresPer100 = (def.fuelCapacityL - s.fuelL) / (s.distanceM / 1000) * 100;
      expect(litresPer100).toBeGreaterThan(low); expect(litresPer100).toBeLessThan(high);
    }
  });

  it('runs out of drive when the tank is empty', () => {
    const s = createVehicleState('atlas-v16', { x: 0, y: 0, z: 0 }); s.fuelL = 0; s.speedMps = 20;
    for (let i = 0; i < 20 / dt; i++) stepVehicle(s, { throttle: 1, brake: 0, steer: 0 }, {}, dt);
    expect(s.speedMps).toBeLessThan(16); expect(s.fuelL).toBe(0);
  });
});
