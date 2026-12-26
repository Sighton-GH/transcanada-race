/**
 * The corner map's data comes in one file per region of the route (scripts/minimap.mjs), so that a
 * drive across the country never holds, decodes or searches more than the land around the car. This
 * keeps the region the car is in, fetches the next one before the car reaches it, and lets the ones
 * left behind go.
 */
import { loadMinimapData, type MapAssetDescriptor, type MinimapData } from './minimap-data';

/** A region is used from the region before it up to longitude `to`. */
export interface MapRegion { to: number; map: MapAssetDescriptor }
/** The neighbour is fetched from this far off, about 60 km or half an hour's drive. */
export const REGION_AHEAD_DEG = 0.8;
/** ... and let go this far behind: the road turns back west in places. */
const REGION_BEHIND_DEG = 1.6;
/** A file that could not be loaded is asked for again after this long. */
const RETRY_MS = 30_000;

export function regionAt(regions: readonly MapRegion[], lon: number): number {
  const i = regions.findIndex(region => lon < region.to);
  return i < 0 ? regions.length - 1 : i;
}

export class MapRegions {
  private readonly held = new Map<number, { data: MinimapData | null; failedMs: number | null }>();
  private shown: number | null = null;
  constructor(private readonly regions: readonly MapRegion[], private readonly load: (map: MapAssetDescriptor) => Promise<MinimapData> = map => loadMinimapData(map)) {}
  /** The regions in memory or on their way. */
  get heldRegions(): readonly number[] { return [...this.held.keys()].sort((a, b) => a - b); }
  /**
   * The map for a car at `lon`: its region's, or until that has loaded the one shown before (whose
   * file reaches some way into the next region), or null.
   */
  at(lon: number, nowMs: number): MinimapData | null {
    const here = regionAt(this.regions, lon), within = (deg: number) => [regionAt(this.regions, lon - deg), regionAt(this.regions, lon + deg)] as const, near = within(REGION_BEHIND_DEG);
    for (const i of new Set([here, ...within(REGION_AHEAD_DEG)])) this.request(i, nowMs);
    if (this.held.get(here)?.data) this.shown = here;
    for (const i of this.held.keys()) if ((i < near[0] || i > near[1]) && i !== this.shown) this.held.delete(i);
    return this.shown === null ? null : this.held.get(this.shown)?.data ?? null;
  }
  private request(i: number, nowMs: number): void {
    const known = this.held.get(i);
    if (known && (known.data || known.failedMs === null || nowMs - known.failedMs < RETRY_MS)) return;
    const entry: { data: MinimapData | null; failedMs: number | null } = { data: null, failedMs: null };
    this.held.set(i, entry);
    // The map keeps the race road without towns while a file is missing.
    this.load(this.regions[i]!.map).then(data => { entry.data = data; }, () => { entry.failedMs = nowMs; });
  }
}
