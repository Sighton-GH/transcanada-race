import type { Page } from '@playwright/test';
import type { TransCanadaGame } from '../../src/app/game';
import { DEFAULT_BINDINGS as keys } from '../../src/app/settings';
import { getVehicleDefinition } from '../../src/vehicles';
import { HOPE_SCORING_CHAINAGE_M, type WorldRoute } from '../../src/world/route';

type Telemetry = ReturnType<TransCanadaGame['driveTelemetry']>;
type DriveOutcome = 'target-reached' | 'paused' | 'stalled' | 'timed-out';

export interface HopeLiveDriveSample extends Telemetry {
  wallMs: number;
  chainageM: number;
  lateralM: number;
  headingErrorRad: number;
  targetSpeedMps: number;
  keys: string[];
  nearby: NearbyVehicle[];
  impact?: Pick<ReturnType<TransCanadaGame['diagnostics']>, 'impactCount' | 'lastImpact'>;
}

export interface HopeLiveDriveOptions {
  targetM: number;
  timeoutMs: number;
  maxSpeedMps?: number;
  /** Positive values choose the travelling right lane. */
  laneOffsetM?: number;
  onSample?: (sample: HopeLiveDriveSample) => void | Promise<void>;
}

export interface HopeLiveDriveResult {
  outcome: DriveOutcome;
  first: HopeLiveDriveSample;
  last: HopeLiveDriveSample;
  samples: number;
  maxProgressM: number;
}

interface NearbyVehicle {
  id: string;
  chainageM: number;
  lateralM: number;
  speedMps: number;
  lateralSpeedMps: number;
  widthM: number;
  lengthM: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const wrappedAngle = (value: number) => Math.atan2(Math.sin(value), Math.cos(value));

function gradeLimits(route: WorldRoute, maximum: number): Float32Array {
  const limits = new Float32Array(Math.ceil(route.length) + 1).fill(maximum);
  let lastGrade = 0;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1]!, b = route.points[i]!;
    const grade = (b.y - a.y) / (b.chainage - a.chainage);
    const change = Math.abs(grade - lastGrade);
    lastGrade = grade;
    if (change < .035) continue;
    const limit = change > .1 ? 7 : 12;
    for (let m = Math.max(0, Math.floor(a.chainage) - 110); m < Math.min(limits.length, a.chainage + 10); m++) {
      limits[m] = Math.min(limits[m]!, limit);
    }
  }
  return limits;
}

async function nearbyVehicles(page: Page, route: WorldRoute, at: Telemetry): Promise<NearbyVehicle[]> {
  const actors = await page.evaluate(progressM => {
    const { campaign } = window.__tcr.snapshot();
    const near = (stationM: number) => Math.abs(stationM - progressM) < 180;
    const pose = (id: string, stationM: number, state: (typeof campaign.rivals)[number]['vehicle']) => ({
      id, stationM, position: state.position, heading: state.heading, speedMps: state.speedMps,
      lateralSpeedMps: state.lateralSpeedMps, definitionId: state.definitionId,
    });
    return [
      ...campaign.rivals.filter(rival => rival.status !== 'queued' && near(rival.progressM)).map(rival => pose(rival.id, rival.progressM, rival.vehicle)),
      ...(campaign.worldActors?.ground ?? []).filter(actor => near(actor.progressM)).map(actor => pose(actor.id, actor.progressM, actor.vehicle)),
    ];
  }, at.progressM);
  return actors.flatMap(actor => {
    const { position, stationM, heading, speedMps } = actor;
    const projection = route.project(position.x, position.z, stationM, 45);
    if (Math.abs(projection.chainage - stationM) > 15 || projection.distance > projection.sample.width / 2 + 3) return [];
    const vehicle = getVehicleDefinition(actor.definitionId);
    const delta = heading - projection.sample.heading;
    return [{ id: actor.id, chainageM: projection.chainage, lateralM: projection.lateral,
      speedMps: speedMps * Math.cos(delta) - actor.lateralSpeedMps * Math.sin(delta),
      lateralSpeedMps: speedMps * Math.sin(delta) + actor.lateralSpeedMps * Math.cos(delta),
      widthM: vehicle.widthM, lengthM: vehicle.lengthM }];
  });
}

