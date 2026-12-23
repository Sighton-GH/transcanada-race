import { describe, expect, it } from 'vitest';
import { plausibleProgressStep } from '../src/ai/physical-agents';
import { createCampaign, stepCampaign } from '../src/race';
import { VEHICLE_FIXED_DT as dt } from '../src/vehicles';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { WorldRoute, type RouteCoordinate } from '../src/world/route';

// D03 Race progress. A synthetic road; test geometry only.
function vertexRoad(): WorldRoute {
  const origin = { lat: 49.3, lon: -123.1, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
  let chainage = 0, x = 0, z = 0, heading = 0;
  for (let s = 0; s <= 2000; s += 10) {
    if (s > 0) { if (s === 1000) heading += .4; x += Math.sin(heading) * 10; z += Math.cos(heading) * 10; }
    const geo = frame.toGlobal({ x, y: 0, z });
    if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
    points.push({ ...geo, chainage, width: 9.2, sourceId: 'synthetic-vertex-fixture' });
  }
  return new WorldRoute({ schemaVersion: 1, id: 'synthetic-vertex', title: 'Synthetic vertex fixture', fullRouteComplete: false, elevationStatus: 'flat test fixture', sourceIds: ['synthetic-vertex-fixture'], origin, points });
}

describe('race progress through a sharp road vertex', () => {
  it('keeps counting for a fast car on the outside lane, and still refuses a leap along the road', () => {
    // One vertex of the source line turns 0.4 rad: 5 m out, the nearest point on the centre line steps 2 m.
    const route = vertexRoad(), meta = { id: route.id, hash: 'x', lengthM: route.length, availableLengthM: route.length, complete: false, progressIsContinuous: true, region: 'Test', roadSpeedMps: 28, servicePointsM: [] };
    const campaign = createCampaign({ carId: 'atlas-v16', mode: 'free-drive', seed: 1 }); campaign.progressM = campaign.validatedProgressM = 995;
    const step = (progressM: number, progressStepM?: number) => stepCampaign(campaign, dt, { progressM, progressStepM, speedMps: 80, distanceDeltaM: 80 * dt }, meta);
    step(997.2); expect(campaign.progressM).toBe(995);
    step(997.2, plausibleProgressStep(route, 995, -5, 80)); expect(campaign.progressM).toBeCloseTo(997.2, 6);
    step(1040, plausibleProgressStep(route, 997.2, -5, 80)); expect(campaign.progressM).toBeCloseTo(997.2, 6);
  });
});
