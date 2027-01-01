import {landElevationM} from './land-elevation';
import {localVerticalAt} from './race-vertical';
import {cropSpans,forestGap} from './field-layout';
import {townAt} from "./town-look";
import {walk as walkStreet} from "./land-wires";
import {trials} from "../trials/pack-3";
import {habitat,groups,wash,shelter,contourOffset} from "./habitat";
/**
 * What grows on the land beyond the first trees: the mapped woods as clumps, a card for every planted
 * roadside tree (drawn where the detailed trees end), rows of corn, berries, vines and orchards, hedges
 * and lone trees. Placed in the tile worker on the tile's own ground; the material that draws them is
 * src/render/land-cards.ts. The cards are pictures only. Where a car can get to, `close` lists the trees that take the
 * place of a card of trees when the camera is near, and those stop a car (src/world/solid-land.ts).
 *
 * Places come from a grid fixed to the section's plan and from the land use there, so a tile always
 * grows the same and its neighbours never plant twice: each point stands on one tile's ground.
 */
import type { Vec3 } from './geodesy';
import { LAND, type Crop, type Region } from './land-classes';
import { landHash as hash, TREE_SHORE_M, type Field } from './land-map';
import { treeKinds } from './land-species';
import type { LandUse } from './land-use';
import { walk } from './land-wires';
import type { SurfaceSampler } from './surface-sampler';
import { FOREST_SPECIES } from './forest-mix';
import { CAR_REACH_M } from './solid-land';

/** Pictures of the card texture. Species cards follow, four to a layer (src/render/land-cards.ts). */
export const CARD = { coast: 0, coastDense: 1, mixed: 2, riverside: 3, pine: 4, interior: 5, mountain: 6, aspen: 7, hedge: 8, sage: 9, corn: 10, bushes: 11, orchard: 12, vines: 13, species: 14 } as const;
/** How a card stands and when it is drawn. */
export const CARD_MODE = { always: 0, /** Where the detailed trees end. */ beyondTrees: 1, /** A row along the field, near only. */ row: 2, /** Low growth, near only. */ low: 3, /** As far as the camera is off: near it, the trees themselves stand there (`close`). */ beyondClose: 4 } as const;
/** What the seasons do to it. */
export const CARD_LEAF = { evergreen: 0, broadleaf: 1, larch: 2, crop: 3 } as const;

/** Cards of one part of a tile, ready for the graphics card: four corners each. */
export interface LandCardPart {
  readonly key: string;
  /** Foot of the card (of the corner, for rows), relative to the tile's anchor. */
  readonly positions: Float32Array;
  /** Corner to the right (m), corner up (m), u and v in the layer. */
  readonly shape: Float32Array;
  /** Layer, mode, shade, leaf. */
  readonly kind: Uint8Array;
  readonly indices: Uint16Array | Uint32Array;
}
/** Side of a part, metres: small enough to be left out when it is behind the car. */
const PART_M = 1600;
type ScratchCards={positions:number[];shape:number[];kind:number[]};
export class CardBuilder {
  private readonly parts = new Map<number,ScratchCards>();
  count = 0;
  private part(x: number, z: number) {
    const key = Math.floor(x/PART_M)*65536+Math.floor(z/PART_M)+32768; let part = this.parts.get(key);
    if (!part) this.parts.set(key, part = { positions: [], shape: [], kind: [] });
    this.count++; return part;
  }
  /** A card that turns to the camera. `u0`..`u1` choose a part of the layer. */
  turning(x: number, y: number, z: number, width: number, height: number, layer: number, mode: number, shade: number, leaf: number, u0 = 0, u1 = 1): void {
    const { positions, shape, kind } = this.part(x, z), half = width / 2;
    for(let i=0;i<4;i++){const side=i===0||i===3?-1:1,up=i>>1; positions.push(x, y, z); shape.push(side * half, up * height, side < 0 ? u0 : u1, up); kind.push(layer, mode, shade, leaf); }
  }
  /** A card that stands along a line on the ground. */
  row(a: Vec3, b: Vec3, height: number, layer: number, shade: number, u0: number, u1: number): void {
    const { positions, shape, kind } = this.part(a.x, a.z);
    for(let i=0;i<4;i++){const p=i===0||i===3?a:b,up=i>>1,u=p===a?u0:u1; positions.push(p.x, p.y, p.z); shape.push(0, up * height, u, up); kind.push(layer, CARD_MODE.row, shade, CARD_LEAF.crop); }
  }
  finish(): LandCardPart[] {
    const result=[...this.parts].map(([id, part]) => {
      const {positions,shape,kind}=part,i=Math.floor(id/65536),key=i+","+(id-i*65536-32768);
      const cards = positions.length / 12, indices = cards * 4 <= 65535 ? new Uint16Array(cards * 6) : new Uint32Array(cards * 6);
      for(let c=0,w=0;c<cards;c++){
        const i=c*4;
        indices[w++]=i;indices[w++]=i+1;indices[w++]=i+2;
        indices[w++]=i;indices[w++]=i+2;indices[w++]=i+3;
      }
      const output={key,positions:Float32Array.from(positions),shape:Float32Array.from(shape),kind:Uint8Array.from(kind),indices};
      return output;
    });
    return result;
  }
}

