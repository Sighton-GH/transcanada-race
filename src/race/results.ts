import type { CampaignState } from './types';
import { campaignWallet, getStandings } from './campaign';
import { formatMoney } from './wallet';

/** Vehicle fields that the result screen reads; kept narrow so saves and tests can supply them. */
export interface ResultVehicle {
  readonly damage: { readonly structure: number };
  readonly destroyed: boolean;
}

/**
 * G14.06 result fields: rank, elapsed time, distance, peak speed, energy,
 * damage, retries and the money the drive earned and spent. Values come from
 * the authoritative campaign ledger; nothing is estimated for the screen.
 */
export interface RaceResultSummary {
  rank: number | null;
  racers: number;
  finishTimeS: number | null;
  elapsedS: number;
  distanceKm: number;
  peakSpeedKmh: number;
  energyMj: number;
  collisions: number;
  damagePercent: number | null;
  retries: number;
  /** Money the wallet took in and paid out over the campaign, for the result line. */
  earned: number;
  spent: number;
}

const finite = (value: number, fallback = 0) => Number.isFinite(value) ? value : fallback;

export function summariseRace(state: CampaignState, vehicle?: ResultVehicle): RaceResultSummary {
  const standings = getStandings(state);
  const wallet = campaignWallet(state);
  const place = standings.findIndex(row => row.id === 'player') + 1;
  const structure = vehicle ? (vehicle.destroyed ? 1 : Math.min(1, Math.max(0, finite(vehicle.damage.structure)))) : null;
  return {
    rank: state.finishRank ?? (state.mode === 'campaign' && place > 0 ? place : null),
    racers: state.rivals.length + 1,
    finishTimeS: state.finishTimeS,
    elapsedS: Math.max(0, finite(state.elapsedS)),
    distanceKm: Math.max(0, finite(state.stats.distanceM)) / 1000,
    peakSpeedKmh: Math.max(0, finite(state.stats.peakSpeedMps)) * 3.6,
    energyMj: Math.max(0, finite(state.stats.energyUsed)),
    collisions: Math.max(0, Math.round(finite(state.stats.collisions))),
    damagePercent: structure === null ? null : Math.round(structure * 100),
    retries: Math.max(0, Math.round(finite(state.stats.retries))),
    earned: Math.max(0, finite(wallet.earned)),
    spent: Math.max(0, finite(wallet.spent)),
  };
}

/** h:mm:ss.cc, or m:ss.cc under an hour. */
export function formatRaceTime(seconds: number): string {
  const total = Math.round(Math.max(0, finite(seconds)) * 100) / 100;
  const hours = Math.floor(total / 3600), minutes = Math.floor((total % 3600) / 60), rest = total - hours * 3600 - minutes * 60;
  const secs = rest.toFixed(2).padStart(5, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
}

/** One line per field so the paused result dialog stays readable. */
export function formatRaceResult(summary: RaceResultSummary): string {
  const parts = [
    summary.rank !== null ? `Place ${summary.rank}/${summary.racers}` : null,
    summary.finishTimeS !== null ? `Time ${formatRaceTime(summary.finishTimeS)}` : `Driving time ${formatRaceTime(summary.elapsedS)}`,
    `Distance ${summary.distanceKm.toFixed(1)} km`,
    `Top speed ${Math.round(summary.peakSpeedKmh)} km/h`,
    `Energy used ${Math.round(summary.energyMj)} MJ`,
    summary.damagePercent !== null ? `Damage ${summary.damagePercent}%` : null,
    `Collisions ${summary.collisions}`,
    `Retries ${summary.retries}`,
    `Earned ${formatMoney(summary.earned)}`,
    `Spent ${formatMoney(summary.spent)}`,
  ];
  return parts.filter((part): part is string => part !== null).join(' • ');
}
