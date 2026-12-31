/**
 * Watch mode's fuel and charging stops (G08 Controls, G06 Physics): the autopilot plans them as a driver
 * would. It measures what the car actually burns per metre at its own pace. At each modelled station
 * ahead (tools/fuel/*.json) it pulls in only when what is left would not reach the station after it, or
 * the finish, with a reserve. It then stops on the shoulder beside the pumps, waits for the fill as a
 * player has to, and merges back. Only if it runs nearly dry with no station in reach does it call the
 * mobile support vehicle.
 *
 * Where the game lets it (AutopilotContext.supportTruck), it calls the refuelling or charging truck instead
 * when it decides it needs energy, as the game plan's moving service (docs/prompt-pack 04, 24 G28): it keeps
 * driving at the truck's pace while the truck refuels it, and only falls back to a station stop when the truck
 * cannot finish the job twice in a row. It calls the truck at about a quarter tank, and picks the moment when the
 * police are about: refuelling holds the car at 90 km/h for a minute, so during a chase it waits for a gap, the
 * emptier the tank the smaller a gap it takes, down to a floor where it refuels whatever happens. With the road
 * quiet it takes the chance earlier: right after getting away, or to pass a patrol at a legal speed.
 */
import { stationAt, stationSection, stationStopOffsetM, STATION_HALF_LENGTH_M, type FuelStation, type StationService } from '../world/fuel-stations';
import { damageScore, getVehicleDefinition, worstWear, type VehicleState } from '../vehicles';
import type { WorldRoute } from '../world/route';

export const PIT_PLAN = {
  /** Share of the tank or battery it still wants on arrival at the following station or the finish. */
  reserveFraction: .1,
  /** Margin on the measured use per metre. */
  usageMargin: 1.15,
  /**
   * Use per metre assumed until it has measured 3 km: above the full-pace draw of the thirstiest car (about
   * .45 L/km for the V16 and 1.1 kWh/km for an electric car near 300 km/h).
   */
  seedFuelLPerM: .0006, seedKwhPerM: .0015,
  /** Distance the measured use is averaged over, and the slice it measures at a time. */
  averageOverM: 8000, sliceM: 250, seedUntilM: 3000,
  /** It decides about a station this far before it, which leaves time to move to the slow lane. */
  decideBeforeM: 3000,
  /** It is down to pullInMps this far before the pumps, then leaves the slow lane for the shoulder and rolls to a stop. */
  pullInFromM: 220, pullInMps: 20,
  /** Still not in the slow lane this far past pullInFromM (traffic alongside): it drives on to the next station. */
  missAfterM: 80,
  /** Seconds stopped before it asks for the fill itself (the game asks after one second). */
  askAfterS: 3,
  /** It gives up waiting for a fill after this long stopped. */
  maxWaitS: 180,
  /** Speed on the shoulder while it waits for a gap to merge back, and while it merges. */
  shoulderMps: 18, mergeMps: 25,
  /** It calls the mobile support vehicle below this share when no station is within reach. */
  supportBelowFraction: .05,
  /** With the truck: it calls it below this share, unless what is left reaches the finish with the reserve. */
  truckBelowFraction: .25,
  /** With the road quiet but the police not long behind it, and with a patrol ahead to pass at a legal speed, it takes the chance below these shares. */
  afterChaseFraction: .4, patrolFraction: .5,
  /** In a chase it waits for a gap down to this share, or enough for this distance at its own pace (slowing down and two tries of the truck), whichever is more. */
  floorFraction: .08, floorM: 6000,
  /** Seconds of quiet that are worth waiting for at truckBelowFraction: slowing down, the truck closing in, and half a tank. */
  quietS: 45,
  /** In a chase it breaks off with this much on board once the police are this many seconds away; before the truck has reached it, with more than truckBelowFraction. */
  breakOffFraction: .5, breakOffS: 8,
  /** Reserve on arrival it settles for in a chase before it stops at a station, where standing still means being caught. */
  chaseReserveFraction: .03,
  /** Truck calls that ended without a full tank before it goes back to stopping at a station. */
  truckTries: 2,
  /** With money to mind: it calls the truck only when it can pay for this share of what is missing, or below truckAnywayFraction. */
  truckPayShare: .5, truckAnywayFraction: .06,
  /** It has the car repaired once a part is this worn or this share of its durability is gone; with the truck alongside, or at the pumps, sooner. */
  repairWear: .5, repairDamage: .15, repairWearInService: .2,
} as const;

