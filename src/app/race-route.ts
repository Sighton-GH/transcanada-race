/**
 * The race as one stage over the joined race route (src/world/race-world.ts): the route
 * metadata of the section the player is on, and how saves of the separate Horseshoe Bay to
 * Hope drive carry over to it.
 */
import { DIVIDED_FREEWAY_LANES, type TrafficLane } from '../ai/traffic';
import { trafficPerKm } from '../ai/traffic-density';
import type { CampaignState, RouteMetadata } from '../race';
import { raceSectionAt, racePlaces, RACE_SECTIONS, type RaceLeg, type RaceSection } from '../race/legs';
import type { GameSnapshot } from '../storage';
import type { VehicleState } from '../vehicles';
import { LocalFrame, type RigidFrameTransform } from '../world/geodesy';
import type { WorldRoute } from '../world/route';
import { postedSpeedAt } from '../world/road-signs';

/** Browser save store of the one-stage race. */
export const RACE_SAVE_STORE = 'transcanada-race-saves-v2';
/** Where the Horseshoe Bay to Hope drive kept its saves before the stages were joined. */
export const HOPE_DRIVE_SAVE_STORE = 'transcanada-race-handoff-pilot-saves';

/** The two lanes of a two-way leg at its typical posted limit (modelled). */
export function twoWayLanes(leg: Pick<RaceLeg, 'roadSpeedKmh'>): readonly TrafficLane[] {
  const speed = leg.roadSpeedKmh / 3.6;
  return [{ id: 0, direction: 1, speedLimitMps: speed, widthM: 3.6 }, { id: 1, direction: -1, speedLimitMps: speed, widthM: 3.6 }];
}

/**
 * Route metadata on the section at `progressM`: its region, posted speed and lane model (the
 * divided freeway to Hope, the two-way highway beyond), with every place checkpoint and story
 * chapter of the whole race.
 */
export function raceMetadata(base: RouteMetadata, progressM: number, sections: readonly RaceSection[] = RACE_SECTIONS): RouteMetadata {
  const section = raceSectionAt(progressM, sections), leg = section.leg;
  const roadSpeedAt = (m: number) => {
    const at = raceSectionAt(m, sections);
    return postedSpeedAt(at.leg.routeId, m - at.offsetM) / 3.6;
  };
  const chapters = sections.filter(s => s.leg.chapter).map(s => ({ id: s.leg.chapter!, startM: Math.max(1, s.startM + 1) }));
  return {
    ...base, roadSpeedAt, trafficPerKm: trafficPerKm(progressM, sections), region: leg.region, roadSpeedMps: roadSpeedAt(progressM),
    placeCheckpoints: racePlaces(sections).map(place => ({ id: place.id, name: place.name, startM: place.startM })),
    ...(chapters.length ? { chapters } : {}),
    trafficLanes: leg.road === 'two-way' ? twoWayLanes(leg) : DIVIDED_FREEWAY_LANES,
  };
}

function moveVehicle(vehicle: VehicleState, transform: RigidFrameTransform): void {
  vehicle.position = transform.point(vehicle.position);
  if (vehicle.rotation) vehicle.rotation = { ...transform.rotation(vehicle.rotation) };
  if (vehicle.angularVelocity) vehicle.angularVelocity = transform.direction(vehicle.angularVelocity);
  vehicle.heading = turnHeading(vehicle.heading, transform);
  // Trailer centres and rotations are relative to the tractor, but both
  // velocity triples are in world coordinates (17 scalars per unit).
  const poses = vehicle.trailerPoses;
  if (poses) for (let k = 0, i = 0; k + 16 < poses.length; k += 17, i++) {
    const v = transform.direction({ x: poses[k + 7]!, y: poses[k + 8]!, z: poses[k + 9]! });
    const w = transform.direction({ x: poses[k + 10]!, y: poses[k + 11]!, z: poses[k + 12]! });
    poses[k + 7] = v.x; poses[k + 8] = v.y; poses[k + 9] = v.z;
    poses[k + 10] = w.x; poses[k + 11] = w.y; poses[k + 12] = w.z;
    if (vehicle.hitches && vehicle.hitches.length > 2 * i + 3) vehicle.hitches[2 * i + 3] = w.y;
  }
  // The support truck beside it (stations written before it was saved have none).
  const truck = vehicle.service?.truck;
  if (truck) {
    const at = transform.point({ x: truck.x, y: truck.y, z: truck.z });
    truck.x = at.x; truck.y = at.y; truck.z = at.z; truck.heading = turnHeading(truck.heading, transform);
    if (truck.rotation) truck.rotation = { ...transform.rotation(truck.rotation) };
  }
}
function turnHeading(heading: number, transform: RigidFrameTransform): number {
  const forward = transform.direction({ x: Math.sin(heading), y: 0, z: Math.cos(heading) });
  return Math.atan2(forward.x, forward.z);
}

