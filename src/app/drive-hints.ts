/**
 * The one-time notices a first drive gives about the systems it does not explain: fuel or charge that is
 * running out, and parts that wear. Each is said once in a drive, and each has its own setting
 * (settings.ts, `hintEnergy` and `hintDamage`) so a player who does not want them can drop them alone.
 *
 * The two hints that already ship live in their own modules (first-drive-hint.ts for a car that has not
 * moved, checkpoint-notice.ts for the first save); this is the other pair, in the same shape.
 */
/** Below this share of a full tank or battery, a first drive says where the next stop is and what a fill costs. */
export const LOW_ENERGY_FRACTION = 0.25;
/** Above this share of damage or wear, a first drive says how to repair. */
export const DAMAGE_NOTICE_AT = 0.4;

export interface LowEnergyInput {
  /** A battery rather than a tank: the words change, the advice does not. */
  electric: boolean;
  /** The next stop, as the HUD words it ("FUEL 12 KM · PETRO-CANADA"), or null when there is none. */
  hint: string | null;
  /** What a fill costs, already worded ("About $118 to fill"), or null when there is no price to give. */
  costText: string | null;
  /** A touch screen names its own buttons. */
  touch: boolean;
  /** The key bound to the support truck, as the game words it ("F"), so a rebound key is still right. */
  serviceKey: string;
}

export function lowEnergyNotice(input: LowEnergyInput): string {
  const what = input.electric ? 'Charge' : 'Fuel';
  // The hint is the HUD's own readout, so it is quoted as it stands; at a stop it says HERE, which is not a next stop.
  const where = input.hint ? (input.hint.includes(' HERE') ? ' There is a stop here.' : ` Next stop: ${input.hint}.`) : '';
  // The price is what a stop charges. The truck carries the same fuel for more, and says so only when a price is given.
  const cost = input.costText ? ` ${input.costText} at a stop.` : '';
  // On a touch screen the button is named Support truck, and it lives in the More sheet (touch-controls.ts).
  const truck = input.touch
    ? ` Tap Support truck under More${input.costText ? ', which costs more' : ''}.`
    : ` Press ${input.serviceKey} for the ${input.electric ? 'charging ' : 'support '}truck${input.costText ? ', which costs more' : ''}.`;
  return `${what} is low.${where}${cost}${truck}`;
}

export interface DamageInput {
  touch: boolean;
  /** The bound repair key ("G"), and the bound support-truck key ("F"), as the game words them. */
  repairKey: string;
  serviceKey: string;
}

export function damageNotice(input: DamageInput): string {
  return input.touch
    ? 'Parts wear as you drive. Stop and tap Repair under More, or call Support truck.'
    : `Parts wear as you drive. Stop and press ${input.repairKey} to repair them, or press ${input.serviceKey} for the support truck.`;
}

/** The two notices of a drive, each said once. `reset` at the start of every drive. */
export class DriveNotices {
  private energyTold = false;
  private damageTold = false;
  reset(): void { this.energyTold = false; this.damageTold = false; }
  /** The low-fuel notice, or null when it has been said or is not due. */
  energy(input: LowEnergyInput & {fraction: number}): string | null {
    if (this.energyTold || !Number.isFinite(input.fraction) || input.fraction > LOW_ENERGY_FRACTION) return null;
    this.energyTold = true;
    return lowEnergyNotice(input);
  }
  /** The worn-parts notice, or null when it has been said or is not due. `worst` is 0 to 1. */
  damage(worst: number, input: DamageInput): string | null {
    if (this.damageTold || !Number.isFinite(worst) || worst < DAMAGE_NOTICE_AT) return null;
    this.damageTold = true;
    return damageNotice(input);
  }
}
