/**
 * What fuel, charging and worn parts cost, and how they are paid for (G06/G07/G14). Fuel and charge are paid from the
 * race money while they flow, litre by litre, so the driver can stop at any amount. At a station everything costs the
 * list price; on the road (the refuelling truck, or a repair without stopping) it costs ROAD_PREMIUM times as much.
 * Nobody is stranded: a driver who cannot pay still gets the tank or battery filled to FREE_FILL, at a station or from
 * the truck, which is enough to earn the next fill. Game prices (docs/DAMAGE.md), not real ones.
 */
import type { AutopilotMoney } from '../ai/autopilot-pit';
import { damageScore, getVehicleDefinition, OUT_OF_MONEY, overallWear, partWear, WEAR_PARTS, WEAR_WARN, worstWear, type VehicleState, type WearPart } from '../vehicles';
import { formatMoney, spend, type WalletState } from '../race/wallet';

export const PRICES = {
  /** At a station. */
  fuelPerL: 20, chargePerKwh: 5,
  /** Putting right a car whose every part is worn right through, at a station. */
  wearService: 16_000,
} as const;
/** On the road everything costs this many times the station's price. */
export const ROAD_PREMIUM = 1.5;
/** Share of the tank or battery that a driver without money still gets. */
export const FREE_FILL = 0.15;

/** Repair work that takes a car from wrecked to sound, in dollars and in 120 Hz steps. */
export const REPAIR_FULL_WORK = 2400;

type Resource=VehicleState['service']['resource'];
const primaryResource=(vehicle:Readonly<VehicleState>):Resource=>getVehicleDefinition(vehicle.definitionId).propulsion==='electric'?'electric':'fuel';
const requestedResource=(vehicle:Readonly<VehicleState>):Resource=>vehicle.service.phase==='idle'?primaryResource(vehicle):vehicle.service.resource;
/** Station or road price of a litre or a kilowatt-hour. Default estimates
 * remain based on the car's usual fill; an actual service uses its request. */
export function energyPrice(vehicle: Readonly<VehicleState>, onRoad: boolean, resource=primaryResource(vehicle)): { each: number; unit: 'L' | 'kWh' } {
  const electric = resource === 'electric';
  return { each: (electric ? PRICES.chargePerKwh : PRICES.fuelPerL) * (onRoad ? ROAD_PREMIUM : 1), unit: electric ? 'kWh' : 'L' };
}
/** Litres or kilowatt-hours to full, in the relevant energy store. */
function room(vehicle: Readonly<VehicleState>, resource=primaryResource(vehicle)): number {
  const def = getVehicleDefinition(vehicle.definitionId);
  return Math.max(0, resource === 'electric' ? def.batteryCapacityKwh - vehicle.batteryKwh : def.fuelCapacityL - vehicle.fuelL);
}
export function fillCost(vehicle: Readonly<VehicleState>, onRoad: boolean,resource=primaryResource(vehicle)): number { return room(vehicle,resource) * energyPrice(vehicle, onRoad,resource).each; }
export function wearCost(vehicle: Readonly<VehicleState>, onRoad: boolean): number { return overallWear(vehicle) * PRICES.wearService * (onRoad ? ROAD_PREMIUM : 1); }
/** Wear small enough that nobody would have it put right: no price is shown for it. */
export function wearDue(vehicle: Readonly<VehicleState>): boolean { return worstWear(vehicle).wear >= 0.1; }

/** Price of crash damage alone. */
export function damageCost(vehicle: Readonly<VehicleState>): number {
  const loss = damageScore(vehicle.damage);
  return loss > 0 ? Math.max(1, Math.ceil(loss * REPAIR_FULL_WORK - 1e-8)) : 0;
}
/** Price of the work the Repair key starts: crash damage, which a station puts right for free, and worn parts. */
export function repairCost(vehicle: Readonly<VehicleState>, atStation = false): number {
  return (atStation ? 0 : damageCost(vehicle)) + (wearDue(vehicle) ? Math.ceil(wearCost(vehicle, !atStation)) : 0);
}
/**
 * That price as every message and the Repair key's hint say it, so they agree. From $1,000 it is a round figure, up to
 * the next $100: the parts go on wearing while it is read.
 */
export function repairPriceText(vehicle: Readonly<VehicleState>, atStation: boolean): string {
  const cost = repairCost(vehicle, atStation);
  return formatMoney(cost < 1000 ? cost : Math.ceil(cost / 100) * 100);
}