/** What a player's money buys (src/app/service-bill.ts); without it the autopilot drives as if all were free. */
export interface AutopilotMoney {
  credits: number;
  /** Price of a litre or kilowatt-hour from the truck. */
  truckEach: number;
  /** Price of putting right all damage and wear on the road. */
  repairCost: number;
}
/** What the driver can tell about the police from the road and the corner map (metres along the road, positive behind the car). */
export interface PoliceView {
  /** Units have been called: a chase is on. */
  pursued: boolean;
  /** The helicopter has the car in view, so more units come sooner. */
  airborne: boolean;
  /** Not long ago there was a chase, or offences are still on record. */
  recent: boolean;
  /** Units after the car, and patrols that are not. */
  units: readonly { gapM: number; topMps: number }[]; patrols: readonly { gapM: number }[];
}
/** Seconds before the nearest unit would be beside the car if it slowed to the truck's pace now. */
export function policeArrivalS(police: PoliceView, paceMps = 25): number {
  // Nobody on the map in a chase still means somebody is on the way.
  let soonest = !police.pursued ? Infinity : police.airborne ? 25 : 40;
  for (const unit of police.units) soonest = Math.min(soonest, unit.gapM > 0 ? unit.gapM / Math.max(4, unit.topMps * .9 - paceMps) : -unit.gapM / 20);
  return soonest;
}

const ACTIVE = ['requested', 'approaching', 'connecting', 'transferring'];
export type PitPhase = 'approach' | 'stopped' | 'leaving';

/** What this car fills up with at a station. */
export function energyService(state: Readonly<VehicleState>): StationService {
  return getVehicleDefinition(state.definitionId).propulsion === 'electric' ? 'electric' : 'fuel';
}
/** Litres or kWh left, the tank or battery size, and their ratio. */
export function energyLeft(state: Readonly<VehicleState>): { left: number; capacity: number; fraction: number } {
  const def = getVehicleDefinition(state.definitionId), electric = def.propulsion === 'electric';
  const left = electric ? state.batteryKwh : state.fuelL, capacity = electric ? def.batteryCapacityKwh : def.fuelCapacityL;
  return { left, capacity, fraction: capacity > 0 ? left / capacity : 1 };
}
/** Total litres or net kWh used so far. */
function energyUsed(state: Readonly<VehicleState>): number {
  return energyService(state) === 'electric' ? state.energyUsedKwh - state.energyRegeneratedKwh : state.fuelUsedL;
}

export class PitPlanner {
  /** The station it is pulling in at, and where it is in the stop. */
  station: FuelStation | null = null;
  phase: PitPhase | null = null;
  /** The car its fuel use was measured on. */
  private carId: string | null = null;
  private perM: number | null = null;
  private measuredM = 0;
  private slice: { startM: number; used: number } | null = null;
  private decidedThroughM = -Infinity;
  private stoppedS = 0;
  private askedS = -Infinity;
  /** It has decided to refuel from the truck (mobile service) rather than stop. */
  truckWanted = false;
  private truckFailures = 0;
  private lastServicePhase = 'idle';
  /** Low enough to refuel but holding off because of the police; and why it called the truck when it did. */
  waiting = false;
  reason: 'low' | 'gap' | 'floor' | 'quiet' | 'patrol' = 'low';
  /** The police came too close: end the truck's call now. */
  breakOff = false;

  /** Forget the stop in progress (a restore or a hand-over), but keep what it has learnt about the car. */
  reset(): void { this.station = null; this.phase = null; this.slice = null; this.decidedThroughM = -Infinity; this.stoppedS = 0; this.askedS = -Infinity; this.truckWanted = false; this.truckFailures = 0; this.lastServicePhase = 'idle'; this.waiting = false; this.breakOff = false; }

  /** What there is to spend; kept up to date by the autopilot, null where nothing costs money. */
  money: AutopilotMoney | null = null;

  /** Whether the truck is still worth calling: it has not failed truckTries times running. */
  truckUsable(): boolean { return this.truckFailures < PIT_PLAN.truckTries; }
  /** Whether it can pay the truck for enough; a station is cheaper, and nearly dry it calls the truck whatever it has. */
  private truckAffordable(state: Readonly<VehicleState>): boolean {
    const energy = energyLeft(state);
    return !this.money || this.money.credits >= PIT_PLAN.truckPayShare * (energy.capacity - energy.left) * this.money.truckEach || energy.fraction < PIT_PLAN.truckAnywayFraction;
  }
  /**
   * Whether to have the car repaired now, as the Repair key does. Fuel comes first: it keeps the price of a full tank
   * from the truck, and stops the work when it gets there.
   */
  wantsRepair(state: Readonly<VehicleState>, repairing: boolean): boolean {
    if (!this.money || state.destroyed || this.money.repairCost <= 0) return false;
    const spare = this.money.credits - energyLeft(state).capacity * this.money.truckEach;
    const worn = worstWear(state).wear, damage = damageScore(state.damage);
    // Until it is done: the next metres wear it again, which is no reason to go on.
    if (repairing) return spare > 0 && (damage > 0 || worn > .01);
    const servicing = state.service.phase === 'transferring';
    return spare >= Math.min(1000, this.money.repairCost) && (damage >= PIT_PLAN.repairDamage || (state.collapse?.coolant ?? 1) < 1 || worn >= (servicing ? PIT_PLAN.repairWearInService : PIT_PLAN.repairWear));
  }

