import type { Vec3 } from '../world/geodesy';
import type { CampaignState, RouteMetadata } from './types';

export interface CalgaryBoardingBay {
  /** Expected vehicle centre at rest, in the active physical frame. */
  centre: Vec3;
  heading: number;
}

export interface CalgaryArrival {
  centre: Vec3;
  /** Physical linear velocity in the same frame as the bay, in metres per second. */
  velocity: Vec3;
  groundedWheels: number;
  destroyed: boolean;
  /** Informational since round 6: a damaged car that still drives may board; only a totalled one may not. */
  damaged: boolean;
}

export function hasCalgaryRouteCoverage(state: Pick<CampaignState, 'mode' | 'datasetId' | 'routeHash' | 'validatedProgressM'>, route: RouteMetadata): boolean {
  const { lengthM, availableLengthM } = route;
  return state.mode === 'campaign' && route.complete === true && route.progressIsContinuous === true
    && !!route.id && !!route.hash && state.datasetId === route.id && state.routeHash === route.hash
    && Number.isFinite(lengthM) && lengthM > .5 && availableLengthM === lengthM
    && Number.isFinite(state.validatedProgressM) && state.validatedProgressM >= lengthM - .5 && state.validatedProgressM <= lengthM;
}

/** A fictional destination interaction, not a real airport procedure. */
export function canBoardCalgaryFlight(
  state: Pick<CampaignState, 'mode' | 'status' | 'paused' | 'validatedProgressM' | 'datasetId' | 'routeHash'>,
  route: RouteMetadata,
  bay: CalgaryBoardingBay,
  car: CalgaryArrival,
): boolean {
  if (state.status !== 'finale' || state.paused || !hasCalgaryRouteCoverage(state, route)
      || car.destroyed || car.groundedWheels !== 4) return false;
  const { centre, heading } = bay;
  const dx = car.centre.x - centre.x, dy = car.centre.y - centre.y, dz = car.centre.z - centre.z;
  const speedMps = Math.hypot(car.velocity.x, car.velocity.y, car.velocity.z);
  if (![heading, dx, dy, dz, speedMps].every(Number.isFinite) || speedMps >= .15) return false;
  const lateral = dx * Math.cos(heading) - dz * Math.sin(heading);
  const forward = dx * Math.sin(heading) + dz * Math.cos(heading);
  return Math.abs(lateral) <= 2.5 && Math.abs(forward) <= 4 && Math.abs(dy) <= 1;
}