/** A planted roadside tree, as src/render/roadside-trees.ts places it. */
export interface PlantedTree { readonly x: number; readonly y: number; readonly z: number; readonly speciesIndex: number; readonly heightM: number; readonly species: string }
export interface ScatterInput {
  route?:import("./route").WorldRoute;
  use: LandUse; region: Region; sampler: Pick<SurfaceSampler, 'sample' | 'sampleHeight'>; anchor: Readonly<Vec3>;
  /** Corners of the tile's ground in the section's plan. */
  bounds: { x0: number; z0: number; x1: number; z1: number };
  /** Distance beyond the verge of the nearest road, and which side; null when out of reach. */
  beyondVerge(x: number, z: number): number | null;
  /** Something stands here already: a building, a ramp, a station, a bridge. */
  taken(x: number, z: number): boolean;
  /** The tallest tree that may stand here, metres (less beside a high bridge). `groundY` is in the section's frame. */
  room(x: number, z: number, groundY: number): number;
  /** The same for bushes, which also grow on the banks between ramps. */
  bushTaken(x: number, z: number): boolean;
  /** Takes the trees that stand where the cards of trees are, TREE_STRIDE numbers each, in the section's frame. */
  close?: number[];
  trees: readonly PlantedTree[]; cardWidthM(speciesIndex: number): number; broadleaf(speciesIndex: number): boolean;
}
/** The roadside planting ends this far beyond the verge (src/world/generated/*vegetation*). */
export const PLANTED_BAND_M = 105;
/** Woods nearer than this to the verge are grown as single trees (growWoods in src/app/tile-land.ts). */
const GROWN_BAND_M = 74;
/**
 * How far beyond the verge another planter fills the woods with its own trees. 0: nobody does, and the woods here begin
 * at the verge. Where the forest of the ultra realistic look is joined (forest-fill.ts), this is its outer edge, 190 m:
 * then growWoods plants nothing and the clumps begin there, so no wood is planted twice.
 */
export const TREES_BY_LOOK_M: number = 190;
/** Trees that stand for a picture of a clump when the camera is near. */
const CLUMP_TREES = 7;
const WOOD_STEP_M = 24, ROW_REACH_M = 170, REACH_M = 980;

interface Forest { conifer: readonly number[]; leafy: readonly number[]; heightM: readonly [number, number]; /** Share of the unmapped land that is wooded. */ wild: number }
export const FOREST: Readonly<Record<Region, Forest>> = {
  'north-shore': { conifer: [CARD.coastDense, CARD.coast], leafy: [CARD.mixed], heightM: [26, 38], wild: .8 }, metro: { conifer: [CARD.coast], leafy: [CARD.mixed, CARD.riverside], heightM: [20, 30], wild: .05 },
  valley: { conifer: [CARD.coast], leafy: [CARD.mixed, CARD.riverside], heightM: [18, 28], wild: .05 }, 'valley-east': { conifer: [CARD.coastDense, CARD.coast], leafy: [CARD.mixed, CARD.riverside], heightM: [22, 34], wild: .35 },
  canyon: { conifer: [CARD.coast, CARD.interior], leafy: [CARD.mixed], heightM: [20, 32], wild: .7 }, 'thompson-canyon': { conifer: [CARD.pine], leafy: [CARD.riverside], heightM: [15, 24], wild: .1 },
  'dry-thompson': { conifer: [CARD.pine], leafy: [CARD.riverside], heightM: [14, 22], wild: .03 }, shuswap: { conifer: [CARD.interior], leafy: [CARD.aspen, CARD.riverside], heightM: [18, 28], wild: .45 },
  monashee: { conifer: [CARD.coastDense, CARD.interior], leafy: [CARD.aspen], heightM: [20, 34], wild: .75 }, selkirk: { conifer: [CARD.mountain, CARD.coastDense], leafy: [CARD.aspen], heightM: [20, 34], wild: .75 },
  columbia: { conifer: [CARD.interior, CARD.mountain], leafy: [CARD.aspen, CARD.riverside], heightM: [16, 26], wild: .6 }, rockies: { conifer: [CARD.mountain, CARD.interior], leafy: [CARD.aspen], heightM: [14, 26], wild: .7 },
};
interface RowLook { layer: number; heightM: number; stepM: number }
const ROWS: Partial<Record<Crop, RowLook>> = {
  corn: { layer: CARD.corn, heightM: 2.35, stepM: 2.6 }, blueberry: { layer: CARD.bushes, heightM: 1.55, stepM: 3 }, raspberry: { layer: CARD.bushes, heightM: 1.8, stepM: 3 }, nursery: { layer: CARD.bushes, heightM: 1.9, stepM: 4 },
  orchard: { layer: CARD.orchard, heightM: 3.7, stepM: 4.6 }, vineyard: { layer: CARD.vines, heightM: 1.9, stepM: 2.6 },
};
/** Length of one row card, metres. */
const ROW_CARD_M = 14;
/** Trees on the picture of a row of an orchard, and the small tree that stands for each. */
const ORCHARD_TREES = 3, ORCHARD_TREE = FOREST_SPECIES.indexOf('bigleaf-maple');