/** Sends real keyboard input and returns at the first pause or configured limit. */
export async function driveHopeRace(page: Page, route: WorldRoute, options: HopeLiveDriveOptions): Promise<HopeLiveDriveResult> {
  const {targetM, timeoutMs, maxSpeedMps = 22, laneOffsetM = 1.65, onSample} = options;
  if (![targetM, timeoutMs, maxSpeedMps, laneOffsetM].every(Number.isFinite) ||
      targetM <= 0 || targetM > Math.min(route.length, HOPE_SCORING_CHAINAGE_M) || timeoutMs <= 0 || maxSpeedMps <= 0) {
    throw new Error('Invalid Hope browser drive targets');
  }
  const limits = gradeLimits(route, maxSpeedMps);
  const held = new Set<string>();
  async function setKeys(wanted: string[]): Promise<void> {
    for (const code of held) {
      if (wanted.includes(code)) continue;
      await page.keyboard.up(code);
      held.delete(code);
    }
    for (const code of wanted) {
      if (held.has(code)) continue;
      await page.keyboard.down(code);
      held.add(code);
    }
  }
  // A race starts with a countdown (src/race/race-start.ts): the car cannot move before GO.
  for (const until = performance.now() + 30_000; !(await page.evaluate(() => window.__tcr.driveTelemetry().raceStart.started));) {
    if (performance.now() > until) throw new Error('The race start countdown did not reach GO');
    await page.waitForTimeout(50);
  }
  const finish = targetM === HOPE_SCORING_CHAINAGE_M;
  const startsAt = performance.now();
  let first: HopeLiveDriveSample | undefined, lastReported = -Infinity, samples = 0;
  let maxProgressM = 0, movementM = 0, lastAdvanceMs = 0, lastActorReadMs = -Infinity, lastImpactReadMs = -Infinity;
  let actors: NearbyVehicle[] = [];
  const report = async (sample: HopeLiveDriveSample) => {
    await onSample?.(sample);
    samples++;
    lastReported = sample.wallMs;
  };
  try {
    for (;;) {
      const state = await page.evaluate(() => window.__tcr.driveTelemetry());
      const wallMs = performance.now() - startsAt;
      const car = getVehicleDefinition(state.definitionId);
      const p = route.project(state.x, state.z, state.progressM, 150);
      const speed = Math.max(0, state.speedMps);
      const tight = p.chainage > 24665 && p.chainage < 24735;
      const lookahead = tight ? 5 : Math.max(8, 7 + speed * .62);
      const target = route.sample(p.chainage + lookahead);
      const laneLimit = Math.max(0, target.width / 2 - car.widthM / 2 - .35);
      // Centre the car through the two adjoining right-angle bends observed in the headless route drive.
      const tightLane = clamp(Math.max(24665 - p.chainage, p.chainage - 24735) / 45, 0, 1);
      const lane = clamp(laneOffsetM, -laneLimit, laneLimit) * tightLane;
      const dx = target.x + Math.cos(target.heading) * lane - state.x;
      const dz = target.z - Math.sin(target.heading) * lane - state.z;
      const headingErrorRad = wrappedAngle(Math.atan2(dx, dz) - state.heading);
      const curvature = 2 * (dx * Math.cos(state.heading) - dz * Math.sin(state.heading)) / Math.max(4, dx * dx + dz * dz);
      const desired = Math.atan(car.wheelbaseM * curvature) - clamp(Math.atan2(state.lateralSpeedMps, Math.max(5, speed)) * .22, -.07, .07);
      const correction = desired - state.steeringAngleRad;

      let targetSpeedMps = limits[Math.floor(p.chainage)]!;
      // The departure keyboard smoke uses the same 40 km/h limit on the opening turns.
      if (p.chainage < 500) targetSpeedMps = Math.min(targetSpeedMps, 40 / 3.6);
      if (p.chainage > 24570 && p.chainage < 24740) targetSpeedMps = Math.min(targetSpeedMps, 4);
      if (finish && p.chainage > targetM - 150) targetSpeedMps = Math.min(targetSpeedMps, 9);
      if (Math.abs(headingErrorRad) > .65 || Math.abs(state.lateralSpeedMps) > 2) targetSpeedMps = Math.min(targetSpeedMps, 3);
      const preview = clamp(speed * speed / 5 + 20, 30, 110);
      const cornerLimit = (curve: number, distance: number) => Math.sqrt(3 / Math.max(.0001, curve) + 4 * Math.max(0, distance - 9));
      targetSpeedMps = Math.min(targetSpeedMps, cornerLimit(Math.abs(curvature), 0));
      for (let distance = 5; distance <= preview; distance += 5) {
        const a = route.sample(p.chainage + distance - 4), b = route.sample(p.chainage + distance + 4);
        const curve = Math.abs(wrappedAngle(b.heading - a.heading)) / Math.max(1, b.chainage - a.chainage);
        targetSpeedMps = Math.min(targetSpeedMps, cornerLimit(curve, distance));
      }
      if (!state.paused && wallMs - lastActorReadMs >= 350) {
        actors = await nearbyVehicles(page, route, state);
        lastActorReadMs = wallMs;
      }
      for (const actor of actors) {
        const separation = actor.chainageM - p.chainage;
        if (separation <= 0) continue;
        const lateralLimit = (car.widthM + actor.widthM) / 2 + .35;
        const projectedLateral = actor.lateralM + clamp(actor.lateralSpeedMps, -3, 3) * .65;
        if (Math.min(Math.abs(actor.lateralM - p.lateral), Math.abs(projectedLateral - lane)) > lateralLimit) continue;
        const gap = separation - (car.lengthM + actor.lengthM) / 2;
        targetSpeedMps = Math.min(targetSpeedMps, Math.max(0, actor.speedMps + (gap - 4 - speed * 1.4) * .38));
      }

      if (state.progressM > movementM + 1) {
        movementM = state.progressM;
        lastAdvanceMs = wallMs;
      }
      maxProgressM = Math.max(maxProgressM, state.progressM);
      const outcome: DriveOutcome | null = state.paused ? 'paused'
        : !finish && state.progressM >= targetM ? 'target-reached'
        : wallMs >= timeoutMs ? 'timed-out'
        : wallMs - lastAdvanceMs >= 30_000 && !(finish && p.chainage >= targetM) ? 'stalled' : null;
      const finishing = finish && p.chainage >= targetM;
      const wanted: string[] = [];
      if (!outcome && !finishing) {
        if (desired > .01 && correction > .015) wanted.push(keys.right);
        if (desired < -.01 && correction < -.015) wanted.push(keys.left);
        if (speed < targetSpeedMps - .22) wanted.push(keys.throttle);
        if (speed > targetSpeedMps + .7 || targetSpeedMps < .15) wanted.push(keys.brake);
      }
      await setKeys(wanted);
      let impact: HopeLiveDriveSample['impact'];
      if (Math.abs(state.lateralSpeedMps) > 2 && wallMs - lastImpactReadMs >= 500) {
        lastImpactReadMs = wallMs;
        impact = await page.evaluate(() => {
          const {impactCount, lastImpact} = window.__tcr.diagnostics() as ReturnType<TransCanadaGame['diagnostics']>;
          return {impactCount, lastImpact};
        });
      }
      const sample: HopeLiveDriveSample = {...state, wallMs, chainageM: p.chainage, lateralM: p.lateral,
        headingErrorRad, targetSpeedMps, keys: wanted, nearby: actors.filter(actor => Math.abs(actor.chainageM - p.chainage) < 45).slice(0, 8),
        ...(impact ? {impact} : {})};
      first ??= sample;
      if (wallMs - lastReported >= 1000 || outcome || impact) await report(sample);
      if (outcome) return {outcome, first, last: sample, samples, maxProgressM};
      await page.waitForTimeout(50);
    }
  } finally {
    if (!page.isClosed()) await setKeys([]);
  }
}