  /**
   * Follow the truck service: a full tank ends the call, a call that ends short counts as a failure (after
   * truckTries of them it plans a station stop again). Returns whether to call the truck now.
   */
  followTruck(state: Readonly<VehicleState>, progressM: number, endM: number, police?: PoliceView): boolean {
    const service = state.service, phase = service.phase, was = this.lastServicePhase;
    this.lastServicePhase = phase;
    if (service.mode === 'mobile' && was !== phase) {
      if (phase === 'complete') { this.truckWanted = false; this.truckFailures = 0; }
      if (phase === 'cancelled' && ACTIVE.includes(was) && this.truckWanted) {
        this.truckFailures++;
        // Out of tries: back to the stations, deciding about the next one again.
        if (!this.truckUsable()) { this.truckWanted = false; this.decidedThroughM = -Infinity; }
      }
    }
    this.waiting = false; this.breakOff = false;
    if (this.station || !this.truckUsable()) return false;
    const energy = energyLeft(state);
    if (energy.capacity <= 0 || state.destroyed) return false;
    const arrivalS = police ? policeArrivalS(police) : Infinity, active = ACTIVE.includes(phase) && service.mode === 'mobile';
    if (active) {
      const enough = phase === 'transferring' || phase === 'connecting' ? PIT_PLAN.breakOffFraction : PIT_PLAN.truckBelowFraction;
      if (police?.pursued && energy.fraction > enough && arrivalS < PIT_PLAN.breakOffS) { this.breakOff = true; this.truckWanted = false; }
    } else if (!this.truckWanted) this.truckWanted = this.truckAffordable(state) && this.goodMoment(state, energy, progressM, endM, police, arrivalS);
    if (energy.fraction >= .98) this.truckWanted = false;
    return this.truckWanted && !ACTIVE.includes(phase) && service.cooldownS === 0;
  }

  /** Whether to call the truck now: how low the tank is against how much peace there is to fill it. */
  private goodMoment(state: Readonly<VehicleState>, energy: ReturnType<typeof energyLeft>, progressM: number, endM: number, police: PoliceView | undefined, arrivalS: number): boolean {
    const P = PIT_PLAN, share = energy.fraction, perM = this.usePerM(state) * P.usageMargin;
    if (energy.left >= perM * (endM - progressM) + P.reserveFraction * energy.capacity) return false;
    if (!police?.pursued) {
      this.reason = share < P.truckBelowFraction ? 'low' : police?.recent && share < P.afterChaseFraction ? 'quiet' : 'patrol';
      return share < P.truckBelowFraction || !!police?.recent && share < P.afterChaseFraction || share < P.patrolFraction && !!police?.patrols.some(p => p.gapM < -500 && p.gapM > -1100);
    }
    if (share >= P.truckBelowFraction) return false;
    const floor = Math.min(P.truckBelowFraction * .9, Math.max(P.floorFraction, perM * P.floorM / energy.capacity));
    const worthS = P.quietS * Math.max(0, (share - floor) / (P.truckBelowFraction - floor));
    this.waiting = arrivalS < worthS; this.reason = share <= floor ? 'floor' : 'gap';
    return !this.waiting;
  }

  /** Another car drinks differently (and an electric one in kWh): what was learnt on the last one does not count for it. */
  private learnsFrom(state: Readonly<VehicleState>): void {
    if (this.carId === state.definitionId) return;
    this.carId = state.definitionId; this.perM = null; this.measuredM = 0; this.slice = null;
  }

  /** Use per metre it plans with: measured, or the seed until it has measured enough. */
  usePerM(state: Readonly<VehicleState>): number {
    this.learnsFrom(state);
    const seed = energyService(state) === 'electric' ? PIT_PLAN.seedKwhPerM : PIT_PLAN.seedFuelLPerM;
    if (this.perM === null) return seed;
    return this.measuredM >= PIT_PLAN.seedUntilM ? this.perM : Math.max(seed, this.perM);
  }

