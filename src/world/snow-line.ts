import {atPlace} from './styles/select'
import {look as routeLook} from '../world/styles/active'
/**
 * Where snow lies, for the whole game: one function of height above sea level, place and season,
 * so near ground, trees, hillsides and the far mountains all turn white at the same height.
 * Looks only: it changes no grip. In the Christmas scenery there is snow everywhere.
 *
 * The heights are rounded from what is normal along the highway in the middle of each season: in
 * winter the Fraser Valley and the lower canyon are mostly bare while the North Shore is white
 * above about 850 m; Kamloops has thin snow that comes and goes; Revelstoke, Golden and Banff lie
 * under snow. In summer only the glaciers and the highest shaded faces keep it.
 */
import { farClimate } from './climate';

export type SnowSeason = 'spring' | 'summer' | 'autumn' | 'winter' | 'christmas';

/** Height (m above sea level) at which half the ground is white, by region. */
export const SNOW_LINE_M: Readonly<Record<Exclude<SnowSeason, 'christmas'>, Readonly<{ coast: number; dry: number; wet: number; rockies: number }>>> = {
  winter: { coast: 850, dry: 620, wet: 330, rockies: 500 },
  spring: { coast: 1350, dry: 1750, wet: 1550, rockies: 1900 },
  summer: { coast: 2250, dry: 2900, wet: 2500, rockies: 2750 },
  autumn: { coast: 1850, dry: 2250, wet: 2050, rockies: 2250 },
};
/** Snow thins out over this many metres of height, half of it below the line and half above. */
export const SNOW_FADE_M = 420;

/** Height above sea level of the snow line at a place (it runs smoothly from region to region). */
export function snowLineM(season: SnowSeason, lon: number, lat?: number): number {
  if (season === 'christmas') return -Infinity;
  if(routeLook)return atPlace(lon,lat)?.snowLineM[season]??10000
  const line = SNOW_LINE_M[season], k = farClimate(lon, lat);
  return line.coast * k.coast + line.dry * k.dry + line.wet * k.wet + line.rockies * k.rockies;
}

/**
 * Share of level open ground under snow, 0 (bare) to 1 (white). `patch` is a stable noise of the
 * place in 0..1, which breaks the edge into patches; steep faces shed snow (`slope` = 1 - normal.y).
 */
export function snowCover(season: SnowSeason, heightM: number, lon: number, patch = .5, slope = 0, lat?: number): number {
  const over = season === 'christmas' ? 1 : (heightM - snowLineM(season, lon, lat)) / SNOW_FADE_M + .5 + (patch - .5) * .7, t = Math.min(1, Math.max(0, over));
  return t * t * (3 - 2 * t) * (1 - Math.min(1, Math.max(0, (slope - .42) / .28)));
}
