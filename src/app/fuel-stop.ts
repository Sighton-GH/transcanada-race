/**
 * Pulling in for fuel or a charge at a modelled station stop (tools/fuel/*.json). Stopping on the
 * shoulder beside the pumps for a second starts the stationary transfer by itself, as pulling up to
 * a pump would; the Support key still asks for it at once. Leaving before it is full cancels it.
 */
import { DRIVER_CANCELLED, getVehicleDefinition, requestService, type VehicleState } from '../vehicles';
import { fillPriceText } from './service-bill';
import { stationAt, stationHint, stationLabel, stationSection, type FuelStation } from '../world/fuel-stations';
import type { RouteSample } from '../world/route';

/** What the HUD says when no stop ahead sells a charge: the truck brings one. It carries no price, so the interface
 * keeps it out of the "· $X TO FILL" suffix it adds to a station line. */
export const NO_CHARGER_AHEAD = 'NO CHARGER AHEAD · CALL THE CHARGING TRUCK';
/** Seconds stopped beside the pumps before the transfer starts by itself. */
export const AUTO_SERVICE_DELAY_S = 1;
const ACTIVE = ['requested', 'approaching', 'connecting', 'transferring'];

export class FuelStop {
  private stoppedS = 0;
  private lastStationId: string | null = null;
  /** `undivided`: the stops stand beside a two-way undivided road (Highway 1 beyond Hope); on a
   * joined race route, whether the road at a chainage is. */
  constructor(readonly stations: readonly FuelStation[], private readonly undivided: boolean | ((chainageM: number) => boolean) = false) {}
  private twoWay(chainageM: number): boolean { return typeof this.undivided === 'function' ? this.undivided(chainageM) : this.undivided; }
  /** The station whose stop contains this position while the car is (nearly) stopped there. */
  station(vehicle: Readonly<VehicleState>, position: { chainage: number; lateral: number; sample: Pick<RouteSample, 'width'> }): FuelStation | null {
    if (Math.abs(vehicle.speedMps) >= .5) return null;
    const def = getVehicleDefinition(vehicle.definitionId);
    return stationAt(this.stations, position.chainage, position.sample, position.lateral, def.propulsion === 'electric' ? 'electric' : 'fuel', stationSection(this.twoWay(position.chainage)));
  }
  /** Call once per fixed step. Returns a message for the driver when a transfer starts. */
  update(vehicle: VehicleState, position: { chainage: number; lateral: number; sample: Pick<RouteSample, 'width'> }, dt: number): string | null {
    const station = this.station(vehicle, position);
    this.stoppedS = station ? this.stoppedS + dt : 0;
    if (!station) { this.lastStationId = null; return null; }
    // A fill cut short by the car rolling starts again once it stands still; one the driver cancelled does not.
    if (vehicle.service.phase === 'cancelled') this.lastStationId = vehicle.service.reason === DRIVER_CANCELLED ? station.id : null;
    if (this.stoppedS < AUTO_SERVICE_DELAY_S || ACTIVE.includes(vehicle.service.phase) || this.lastStationId === station.id) return null;
    const def = getVehicleDefinition(vehicle.definitionId);
    const fraction = def.propulsion === 'electric' ? vehicle.batteryKwh / def.batteryCapacityKwh : vehicle.fuelL / def.fuelCapacityL;
    // One automatic fill per visit; a full tank needs nothing, and a cooldown is waited out.
    if (fraction <= .98 && vehicle.service.cooldownS > 0) return null;
    this.lastStationId = station.id;
    const price = fillPriceText(vehicle, false);
    if (fraction > .98 || !requestService(vehicle, 'stationary')) return null;
    return `${def.propulsion === 'electric' ? 'Charging' : 'Filling up'} at ${station.exit ? `${stationLabel(station)}, ${station.place}` : stationLabel(station)}: ${price}. Stay stopped until it is full.`;
  }
  /**
   * Whether the car stands on its brakes at the pumps without a pedal: most stops are on a slope, where a car let go
   * rolls away and loses the fill. The throttle always lets go; the brake key selects reverse once nothing is left to fill.
   */
  holds(vehicle: Readonly<VehicleState>, atStation: boolean, pedals: { throttle: number; brake: number }): boolean {
    if (!atStation || pedals.throttle >= .05 || !this.stations.length) return false;
    const filling = vehicle.service.mode === 'stationary' && ACTIVE.includes(vehicle.service.phase);
    return filling || this.lastStationId === null || pedals.brake < .05;
  }
  /** HUD text about the next stop for this car, e.g. "FUEL 12.4 KM · EXIT 58". */
  /** The next stop that sells this car's energy; an electric car with none ahead is told about the truck instead (D33). */
  hint(vehicle: Readonly<VehicleState>, chainageM: number): string | null {
    const def = getVehicleDefinition(vehicle.definitionId), electric = def.propulsion === 'electric';
    const next = stationHint(this.stations, chainageM, electric ? 'electric' : 'fuel');
    return next ?? (electric ? NO_CHARGER_AHEAD : null);
  }
}