export function scatterLand(input: ScatterInput): LandCardPart[] {
  const { use, sampler, anchor, bounds, trees } = input, cards = new CardBuilder();
  // The package frame leans away from local gravity along a long road. The
  // variation within a tile is negligible, so evaluate its true up once.
  const up=input.route?localVerticalAt(input.route.frame,anchor).up:{x:0,y:1,z:0};
  const upDot=(normal:Vec3)=>Math.max(-1,Math.min(1,normal.x*up.x+normal.y*up.y+normal.z*up.z));
  const owns = (x: number, z: number) => x >= bounds.x0 && x < bounds.x1 && z >= bounds.z0 && z < bounds.z1;
  const ground = (x: number, z: number) => sampler.sample(x - anchor.x, z - anchor.z);
  const single = (x: number, y: number, z: number, species: number, height: number, mode: number, shade: number) => {
    const q = species % 4, w = input.cardWidthM(species) * height / 20.3, u0=q/4+.004,u1=(q+1)/4-.004;
    // Mirror single-tree portraits at stable section-frame positions, as with clumps.
    // This varies the silhouette without changing species, geometry, or the chosen atlas slot.
    const mirror=hash(Math.round((x+anchor.x)*4),Math.round((z+anchor.z)*4),121)<.5;
    cards.turning(x, y - .1, z, w, height * 1.035, CARD.species + (species >> 2), mode, shade, input.broadleaf(species) ? CARD_LEAF.broadleaf : CARD_LEAF.evergreen, mirror?u1:u0,mirror?u0:u1);
  };
  /** A tree that stands for itself near the camera. The first kinds of the forest are the planted ones, in the same order. */
  const stand = (x: number, y: number, z: number, species: number, height: number) => { input.close?.push(x, y + anchor.y, z, height, species + .999 * hash(Math.round(x * 4), Math.round(z * 4), 119)); };
  const within = (away: number | null) => !!input.close && away !== null && away < CAR_REACH_M;
  if(input.route)for(const cell of use.cells)for(const line of cell.streets){
    if(line.x1<bounds.x0||line.z1<bounds.z0||line.x0>bounds.x1||line.z0>bounds.z1||line.half<2)continue;
    const ll=input.route.frame.toGlobal({x:line.x[0],y:0,z:line.z[0]}),town=townAt(ll.lat,ll.lon);
    if(!town)continue;
    for(const p of walkStreet(line,town.trees,7)){
      const side=p.n%2?1:-1,d=(line.half+town.walk+2.6)*side;
      const x=p.x+p.dz*d,z=p.z-p.dx*d,away=input.beyondVerge(x,z);
      if(!owns(x,z)||!away||away<12||away>150||input.taken(x,z)||use.waterWithin(x,z,2))continue;
      const kind=use.at(x,z),hit=ground(x,z);
      if(!hit||upDot(hit.normal)<.93||![LAND.lawn,LAND.civic,LAND.residential,LAND.none].some(k=>kind===k))continue;
      const height=Math.min(input.room(x,z,hit.height+anchor.y),5+4*hash(p.n,Math.floor(x),312));
      if(height<4)continue;
      const kinds=treeKinds(use.region(x,z)??input.region),list=town.pitched>.6&&p.n%3===0?kinds.conifer:kinds.leafy;
      const species=list[p.n%list.length];
      single(x-anchor.x,hit.height,z-anchor.z,species,height,within(away)?CARD_MODE.beyondClose:CARD_MODE.always,shadeAt(x,z));
      if(within(away))stand(x,hit.height,z,species,height);
    }
  }
  // Every planted tree again, for where the detailed ones end.
  for (const tree of trees) if (tree.species !== 'big-sagebrush') single(tree.x - anchor.x, tree.y - anchor.y, tree.z - anchor.z, tree.speciesIndex, tree.heightM, CARD_MODE.beyondTrees, shadeAt(tree.x, tree.z));

  for (let a = Math.floor(bounds.x0 / WOOD_STEP_M); a <= bounds.x1 / WOOD_STEP_M; a++) for (let b = Math.floor(bounds.z0 / WOOD_STEP_M); b <= bounds.z1 / WOOD_STEP_M; b++) {
    const x = (a + .1 + .8 * hash(a, b, 1)) * WOOD_STEP_M, z = (b + .1 + .8 * hash(a, b, 2)) * WOOD_STEP_M, away = input.beyondVerge(x, z);
    // The deterministic clump and all its children belong to the same tile.
    if (!owns(x, z) || away === null || away < 10 || away > REACH_M) continue;
    const kind = use.at(x, z), region = use.region(x, z) ?? input.region, forest = FOREST[region], pick = hash(a, b, 3), dry = region === 'thompson-canyon' || region === 'dry-thompson';
    let clump = -1, leafy = false, share = 1, lone = 0, narrow = 1;
    switch (kind) {
      case LAND.none: share = away > 14 ? forest.wild * (.55 + .9 * hash(Math.floor(a / 5), Math.floor(b / 5), 21)) : 0; leafy = hash(a, b, 4) < .22; break;
      case LAND.wood: leafy = hash(Math.floor(a / 3), Math.floor(b / 3), 5) < (region === 'metro' || region === 'valley' ? .6 : region === 'shuswap' || region === 'columbia' ? .35 : .18); break;
      case LAND.coniferWood: break;
      case LAND.broadleafWood: leafy = true; break;
      case LAND.wetland: share = .22; leafy = true; narrow = .6; break;
      case LAND.scrub: share = 0; lone = .16; if (pick < .5 && away < 380) { const at = ground(x, z); if (at && !input.taken(x, z)) cards.turning(x - anchor.x, at.height - .15, z - anchor.z, dry ? 9 : 6.5, dry ? 1.3 : 2.6 + pick, dry ? CARD.sage : CARD.hedge, CARD_MODE.low, shadeAt(x, z), CARD_LEAF.evergreen); } break;
      case LAND.grassland: share = 0; lone = dry ? .035 : .06; if (dry && pick < .4 && away < 300) { const at = ground(x, z); if (at && !input.taken(x, z)) cards.turning(x - anchor.x, at.height - .15, z - anchor.z, 9, 1.25, CARD.sage, CARD_MODE.low, shadeAt(x, z), CARD_LEAF.evergreen); } break;
      case LAND.residential: share = 0; lone = dry ? .28 : .42; break;
      case LAND.farmyard: share = 0; lone = .3; break;
      case LAND.lawn: case LAND.civic: share = 0; lone = .18; break;
      case LAND.commercial: case LAND.industrial: share = 0; lone = .07; break;
      case LAND.field: case LAND.pasture: {
        // Hedges, ditches and windbreaks run along some of the field edges.
        share = 0; const field = use.field(x, z); if (field && field.edgeM < 13 && hash(field.id, 41) < .38) { const at = ground(x, z); if (at && !input.taken(x, z)) { if (hash(field.id, 43) < .5) lone = .8; else cards.turning(x - anchor.x, at.height - .15, z - anchor.z, 13, 3 + 2 * pick, CARD.hedge, CARD_MODE.always, shadeAt(x, z), CARD_LEAF.broadleaf); } } break;
      }
      default: share = 0;
    }
    if(away>150&&use.disturbance(x,z)>0)continue;
    if(away<=150&&share>0){
      const sample=ground(x,z);
      if(!sample)continue;
      const wet=use.waterWithin(x,z,24),steep=Math.sqrt(Math.max(0,1-upDot(sample.normal)**2));
      const altitude=landElevationM(input.route?.frame,x,sample.height+anchor.y,z);
      const h=habitat(region,steep,altitude,wet);
      const grove=trials.slopes==='c'?shelter(x,z,sample.normal.z,wet):trials.slopes==='b'?hash(Math.floor(a/3),Math.floor(b/3),41):.5;
      const opening=use.disturbance(x,z)||forestGap(region,x,z,altitude,steep,wash(x,z));
      if(opening===1)share=0;
      if(opening===2){share*=.035;leafy=true;}
      if(opening===3){share*=.14;leafy=false;}
      const slide=steep>.35&&wash(x,z)>.2;
      share*=slide?.035:Math.min(1.25,(.45+grove)*(.28+h.cover*1.3));
      if(wet&&kind!==LAND.coniferWood)leafy=hash(a,b,42)<.8;
      if(h.sage)lone=Math.max(lone,.05);
    }
    if (share > 0 && pick < share) clump = leafy ? forest.leafy[Math.floor(hash(a, b, 6) * forest.leafy.length)]! : forest.conifer[Math.floor(hash(a, b, 6) * forest.conifer.length)]!;
    if (clump < 0 && !(lone && hash(a, b, 7) < lone)) continue;
    const at = ground(x, z); if (!at || upDot(at.normal) < (clump >= 0 ? .62 : .8) || input.taken(x, z)) continue;
    if (clump >= 0 && (dry || share < .75 || upDot(at.normal) < .86)) {
      // Thin woods and steep slopes show each tree and its foot: trees one by one, a few to a step, none like the next.
      if (away < TREES_BY_LOOK_M) continue;
      const kinds = treeKinds(region), [low, high] = forest.heightM;
      for (let k = 0, n = dry ? 2 + Math.floor(2.4 * hash(a, b, 22)) : away > 450 ? 3 : 4 + Math.floor(2 * hash(a, b, 22)); k < n; k++) {
        const tx = x + (hash(a, b, 23 + k) - .5) * WOOD_STEP_M * 1.5, tz = z + (hash(a, b, 63 + k) - .5) * WOOD_STEP_M * 1.5, foot = ground(tx, tz), broad = leafy || hash(a, b, 71 + k) < kinds.leafyShare * .6, list = broad ? kinds.leafy : kinds.conifer;
        // Jitter can cross either the near-forest boundary or the physical-tree
        // reach. Classify the child's actual position, not its parent's grid point.
        const childAway = input.beyondVerge(tx, tz);
        if (!foot || !list.length || childAway === null || childAway < TREES_BY_LOOK_M || childAway > REACH_M || use.waterWithin(tx, tz, TREE_SHORE_M) || input.taken(tx, tz)) continue;
        const under = use.at(tx, tz); if (under !== kind) continue;
        const room = input.room(tx, tz, foot.height + anchor.y); if (room < 6) continue;
        const kindOf = list[Math.floor(hash(a, b, 79 + k) * list.length)]!, tall = Math.min(room, (low + (high - low) * hash(a, b, 87 + k)) * (.55 + .45 * hash(a, b, 95 + k)) * (dry ? .85 : 1));
        single(tx - anchor.x, foot.height - (1 - upDot(foot.normal)) * 3, tz - anchor.z, kindOf, tall, within(childAway) ? CARD_MODE.beyondClose : CARD_MODE.always, shadeAt(tx, tz));
        if (within(childAway)) stand(tx, foot.height, tz, kindOf, tall);
      }
    } else if (clump >= 0) {
      const [low, high] = forest.heightM, room = input.room(x, z, at.height + anchor.y), size = Math.min(room, (low + (high - low) * hash(a, b, 8)) * (leafy ? .82 : 1)), full = size * 1.75 * narrow;
      if (room < 6) continue;
      // A clump is a picture of several trees: beside water it narrows, or stays away, so that none stands in the river.
      const broad = use.waterWithin(x, z, full * .48) ? full * .5 : full; if (broad < full && use.waterWithin(x, z, broad * .48)) continue;
      if (away < TREES_BY_LOOK_M) continue;
      cards.turning(x - anchor.x, at.height - (1 - upDot(at.normal)) * 18 - .6, z - anchor.z, broad, size, clump, within(away) ? CARD_MODE.beyondClose : away < GROWN_BAND_M ? CARD_MODE.beyondTrees : CARD_MODE.always, shadeAt(x, z), clump === CARD.aspen || clump === CARD.riverside ? CARD_LEAF.broadleaf : clump === CARD.mixed ? CARD_LEAF.broadleaf : region === 'rockies' && clump === CARD.mountain && hash(a, b, 9) < .2 ? CARD_LEAF.larch : CARD_LEAF.evergreen, hash(a, b, 10) < .5 ? 0 : 1, hash(a, b, 10) < .5 ? 1 : 0);
      if (within(away)) {
        // The trees of the picture, spread over its share of the ground as thickly as the forest beside it.
        const kinds = treeKinds(region);
        for (let k = 0; k < CLUMP_TREES; k++) {
          const tx = x + (hash(a, b, 123 + k) - .5) * WOOD_STEP_M * 1.2, tz = z + (hash(a, b, 143 + k) - .5) * WOOD_STEP_M * 1.2, foot = ground(tx, tz), list = leafy || clump === CARD.mixed && hash(a, b, 163 + k) < .6 ? kinds.leafy : kinds.conifer;
          if (!foot || !list.length || use.at(tx, tz) !== kind || use.waterWithin(tx, tz, TREE_SHORE_M) || input.taken(tx, tz) || (input.beyondVerge(tx, tz) ?? 0) < TREES_BY_LOOK_M) continue;
          stand(tx, foot.height, tz, list[Math.floor(hash(a, b, 183 + k) * list.length)]!, Math.min(size, (low + (high - low) * hash(a, b, 203 + k)) * (.5 + .5 * hash(a, b, 223 + k))));
        }
      }
    } else if (away > PLANTED_BAND_M || kind === LAND.residential) {
      const list = treeKinds(region).lone, species = list[Math.floor(hash(a, b, 11) * list.length)]!;
      const room = input.room(x, z, at.height + anchor.y); if (use.waterWithin(x, z, TREE_SHORE_M) || room < 6) continue;
      const tall = Math.min(room, (dry ? 9 : 10) + 9 * hash(a, b, 12)); single(x - anchor.x, at.height, z - anchor.z, species, tall, within(away) ? CARD_MODE.beyondClose : CARD_MODE.always, shadeAt(x, z)); if (within(away)) stand(x, at.height, z, species, tall);
    }
  }
  underGrowth(input, cards, ground, upDot);
  plantRows(input, cards, ground);
  return cards.finish();
}
const shadeAt = (x: number, z: number) => Math.round(255 * (.62 + .38 * hash(Math.round(x), Math.round(z), 17)));

