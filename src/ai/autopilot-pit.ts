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
 * cannot finish the job twice in a row.
 */
import { stationAt, stationSection, stationStopOffsetM, STATION_HALF_LENGTH_M, type FuelStation, type StationService } from '../world/fuel-stations';
import { getVehicleDefinition, type VehicleState } from '../vehicles';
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
  /** With the truck: it calls it between stations below this share when the energy left would not reach the next one, or the finish, with the reserve. */
  truckBelowFraction: .35,
  /** Truck calls that ended without a full tank before it goes back to stopping at a station. */
  truckTries: 2,
} as const;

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

  /** Forget the stop in progress (a restore or a hand-over), but keep what it has learnt about the car. */
  reset(): void { this.station = null; this.phase = null; this.slice = null; this.decidedThroughM = -Infinity; this.stoppedS = 0; this.askedS = -Infinity; this.truckWanted = false; this.truckFailures = 0; this.lastServicePhase = 'idle'; }

  /** Whether the truck is still worth calling: it has not failed truckTries times running. */
  truckUsable(): boolean { return this.truckFailures < PIT_PLAN.truckTries; }

  /**
   * Follow the truck service: a full tank ends the call, a call that ends short counts as a failure (after
   * truckTries of them it plans a station stop again). Returns whether to call the truck now.
   */
  followTruck(state: Readonly<VehicleState>, stations: readonly FuelStation[], progressM: number, endM: number): boolean {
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
    if (this.station || !this.truckUsable()) return false;
    const energy = energyLeft(state);
    if (energy.capacity <= 0 || state.destroyed) return false;
    if (!this.truckWanted && energy.fraction < PIT_PLAN.truckBelowFraction) {
      // Between stations: call it once what is left would not reach the next station, or the finish, with the reserve.
      const service = energyService(state), next = stations.find(s => s.services.includes(service) && s.chainageM > progressM && s.chainageM < endM)?.chainageM ?? endM;
      if (energy.left < this.usePerM(state) * PIT_PLAN.usageMargin * (next - progressM) + PIT_PLAN.reserveFraction * energy.capacity) this.truckWanted = true;
    }
    if (energy.fraction >= .98) this.truckWanted = false;
    return this.truckWanted && !ACTIVE.includes(phase) && service.cooldownS === 0;
  }

  /** Use per metre it plans with: measured, or the seed until it has measured enough. */
  usePerM(state: Readonly<VehicleState>): number {
    const seed = energyService(state) === 'electric' ? PIT_PLAN.seedKwhPerM : PIT_PLAN.seedFuelLPerM;
    if (this.perM === null) return seed;
    return this.measuredM >= PIT_PLAN.seedUntilM ? this.perM : Math.max(seed, this.perM);
  }

  /** Measure the car's use over the distance it has driven. */
  observe(state: Readonly<VehicleState>, progressM: number): void {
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
  plan(state: Readonly<VehicleState>, stations: readonly FuelStation[], progressM: number, endM: number, stoppingM: number, truck = false): FuelStation | null {
    if (this.station) return this.station;
    if (truck && this.truckWanted) return null;
    const service = energyService(state), energy = energyLeft(state);
    if (energy.capacity <= 0) return null;
    const ahead = stations.filter(s => s.services.includes(service) && s.chainageM > this.decidedThroughM && s.chainageM < endM && s.chainageM - progressM >= stoppingM + 60);
    const first = ahead[0];
    if (!first || first.chainageM - progressM > PIT_PLAN.decideBeforeM) return null;
    const beyond = ahead[1]?.chainageM ?? endM;
    const need = this.usePerM(state) * PIT_PLAN.usageMargin * (beyond - progressM) + PIT_PLAN.reserveFraction * energy.capacity;
    this.decidedThroughM = first.chainageM;
    if (energy.left >= need) return null;
    // With the truck: refuel on the move rather than stop.
    if (truck && this.truckUsable()) { this.truckWanted = true; return null; }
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
