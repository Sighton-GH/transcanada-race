import type { GridRoute } from '../ai/start-grid';
import type { VehicleState } from '../vehicles';
import { carAt } from './jump';
import type { CampaignState } from './types';

/** Work on the restored copy. Back up before a closure or a fast approaching
 * car without awarding distance or moving any racer or police unit. */
export function checkpointStart(run: CampaignState, saved: VehicleState, route: GridRoute, closed: (m: number) => boolean) {
  const actors = [...run.rivals, ...(run.worldActors?.ground ?? [])];
  const unsafe = (m: number) => closed(m) || closed(m + 10) || closed(Math.max(0, m - 10)) ||
    actors.some(a => {
      const gap = (m - a.progressM) * ('direction' in a ? a.direction : 1);
      const speed = Math.max(0, a.vehicle.speedMps);
      return gap > -15 && gap < 25 + speed * 2 + speed ** 2 / 8;
    });
  let m = run.progressM;
  while (m > 0 && unsafe(m)) m = Math.max(0, m - 10);
  run.progressM = m;
  run.traffic.agents = run.traffic.agents.filter(a => Math.abs(a.progressM - m) > 350);
  if (run.worldActors) run.worldActors.ground = run.worldActors.ground.filter(a => a.kind === "police" || Math.abs(a.progressM - m) > 350);
  const car = carAt(saved, route, m);
  for (const key of ['fuelL', 'batteryKwh', 'nitro', 'nitroCooldownS', 'temperatureC', 'brakeTemperatureC'] as const) car[key] = saved[key];
  run.checkpointHold = true;
  return car;
}
