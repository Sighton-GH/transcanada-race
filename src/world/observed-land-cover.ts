import { PHASE4_OBSERVED_BARE, PHASE4_OBSERVED_ROUTE } from './generated/phase4-observed-cover';
import type { LandCell } from './land-map';

/** Supplemental observations fill gaps only. The mapped polygons are painted
 * afterwards as before; OSM water, woods, farms and other mapped classes win. */
export function withObservedCover(routeId: string, cell: LandCell): LandCell {
  const extra=routeId===PHASE4_OBSERVED_ROUTE?PHASE4_OBSERVED_BARE[`${cell.i},${cell.j}`]:undefined;
  return extra?.length?{...cell,land:[...extra,...cell.land]}:cell;
}