const TOWNS: ReadonlySet<Region> = new Set(['north-shore', 'metro', 'valley', 'valley-east']);
const LOW_STEP_M = 8.5, LOW_REACH_M = 92;
/** What the land beside the road is thick with: sagebrush in the dry country, brush and ferns under the trees, and willows along the brooks. */
function underGrowth(input: ScatterInput, cards: CardBuilder, ground: (x: number, z: number) => { height: number } | undefined, upDot:(normal:Vec3)=>number): void {
  const { use, anchor, bounds } = input;
  // Each bush shows one of the four on its picture, or two side by side, either way round.
  const put = (x: number, z: number, width: number, height: number, layer: number, mode: number, leaf: number) => {
    // Emit individual bushes by their final centre, including clustered tufts.
    if (x < bounds.x0 || x >= bounds.x1 || z < bounds.z0 || z >= bounds.z1) return;
    const radius=width*.5+.35;
    for(let i=0;i<8;i++){
      const X=x+radius*Math.cos(i*Math.PI/4),Z=z+radius*Math.sin(i*Math.PI/4);
      const surface=use.at(X,Z);
      if(surface===LAND.parking||surface===LAND.street||surface===LAND.rail||input.bushTaken(X,Z))return;
    }
    const cover=use.at(x,z);
    if(cover===LAND.street||cover===LAND.parking||cover===LAND.rail||cover===LAND.airfield)return;
    const at = ground(x, z); if (!at || use.waterWithin(x, z, 1.5) || input.room(x, z, at.height + anchor.y) <= 0 || input.bushTaken(x, z)) return;
    const u = hash(Math.round(x * 3), Math.round(z * 3), 59), from = Math.floor(u * 4) / 4, a = from, b = a + .25, turn = u * 16 % 2 < 1;
    cards.turning(x - anchor.x, at.height - .1 * height, z - anchor.z, width, height, layer, mode, shadeAt(x, z), leaf, turn ? a : b, turn ? b : a);
  };
  for (let a = Math.floor(bounds.x0 / LOW_STEP_M); a <= bounds.x1 / LOW_STEP_M; a++) for (let b = Math.floor(bounds.z0 / LOW_STEP_M); b <= bounds.z1 / LOW_STEP_M; b++) {
    const x = (a + hash(a, b, 51)) * LOW_STEP_M, z = (b + hash(a, b, 52)) * LOW_STEP_M, kind = use.at(x, z), wood = kind === LAND.wood || kind === LAND.coniferWood || kind === LAND.broadleafWood;
    if (!wood && kind !== LAND.none && kind !== LAND.scrub && kind !== LAND.grassland) continue;
    const away = input.beyondVerge(x, z); if (away === null || away < 3 || away > (trials.slopes==="now"?LOW_REACH_M:150)) continue;
    const region = use.region(x, z) ?? input.region, dry = region === 'thompson-canyon' || region === 'dry-thompson', u = hash(a, b, 53), patch = hash(Math.floor(a / 6), Math.floor(b / 6), 54);
    if(trials.slopes!=='now'){
      const hit=input.sampler.sample(x-anchor.x,z-anchor.z);
      if(!hit)continue;
      const h=habitat(region,Math.sqrt(Math.max(0,1-upDot(hit.normal)**2)),landElevationM(input.route?.frame,x,hit.height+anchor.y,z),use.waterWithin(x,z,16));
      if(trials.slopes==='c'){
        const {x:nx,z:nz}=hit.normal;
        const cover=shelter(x,z,nz,use.waterWithin(x,z,16));
        if(h.scree||u>h.cover*(.12+.68*cover))continue;
        const tuft=groups[Math.floor(hash(a,b,60)*groups.length)];
        for(const [along,across] of tuft){
          const [dx,dz]=contourOffset(nx,nz,along,across),X=x+dx,Z=z+dz;
          const gap=input.beyondVerge(X,Z);
          if(gap===null||gap<3||gap>150||use.at(X,Z)!==kind)continue;
          const height=h.size*(.46+.55*cover)*(.7+.6*hash(a+along,b+across,62));
          put(X,Z,1.55*height,height,h.sage?CARD.sage:CARD.hedge,CARD_MODE.low,h.sage?CARD_LEAF.evergreen:CARD_LEAF.broadleaf);
        }
        continue;
      }
      if(u>h.cover*(.55+.65*patch))continue;
      const size=h.size*(.55+hash(a,b,55)),layer=h.sage?CARD.sage:CARD.hedge;
      if(trials.slopes==="b"){
        const angle=hash(a,b,57)*Math.PI*2,c=Math.cos(angle),s=Math.sin(angle);
        if(hash(a,b,58)>.46)continue;
        for(const [dx,dz] of groups[Math.floor(hash(a,b,61)*groups.length)]){
          const scale=size*(.65+.35*hash(a+dx,b+dz,62)),X=x+c*dx-s*dz,Z=z+s*dx+c*dz;
          if(use.at(X,Z)===kind)put(X,Z,scale*1.55,scale,layer,CARD_MODE.low,h.sage?CARD_LEAF.evergreen:CARD_LEAF.broadleaf);
        }
        continue;
      }
      put(x,z,size*1.55,size,layer,CARD_MODE.low,h.sage?CARD_LEAF.evergreen:CARD_LEAF.broadleaf);
      continue;
    }
    if (dry) { if (u < (wood ? .2 : .3 + .5 * patch)) { const size = .75 + .7 * hash(a, b, 55); put(x, z, size * 1.75, size, CARD.sage, CARD_MODE.low, CARD_LEAF.evergreen); if (u < .5 * patch) put(x + 2.2 + 2 * u, z - 3 * patch, size * 1.4, size * .8, CARD.sage, CARD_MODE.low, CARD_LEAF.evergreen); } } else if (wood || FOREST[region].wild > .3 || (TOWNS.has(region) && patch > .3)) { const size = .7 + 1.9 * patch * hash(a, b, 55) + .5 * hash(a, b, 56); if (u < .2 + .5 * patch) put(x, z, size * (1.15 + .5 * hash(a, b, 58)), size, CARD.hedge, CARD_MODE.low, hash(a, b, 60) < .55 ? CARD_LEAF.broadleaf : CARD_LEAF.evergreen); }
  }
  for (const cell of use.cells) for (const brook of cell.brooks) {
    if (brook.x1 < bounds.x0 || brook.x0 > bounds.x1 || brook.z1 < bounds.z0 || brook.z0 > bounds.z1) continue;
    for (const p of walk(brook, 8, 4)) {
      const u = hash(Math.round(p.x), Math.round(p.z), 57), side = p.n & 1 ? 1 : -1, off = brook.half + .8 + 1.6 * u, x = p.x + p.dz * side * off, z = p.z - p.dx * side * off; if (u < .25 || x < cell.x || x >= cell.x + 4096 || z < cell.z || z >= cell.z + 4096) continue;
      const kind = use.at(x, z); if (kind === LAND.street || kind === LAND.rail || kind === LAND.parking || use.waterWithin(x, z, TREE_SHORE_M)) continue;
      const away = input.beyondVerge(x, z); if (away === null || away < 5 || away > 380) continue;
      put(x, z, 2 + 2.6 * u, 1.4 + 2.2 * u, CARD.hedge, CARD_MODE.always, CARD_LEAF.broadleaf);
    }
  }
}

