/**
 * Race money (G07/G14): a simple in-game currency, shown as dollars, earned by driving and spent
 * on gradual repairs anywhere on the road. It is a fictional game economy (modelled):
 * the rates below are game balance, not real prices. Money is part of the campaign state, so it
 * is saved with the drive, kept in checkpoints and carried to the next stage.
 *
 * Earning (all from authoritative campaign state, so driving in circles earns nothing):
 *  - distance: CREDITS_PER_KM for every kilometre of new validated route progress;
 *  - clean driving: CLEAN_KM_BONUS for every further kilometre of progress without a collision;
 *  - checkpoints: CHECKPOINT_BONUS by kind when a checkpoint is reached;
 *  - finishing: a bonus by finishing place.
 */
import type { CheckpointEvent } from './types';

/**
 * Driving pays enough to matter for repairs: about 1 s of paid repair work ($120) per clean
 * kilometre, so a light scrape is paid off within a few kilometres and a full repair
 * ($2,400) within about 16 clean kilometres. The money counter visibly ticks up every ~7 m.
 */
export const CREDITS_PER_KM = 100;
export const CLEAN_KM_BONUS = 50;
export const CHECKPOINT_BONUS: Readonly<Record<CheckpointEvent['kind'], number>> = { interval: 300, place: 150, chapter: 200, finale: 0 };
/** Finishing place bonus: FINISH_PER_PLACE for every racer beaten or matched, plus a winner's bonus. */
export const FINISH_PER_PLACE = 100;
export const FINISH_WIN_BONUS = 500;
/** Upper bound accepted from a save; far beyond anything a full Canada run can earn. */
export const MAX_CREDITS = 10_000_000;

export interface WalletState {
  /** Money available now, in dollars (fractions accrue from distance; the HUD shows whole dollars). */
  credits: number;
  /** Totals for the result screen. */
  earned: number;
  spent: number;
  repairs: number;
  /** Validated progress since the last collision that has not yet earned its clean-driving bonus. */
  cleanM: number;
}

export function createWallet(startingCredits = 0): WalletState {
  const credits = Number.isFinite(startingCredits) ? Math.min(MAX_CREDITS, Math.max(0, startingCredits)) : 0;
  return { credits, earned: 0, spent: 0, repairs: 0, cleanM: 0 };
}

function earn(wallet: WalletState, amount: number): void {
  if (!(amount > 0)) return;
  const paid = Math.min(amount, MAX_CREDITS - wallet.credits);
  wallet.credits += paid; wallet.earned += paid;
}

/** Once per fixed campaign step: pay for new validated progress and clean kilometres. */
export function stepWallet(wallet: WalletState, progressDeltaM: number, collided: boolean): void {
  if (collided) wallet.cleanM = 0;
  if (!(progressDeltaM > 0) || !Number.isFinite(progressDeltaM)) return;
  earn(wallet, progressDeltaM / 1000 * CREDITS_PER_KM);
  if (collided) return;
  wallet.cleanM += progressDeltaM;
  while (wallet.cleanM >= 1000) { wallet.cleanM -= 1000; earn(wallet, CLEAN_KM_BONUS); }
}

export function awardCheckpoint(wallet: WalletState, kind: CheckpointEvent['kind']): number {
  const amount = CHECKPOINT_BONUS[kind] ?? 0;
  earn(wallet, amount);
  return amount;
}

export function finishBonus(rank: number, racers: number): number {
  if (!Number.isInteger(rank) || !Number.isInteger(racers) || rank < 1 || racers < 1 || rank > racers) return 0;
  return (racers - rank + 1) * FINISH_PER_PLACE + (rank === 1 ? FINISH_WIN_BONUS : 0);
}

export function awardFinish(wallet: WalletState, rank: number, racers: number): number {
  const amount = finishBonus(rank, racers);
  earn(wallet, amount);
  return amount;
}

/** Takes money if there is enough; returns false and changes nothing otherwise. */
export function spend(wallet: WalletState, amount: number): boolean {
  if (!Number.isFinite(amount) || amount < 0 || amount > wallet.credits + 1e-9) return false;
  wallet.credits = Math.max(0, wallet.credits - amount); wallet.spent += amount;
  return true;
}

/** Whole dollars for the HUD, e.g. "$1,250". */
export function formatMoney(credits: number): string {
  const whole = Math.floor(Number.isFinite(credits) ? Math.max(0, credits) : 0);
  return `$${whole.toLocaleString('en-CA')}`;
}

/** Save validation: a wallet is optional (older saves have none and start at $0). */
export function validateWallet(value: unknown): value is WalletState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const w = value as Record<string, unknown>;
  const ok = (x: unknown, max = MAX_CREDITS * 100) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max;
  return ok(w.credits, MAX_CREDITS) && ok(w.earned) && ok(w.spent) && ok(w.repairs) && Number.isInteger(w.repairs) && ok(w.cleanM, 1000);
}
