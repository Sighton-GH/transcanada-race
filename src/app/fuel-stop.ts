/**
 * Pulling in for fuel or a charge at a modelled station stop (tools/fuel/*.json). Stopping on the
 * shoulder beside the pumps for a second starts the stationary transfer by itself, as pulling up to
 * a pump would; the Support key still asks for it at once. Leaving before it is full cancels it.
 */
import { getVehicleDefinition, requestService, type VehicleState } from '../vehicles';
import { stationAt, stationHint, stationLabel, stationSection, type FuelStation } from '../world/fuel-stations';
import type { RouteSample } from '../world/route';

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
    if (this.stoppedS < AUTO_SERVICE_DELAY_S || ACTIVE.includes(vehicle.service.phase) || this.lastStationId === station.id) return null;
    const def = getVehicleDefinition(vehicle.definitionId);
    const fraction = def.propulsion === 'electric' ? vehicle.batteryKwh / def.batteryCapacityKwh : vehicle.fuelL / def.fuelCapacityL;
    // One automatic fill per visit; a full tank, or a cooldown after a fill, needs nothing.
    this.lastStationId = station.id;
    if (fraction > .98 || !requestService(vehicle, 'stationary')) return null;
    return `${def.propulsion === 'electric' ? 'Charging' : 'Filling up'} at ${station.exit ? `${stationLabel(station)}, ${station.place}` : stationLabel(station)}. Stay stopped until it is full.`;
  }
  /** HUD text about the next stop for this car, e.g. "FUEL 12.4 KM · EXIT 58". */
  hint(vehicle: Readonly<VehicleState>, chainageM: number): string | null {
    const def = getVehicleDefinition(vehicle.definitionId);
    return stationHint(this.stations, chainageM, def.propulsion === 'electric' ? 'electric' : 'fuel');
  }
}
