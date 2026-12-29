import {base} from '../world/styles/select.ts'
import {districts} from '../world/styles/highway-1.ts'
/**
 * Which trees grow where on the mapped land: the one place that chooses kinds for the roadside woods
 * (src/app/tile-land.ts), the woods and lone trees beyond them and the hedges (src/world/land-scatter.ts).
 * Numbers are indices of FOLIAGE_SPECIES (src/render/coastal-foliage.ts).
 */
import type { Region } from './land-classes';

export interface TreeKinds {
  readonly conifer: readonly number[]; readonly leafy: readonly number[];
  /** Share of broadleaf trees in a wood whose kind the map does not give. */
  readonly leafyShare: number;
  /** Trees of gardens, farmyards and field edges. */
  readonly lone: readonly number[];
}
const CEDAR = 0, FIR = 1, HEMLOCK = 3, MAPLE = 4, COTTONWOOD = 5, ALDER = 6, POPLAR = 7, PINE = 8, SPRUCE = 10, ALPINE_FIR = 11, LODGEPOLE = 12, ASPEN = 13, BIRCH = 14;
const KINDS: Readonly<Record<Region, TreeKinds>> = {
  [districts.shore]: { conifer: [CEDAR, FIR, HEMLOCK, HEMLOCK], leafy: [MAPLE, ALDER], leafyShare: .2, lone: [CEDAR, FIR, MAPLE] }, [districts.city]: { conifer: [CEDAR, FIR, HEMLOCK], leafy: [MAPLE, ALDER, COTTONWOOD], leafyShare: .5, lone: [MAPLE, MAPLE, ALDER, FIR, CEDAR] },
  [districts.farms]: { conifer: [CEDAR, FIR], leafy: [MAPLE, ALDER, COTTONWOOD], leafyShare: .6, lone: [MAPLE, COTTONWOOD, POPLAR, ALDER, CEDAR] }, [districts.upland]: { conifer: [CEDAR, FIR, HEMLOCK], leafy: [MAPLE, ALDER, COTTONWOOD], leafyShare: .4, lone: [MAPLE, COTTONWOOD, ALDER, CEDAR] },
  [districts.gorge]: { conifer: [FIR, FIR, CEDAR], leafy: [MAPLE, BIRCH], leafyShare: .2, lone: [FIR, MAPLE] }, [districts.benches]: { conifer: [PINE, PINE, FIR], leafy: [COTTONWOOD], leafyShare: .1, lone: [PINE, COTTONWOOD] },
  [districts.steppe]: { conifer: [PINE, FIR], leafy: [COTTONWOOD], leafyShare: .15, lone: [PINE, COTTONWOOD, POPLAR] }, [districts.lakes]: { conifer: [FIR, LODGEPOLE, CEDAR], leafy: [ASPEN, BIRCH, COTTONWOOD], leafyShare: .35, lone: [COTTONWOOD, ASPEN, FIR, PINE] },
  [districts.interior]: { conifer: [CEDAR, HEMLOCK, SPRUCE], leafy: [BIRCH], leafyShare: .15, lone: [BIRCH, CEDAR] }, [districts.passes]: { conifer: [SPRUCE, HEMLOCK, ALPINE_FIR], leafy: [ASPEN], leafyShare: .1, lone: [SPRUCE, BIRCH] },
  [districts.basin]: { conifer: [FIR, LODGEPOLE, SPRUCE], leafy: [ASPEN, BIRCH], leafyShare: .3, lone: [ASPEN, SPRUCE, LODGEPOLE] }, [districts.alpine]: { conifer: [LODGEPOLE, SPRUCE, LODGEPOLE, ALPINE_FIR], leafy: [ASPEN], leafyShare: .15, lone: [LODGEPOLE, ASPEN, SPRUCE] },
};
export const treeKinds = (region: Region): TreeKinds => KINDS[base(region)];