/**
 * A save of the Horseshoe Bay to Hope drive, as a save of the one-stage race: the same chainage
 * (the Hope package starts the race route), its cars moved from the Hope package's frame into
 * the race route's. A run that had already finished at Hope carries on from Water Avenue.
 */
export function migrateHopeSave<T extends Omit<GameSnapshot<VehicleState>, 'recovery'> & { recovery?: Omit<GameSnapshot<VehicleState>, 'recovery'> }>(
  snapshot: T, hopeRoute: WorldRoute, race: { route: WorldRoute; routeHash: string }): T {
  const out = structuredClone(snapshot);
  const transform = new LocalFrame(hopeRoute.data.origin).transformTo(race.route.frame);
  const convert = (item: Omit<GameSnapshot<VehicleState>, 'recovery'>) => {
    if (item.datasetId !== hopeRoute.id) throw new Error('Not a save of the Horseshoe Bay to Hope drive');
    item.datasetId = race.route.id; item.routeHash = race.routeHash;
    const c: CampaignState = item.campaign;
    c.datasetId = c.datasetId === null ? null : race.route.id; c.routeHash = c.routeHash === null ? null : race.routeHash;
    moveVehicle(item.vehicle, transform);
    for (const rival of c.rivals) {
      moveVehicle(rival.vehicle, transform);
      if (rival.status === 'finished') rival.status = 'racing';
      rival.finishTimeS = null;
    }
    // Traffic, police and the helicopter on the road round them come along.
    for (const actor of c.worldActors?.ground ?? []) moveVehicle(actor.vehicle, transform);
    const air = c.worldActors?.helicopter;
    if (air) {
      air.position = transform.point(air.position); air.home = transform.point(air.home);
      air.velocity = transform.direction(air.velocity); air.heading = turnHeading(air.heading, transform);
    }
    // Debris and displaced props are recorded in the route's world frame,
    // like the player, not in a trailer or model's relative coordinates.
    const surroundings = c.surroundings;
    if (surroundings) {
      // Wall scars are absolute route points with horizontal strike vectors.
      surroundings.walls = surroundings.walls.map(hit => {
        const n = transform.direction({ x: hit.nx, y: 0, z: hit.nz });
        return { ...hit, ...transform.point(hit), nx: n.x, nz: n.z };
      });
      if (surroundings.cargo) surroundings.cargo = surroundings.cargo.map(p => ({
        ...p, ...transform.point(p), q: transform.rotation(p.q),
        ...(p.velocity && { velocity: transform.direction(p.velocity) }),
        ...(p.spin && { spin: transform.direction(p.spin) }),
      }));
      surroundings.props = surroundings.props.map(([id, p]) => [id, {
        ...p, at: transform.point(p.at), turn: transform.rotation(p.turn),
        ...(p.velocity && { velocity: transform.direction(p.velocity) }),
        ...(p.spin && { spin: transform.direction(p.spin) }),
      }]);
    }
    if (c.status === 'finale' || c.status === 'finished') { c.status = 'racing'; c.finishTimeS = null; c.finishRank = null; }
    item.globalPosition = race.route.frame.toGlobal(item.vehicle.position);
  };
  convert(out);
  if (out.recovery) convert(out.recovery);
  return out;
}

/** A race save made before the route gained sections names an earlier route identity: bring it up to date. */
export function adoptRouteHash<T extends Omit<GameSnapshot<VehicleState>, 'recovery'> & { recovery?: Omit<GameSnapshot<VehicleState>, 'recovery'> }>(snapshot: T, routeHashes: readonly string[]): T {
  const current = routeHashes.at(-1)!;
  const known = (hash: string | null) => hash === null || routeHashes.includes(hash);
  for (const item of [snapshot, snapshot.recovery].filter((v): v is Omit<GameSnapshot<VehicleState>, 'recovery'> => !!v)) {
    if (!known(item.routeHash) || !known(item.campaign.routeHash)) throw new Error('This save is from another version of the race route');
  }
  const out = structuredClone(snapshot);
  for (const item of [out, out.recovery].filter((v): v is Omit<GameSnapshot<VehicleState>, 'recovery'> => !!v)) {
    item.routeHash = current;
    if (item.campaign.routeHash !== null) item.campaign.routeHash = current;
  }
  return out;
}