/** Rows of what grows on the fields nearest the road, snapped to the rows painted on the ground. */
function plantRows(input: ScatterInput, cards: CardBuilder, ground: (x: number, z: number) => { height: number } | undefined): void {
  const { use, anchor, bounds } = input, step = ROW_CARD_M / 2, done = new Set<string>();
  // Look slightly past the rectangle so the owner finds rows whose seed lies across a boundary.
  for (let a = Math.floor((bounds.x0 - ROW_CARD_M) / step); a <= (bounds.x1 + ROW_CARD_M) / step; a++) for (let b = Math.floor((bounds.z0 - ROW_CARD_M) / step); b <= (bounds.z1 + ROW_CARD_M) / step; b++) {
    const px = (a + .5) * step, pz = (b + .5) * step, kind = use.at(px, pz);
    if (kind !== LAND.field && kind !== LAND.orchard && kind !== LAND.vineyard && kind !== LAND.nursery) continue;
    const field = use.field(px, pz), look = field && ROWS[field.crop]; if (!field || !look) continue;
    const c = Math.cos(field.bearing), s = Math.sin(field.bearing), i = Math.floor((px * c + pz * s) / ROW_CARD_M), j = Math.floor((pz * c - px * s) / ROW_CARD_M), key = `${field.id}:${i}:${j}`;
    if (done.has(key)) continue; done.add(key);
    const mx = (i + .5) * ROW_CARD_M * c - (j + .5) * ROW_CARD_M * s, mz = (i + .5) * ROW_CARD_M * s + (j + .5) * ROW_CARD_M * c, away = input.beyondVerge(mx, mz);
    if (away === null || away < 6 || away > ROW_REACH_M) continue;
    // A field on the map can reach under a river; nothing is sown there.
    const same = (x: number, z: number): Field | null => { const f = use.field(x, z); return f && f.id === field.id && f.edgeM > 2.5 && use.at(x, z) !== LAND.water ? f : null; };
    const every = look.stepM * (away > 70 ? 2 : 1);
    for (let v = Math.ceil(j * ROW_CARD_M / every) * every; v < (j + 1) * ROW_CARD_M; v += every) {
      const end = (u: number) => ({ x: u * c - v * s, z: u * s + v * c }), p = end(i * ROW_CARD_M), q = end((i + 1) * ROW_CARD_M);
      const spans=cropSpans(p.x,p.z,q.x,q.z,field.boundary,(x,z)=>!!same(x,z)&&!input.taken(x,z)&&!use.waterWithin(x,z,.6));
      for(let k=0;k<spans.length;k+=2){
      const lo=spans[k],hi=spans[k+1],p=end((i+lo)*ROW_CARD_M),q=end((i+hi)*ROW_CARD_M);
      const mx=(p.x+q.x)/2,mz=(p.z+q.z)/2;
      if(mx<bounds.x0||mx>=bounds.x1||mz<bounds.z0||mz>=bounds.z1)continue;
      const g = ground(p.x, p.z), h = ground(q.x, q.z); if (!g || !h) continue;
      if(Math.abs(g.height-h.height)>ROW_CARD_M*(hi-lo)*.24)continue;
      const flip = hash(i, Math.round(v), 31), size = look.heightM * (.9 + .2 * hash(i, Math.round(v), 33));
      // The trees of an orchard stand in their row, where its picture shows them, also where the row is cut short: what a car runs into, whatever
      // the graphics level draws of the row.
      if (field.crop === 'orchard' && input.close) for (let t = 0; t < ORCHARD_TREES; t++) {
        const f = ((t + .5) / ORCHARD_TREES - lo) / (hi - lo); if (f <= 0 || f >= 1) continue;
        input.close.push(p.x + (q.x - p.x) * f, g.height + (h.height - g.height) * f + anchor.y, p.z + (q.z - p.z) * f, size, ORCHARD_TREE + .999 * hash(i * 3 + t, Math.round(v), 119));
      }
      cards.row({ x: p.x - anchor.x, y: g.height - .05, z: p.z - anchor.z }, { x: q.x - anchor.x, y: h.height - .05, z: q.z - anchor.z }, size, look.layer, Math.round(205 + 50 * hash(i, j, 35)), flip < .5 ? lo : 1-lo, flip < .5 ? hi : 1-hi);
      }
    }
  }
}