/** The most this car may be given now (VehicleEnvironment.service.maxAmount): what the money buys, or the free fill. */
export function serviceBudget(vehicle: Readonly<VehicleState>, wallet: Readonly<WalletState>): { maxAmount: number } {
  const def = getVehicleDefinition(vehicle.definitionId),resource=requestedResource(vehicle), capacity = resource === 'electric' ? def.batteryCapacityKwh : def.fuelCapacityL;
  return { maxAmount: Math.max(wallet.credits / energyPrice(vehicle, vehicle.service.mode === 'mobile',resource).each, room(vehicle,resource) - (1 - FREE_FILL) * capacity, 0) };
}
/** Litres or kilowatt-hours this service has delivered so far. */
export function energyDelivered(vehicle: Readonly<VehicleState>): number { return vehicle.service.deliveredL + vehicle.service.deliveredKwh; }
/** Takes the price of what the last physics step delivered; the free fill takes only what is there. */
export function payForEnergy(vehicle: Readonly<VehicleState>, wallet: WalletState, deliveredBefore: number): number {
  const units = energyDelivered(vehicle) - deliveredBefore;
  if (!(units > 0)) return 0;
  const cost = Math.min(wallet.credits, units * energyPrice(vehicle, vehicle.service.mode === 'mobile',requestedResource(vehicle)).each);
  return spend(wallet, cost) ? cost : 0;
}
/** What the autopilot needs to know to plan its stops and repairs (autopilot-pit.ts). */
export function serviceMoney(vehicle: Readonly<VehicleState>, wallet: Readonly<WalletState>): AutopilotMoney {
  return { credits: wallet.credits, truckEach: energyPrice(vehicle, true).each, repairCost: Math.ceil(damageScore(vehicle.damage) * REPAIR_FULL_WORK + wearCost(vehicle, true)) };
}

/** "$20 a litre, about $1,240 to fill", for the messages before a fill. */
export function fillPriceText(vehicle: Readonly<VehicleState>, onRoad: boolean): string {
  const resource=requestedResource(vehicle),{ each, unit } = energyPrice(vehicle, onRoad,resource);
  return `$${each} a ${unit === 'L' ? 'litre' : 'kWh'}, about ${formatMoney(Math.ceil(fillCost(vehicle, onRoad,resource)))} to fill`;
}
const PART_NAMES: Readonly<Record<WearPart, readonly [string, string]>> = {
  engine: ['The engine is', 'has lost power and burns more'], tyres: ['The tyres are', 'have lost much of their grip'],
  brakes: ['The brakes are', 'take longer to stop you'], suspension: ['The suspension is', 'answers the wheel late'],
};
/** An electric car has a motor, and a worn one spends charge rather than fuel. */
const MOTOR_NAME: readonly [string, string] = ['The motor is', 'has lost power and uses more charge'];

/** Charges the player for fuel and charge as they flow, and tells them when a fill ends or a part has worn. */
export class CarUpkeep {
  private delivered = 0;
  /** Units and dollars of the fill under way. */
  private units = 0; private paid = 0; private free = false;
  private phase = '';
  private readonly warned = new Map<WearPart, number>();
  private vehicle: VehicleState | null = null;
  /** The dollars of the fill under way for the HUD, or null. */
  get bill(): string | null { return this.phase === 'transferring' ? formatMoney(this.paid) : null; }

  /** Before the physics step. */
  before(vehicle: VehicleState): void {
    // Another car, or this drive restored: what was worn before is no news.
    if (this.vehicle !== vehicle) { this.vehicle = vehicle; this.phase = vehicle.service.phase; this.units = this.paid = 0; this.free = false; for (const part of WEAR_PARTS) this.warned.set(part, level(partWear(vehicle, part))); }
    if (vehicle.service.phase !== 'transferring') { this.units = this.paid = 0; this.free = false; }
    this.delivered = energyDelivered(vehicle);
  }
  /** After the physics step: takes the money. Returns a line for the driver, or null. */
  after(vehicle: VehicleState, wallet: WalletState): string | null {
    const units = energyDelivered(vehicle) - this.delivered;
    if (units > 0) { const paid = payForEnergy(vehicle, wallet, this.delivered); this.units += units; this.paid += paid; if (!paid) this.free = true; }
    const was = this.phase; this.phase = vehicle.service.phase;
    if (was !== this.phase && this.phase === 'complete') {
      const amount = `${Math.round(this.units)} ${energyPrice(vehicle, true,requestedResource(vehicle)).unit === 'L' ? 'litres' : 'kWh'}`;
      if (vehicle.service.reason !== OUT_OF_MONEY) return this.units > 0 ? `Full: ${amount} for ${formatMoney(this.paid)}.` : null;
      if (this.free && this.paid === 0 && this.units >= .5) return `You are out of money, so ${Math.round(FREE_FILL * 100)}% of a full ${energyPrice(vehicle, true,requestedResource(vehicle)).unit === 'L' ? 'tank' : 'battery'} is free. Every kilometre you drive earns more.`;
      return this.units >= .5 ? `Out of money after ${amount} for ${formatMoney(this.paid)}. Every kilometre you drive earns more.` : 'You cannot pay for more yet. Every kilometre you drive earns money.';
    }
    for (const part of WEAR_PARTS) {
      const now = level(partWear(vehicle, part)), before = this.warned.get(part) ?? 0;
      this.warned.set(part, now);
      const [opener, effect] = part === 'engine' && getVehicleDefinition(vehicle.definitionId).propulsion === 'electric' ? MOTOR_NAME : PART_NAMES[part];
      if (now > before) return `${opener} ${now > 1 ? `nearly worn out and ${effect}` : 'half worn'}. New parts are cheapest at a fuel stop: about ${repairPriceText(vehicle, true)}.`;
    }
    return null;
  }
}
function level(wear: number): number { return WEAR_WARN.filter(limit => wear >= limit).length; }