  /** Measure the car's use over the distance it has driven. */
  observe(state: Readonly<VehicleState>, progressM: number): void {
    this.learnsFrom(state);
    const used = energyUsed(state);
    if (!this.slice || progressM < this.slice.startM || progressM - this.slice.startM > 4 * PIT_PLAN.sliceM) { this.slice = { startM: progressM, used }; return; }
    const distance = progressM - this.slice.startM;
    if (distance < PIT_PLAN.sliceM) return;
    const rate = Math.max(0, used - this.slice.used) / distance;
    this.perM = this.perM === null ? rate : this.perM + (rate - this.perM) * Math.min(1, distance / PIT_PLAN.averageOverM);
    this.measuredM += distance; this.slice = { startM: progressM, used };
  }

  /**
   * The station to pull in at, deciding about the next one once it is decideBeforeM ahead: it stops there when the
   * energy left would not reach the station after it, or the finish, with the reserve.
   */
  plan(state: Readonly<VehicleState>, stations: readonly FuelStation[], progressM: number, endM: number, stoppingM: number, truck = false, pursued = false): FuelStation | null {
    if (this.station) return this.station;
    // With the truck it refuels on the move (followTruck) rather than stop, unless it is short of money: the pumps are cheaper.
    if (truck && this.truckUsable() && (this.truckWanted || this.truckAffordable(state))) return null;
    const service = energyService(state), energy = energyLeft(state);
    if (energy.capacity <= 0) return null;
    const ahead = stations.filter(s => s.services.includes(service) && s.chainageM > this.decidedThroughM && s.chainageM < endM && s.chainageM - progressM >= stoppingM + 60);
    const first = ahead[0];
    if (!first || first.chainageM - progressM > PIT_PLAN.decideBeforeM) return null;
    const beyond = ahead[1]?.chainageM ?? endM;
    const need = this.usePerM(state) * PIT_PLAN.usageMargin * (beyond - progressM) + (pursued ? PIT_PLAN.chaseReserveFraction : PIT_PLAN.reserveFraction) * energy.capacity;
    this.decidedThroughM = first.chainageM;
    if (energy.left >= need) return null;
    this.station = first; this.phase = 'approach'; this.stoppedS = 0; this.askedS = -Infinity;
    return first;
  }

  /** Stop the plan for this station (missed it, or done) so it plans the next. */
  finish(): void { this.station = null; this.phase = null; this.stoppedS = 0; }

  /**
   * Advance the stop. Returns whether to ask for the stationary fill now: the game asks by itself a second after
   * the car stops beside the pumps, so this is only a retry, as a player would press the Support key.
   */
  update(state: Readonly<VehicleState>, route: WorldRoute, progressM: number, lateralM: number, elapsedS: number, dt: number): boolean {
    const station = this.station;
    if (!station) return false;
    if (this.phase === 'approach') {
      if (progressM - station.chainageM > STATION_HALF_LENGTH_M) { this.finish(); return false; }
      const beside = stationAt([station], progressM, route.sample(progressM), lateralM, energyService(state), stationSection(route.twoWayAt(progressM)));
      if (beside && Math.abs(state.speedMps) < .5) { this.phase = 'stopped'; this.stoppedS = 0; }
      return false;
    }
    if (this.phase === 'stopped') {
      this.stoppedS += dt;
      const active = ACTIVE.includes(state.service.phase);
      if (!active && (energyLeft(state).fraction >= .98 || state.service.phase === 'complete' && this.stoppedS > 1.5) || this.stoppedS > PIT_PLAN.maxWaitS) { this.phase = 'leaving'; return false; }
      if (!active && this.stoppedS >= PIT_PLAN.askAfterS && state.service.cooldownS === 0 && elapsedS - this.askedS > 5) { this.askedS = elapsedS; return true; }
    }
    return false;
  }

  /** Lateral offset of the stopping place beside the pumps. */
  stopOffsetM(route: WorldRoute, widthM: number): number {
    return this.station ? stationStopOffsetM(route.sample(this.station.chainageM), widthM, stationSection(route.twoWayAt(this.station.chainageM))) : 0;
  }

  /** Nearly dry with no station it can still reach: time for the mobile support vehicle. */
  wantsSupport(state: Readonly<VehicleState>, stations: readonly FuelStation[], progressM: number, endM: number): boolean {
    const energy = energyLeft(state);
    if (state.destroyed || energy.capacity <= 0 || energy.fraction >= PIT_PLAN.supportBelowFraction || state.service.cooldownS > 0 || ACTIVE.includes(state.service.phase)) return false;
    if (this.phase === 'stopped') return false;
    const service = energyService(state), next = stations.find(s => s.services.includes(service) && s.chainageM >= progressM - STATION_HALF_LENGTH_M && s.chainageM < endM);
    return !next || energy.left < this.usePerM(state) * (next.chainageM - progressM);
  }
}
