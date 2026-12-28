import {pack4} from '../trials/pack-4';
/**
 * Draws placed buildings (src/world/roadside-buildings.ts) as houses, shops, barns and so on:
 * their real footprint walls with foundations, storeys of windows and doors, pitched or flat
 * roofs, and the small parts that keep a roofline from being a plain edge.
 *
 * Walls always stand on the mapped footprint. Everything else is modelled: the kind
 * (building-kinds.ts), storeys, roof shape, colours and openings are fixed by the building's id.
 * Nothing here is collided with except the walls and roof prism of `buildingMeshes`; parts that
 * stick out (eaves, awnings, balconies, porches) reach at most MAX_PROJECTION_M from a wall.
 */
import type { Vec3 } from './geodesy';
import { buildingRandom, CANOPY_POST_M, canopyPosts, footprintShape, insideRing, type BuildingKind, type FootprintShape } from './building-kinds';
import { CLAD, LIT, OPENING, SIGNS_PER_LAYER, SIGN_WORDS, type Clad, type SignWord } from './facade-layers';
import { FacadeWriter, type FacadeMesh, type Opening, type Tint } from './facade-mesh';
import { triangulateFootprint, type PlacedBuilding } from './roadside-buildings';

/** Farthest any drawn part reaches out from a wall, metres (less than the 2 m the clearance scans keep free). */
export const MAX_PROJECTION_M = 1.7;
/** How far a coping or band stands out from the wall behind it, metres. */
const PROUD_M = .04;
/** Buildings are drawn in squares of this size, so the camera can cull them. */
export const FACADE_CELL_M = 480;

const hex = (...colours: string[]): Tint[] => colours.map(c => [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4), 16)]);
// Muted colours as coastal and interior streets have them; walls are multiplied by a light texture.
const SIDING = hex('d9d3c5', 'c9c4b6', 'b9b8ac', 'a9aea4', '8f9a92', '7f8b92', '9aa5ab', 'c7b79c', 'b3a184', '8c7a66', '6f6a64', 'dfd9cc', 'cfc6a8', '5e666b', 'a07f63', 'e2dfd6');
const STUCCO = hex('dcd3c0', 'd2c7b0', 'c9bda6', 'e0dacd', 'bfb39e', 'cdc9bf', 'b8a68c', 'd8c6a6', 'aaa79d');
const BRICK = hex('9a5f4b', '8a5444', 'a5705a', '7d5648', 'b08a70', '8f7a6c');
const WOOD = hex('8a6a4c', '77604a', '9a7b58', '6d5a49', '5b5148');
const METAL = hex('c9ccca', 'b7bcbb', 'd6d2c4', '8f9ea6', '7a8c86', 'a8a292', '5f7282', 'd9d8d2');
const CONCRETE = hex('c4c1b8', 'b5b2aa', 'd0ccc0', 'a9a69f', 'c6bfb0');
const SHINGLE = hex('5a5855', '4a4a4c', '6a625a', '73675a', '565d5a', '3f4144', '7b7268');
const SEAM = hex('6b7478', '56605e', '7a4b40', '8f9594', '4b5a52', '9aa3a6', '5b5653');
const FLAT = hex('9a9890', '7e7d79', 'b2b0a8', '6c6b69');
const BARN = hex('8e4338', '7f3c33', '9c9488', '857b6d', 'd8d4c8', '6f655a');
const TRIM_LIGHT: Tint = [226, 224, 217], TRIM_DARK: Tint = [72, 70, 68], FOOTING: Tint = [158, 155, 148], STEEL: Tint = [168, 171, 172], GLASS_ROOF: Tint = [206, 216, 216];

type P2 = { readonly x: number; readonly z: number };
/** A rectangle of a building's plan, its long side along (ux, uz). */
interface Rect { cx: number; cz: number; ux: number; uz: number; hl: number; hw: number }
interface Edge { ax: number; az: number; bx: number; bz: number; length: number; ux: number; uz: number; nx: number; nz: number; /** Metres along the outline where it starts. */ from: number }
interface Skin { clad: Clad; tint: Tint }

/** A wing whose side is flush with the main body's would lie in the same planes, roof, fascia and soffit alike. It stands this much in and under, so that the main body covers it. */
const WING_IN_M = .025, WING_UNDER_M = .035;
const tucked = (q: Rect, i: number): Rect => i ? { ...q, hw: q.hw - WING_IN_M * i, hl: q.hl - WING_IN_M * i } : q;
const pickOf = <T>(list: readonly T[], r: number): T => list[Math.min(list.length - 1, Math.floor(r * list.length))]!;

/** Up to `most` rectangles that cover the footprint, the main body first: its roofs then meet in valleys. */
export function coveringRectangles(ring: readonly P2[], shape: FootprintShape, most = 4): Rect[] {
  const whole: Rect = { cx: shape.cx, cz: shape.cz, ux: shape.ux, uz: shape.uz, hl: shape.halfLengthM, hw: shape.halfWidthM };
  if (shape.fill > .9) return [whole];
  const cell = Math.max(.7, shape.halfLengthM / 24), nl = Math.max(1, Math.round(2 * whole.hl / cell)), nw = Math.max(1, Math.round(2 * whole.hw / cell)), dl = 2 * whole.hl / nl, dw = 2 * whole.hw / nw;
  const full = new Uint8Array(nl * nw), open = new Uint8Array(nl * nw);
  const at = (l: number, w: number) => ({ x: whole.cx + whole.ux * l - whole.uz * w, z: whole.cz + whole.uz * l + whole.ux * w });
  let left = 0;
  for (let j = 0; j < nw; j++) for (let i = 0; i < nl; i++) {
    const p = at((i + .5) * dl - whole.hl, (j + .5) * dw - whole.hw);
    if (insideRing(ring, p.x, p.z)) { full[j * nl + i] = 1; open[j * nl + i] = 1; left++; }
  }
  const total = left, out: Rect[] = [], heights = new Int32Array(nl + 1), stack = new Int32Array(nl + 1);
  while (out.length < most && left > total * .06) {
    // Largest rectangle of cells not covered yet (heights of open columns, row by row).
    heights.fill(0); let best = 0, i0 = 0, i1 = 0, j0 = 0, j1 = 0;
    for (let j = 0; j < nw; j++) {
      let top = 0;
      for (let i = 0; i <= nl; i++) {
        const h = i < nl ? (heights[i] = open[j * nl + i] ? heights[i]! + 1 : 0) : 0;
        while (top && heights[stack[top - 1]!]! >= h) {
          const tall = heights[stack[--top]!]!, start = top ? stack[top - 1]! + 1 : 0, size = tall * (i - start);
          if (size > best) { best = size; i0 = start; i1 = i - 1; j1 = j; j0 = j - tall + 1; }
        }
        stack[top++] = i;
      }
    }
    if (best < 3) break;
    // Run it back into the body it adjoins, as a wing's roof runs into the main one.
    const solid = (a0: number, a1: number, b0: number, b1: number) => { for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) if (!full[j * nl + i]) return false; return true; };
    const wide = i1 - i0 >= j1 - j0;
    if (out.length) {
      if (wide || i1 - i0 === j1 - j0) { while (i0 > 0 && solid(i0 - 1, i0 - 1, j0, j1)) i0--; while (i1 < nl - 1 && solid(i1 + 1, i1 + 1, j0, j1)) i1++; }
      if (!wide || i1 - i0 === j1 - j0) { while (j0 > 0 && solid(i0, i1, j0 - 1, j0 - 1)) j0--; while (j1 < nw - 1 && solid(i0, i1, j1 + 1, j1 + 1)) j1++; }
    }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { if (open[j * nl + i]) left--; open[j * nl + i] = 0; }
    const l = (i1 - i0 + 1) * dl / 2, w = (j1 - j0 + 1) * dw / 2, c = at((i0 + i1 + 1) / 2 * dl - whole.hl, (j0 + j1 + 1) / 2 * dw - whole.hw), turned = w > l;
    out.push({ cx: c.x, cz: c.z, ux: turned ? -whole.uz : whole.ux, uz: turned ? whole.ux : whole.uz, hl: Math.max(l, w), hw: Math.min(l, w) });
  }
  return out.length ? out : [whole];
}

/** One building being drawn into the tile's buffers. */
export function entrance(layer:number){
  return [7,8,9,11,14,15,17].includes(layer);
}
export function bayCut(width:number,height:number,layer:number){
  const door=entrance(layer),wide=[8,9,10,11,12,13,14,17].includes(layer);
  return {margin:wide?width*.065:door?Math.max(.1,(width-1.15)/2):width*.19,
    bottom:door?0:height*(wide?.08:.27),lintel:height*(wide?.93:.81),depth:door?.24:.14};
}
const blocks=new WeakMap<FacadeWriter,number[]>();
class Draw {
  readonly trim:FacadeWriter;

  readonly edges: Edge[] = [];
  readonly shape: FootprintShape;
  readonly kind: BuildingKind;
  readonly floor: number; readonly base: number; readonly top: number;
  readonly seed: number;
  constructor(readonly b: PlacedBuilding, readonly main: FacadeWriter, readonly detail: FacadeWriter, readonly anchor: Readonly<Vec3>, trim:FacadeWriter,readonly close:FacadeWriter,readonly flatWall:FacadeWriter) {
    this.trim=trim;
    this.shape = b.shape ?? footprintShape(b.ring); this.kind = b.kind ?? 'house';
    this.base = b.baseY - anchor.y; this.top = b.topY - anchor.y; this.floor = Math.min((b.floorY ?? b.baseY + .7) - anchor.y, this.top - 2.2);
    this.seed = Math.floor(this.r(3) * 255);
    let from = 0;
    for (let i = 0; i < b.ring.length; i++) {
      const p = b.ring[i]!, q = b.ring[(i + 1) % b.ring.length]!, dx = q.x - p.x, dz = q.z - p.z, length = Math.hypot(dx, dz);
      if (length < .02) continue;
      this.edges.push({ ax: p.x - anchor.x, az: p.z - anchor.z, bx: q.x - anchor.x, bz: q.z - anchor.z, length, ux: dx / length, uz: dz / length, nx: dz / length, nz: -dx / length, from });
      from += length;
    }
  }
  r(salt: number) { return buildingRandom(this.b.id, salt); }
  /** How squarely an edge faces the highway, -1..1. */
  facing(e: Edge) { const f = this.b.facing; return f ? e.nx * f.x + e.nz * f.z : 0; }

  /** Wall between two heights over part of an edge. */
  wall(e: Edge, y0: number, y1: number, skin: Skin, open?: Opening, t0 = 0, t1 = e.length, low = 1, high = 1) {
    if (y1 - y0 < .01 || t1 - t0 < .01) return;
    const x0 = e.ax + e.ux * t0, z0 = e.az + e.uz * t0, x1 = e.ax + e.ux * t1, z1 = e.az + e.uz * t1;
    if(this.b.fabric&&pack4.buildings!=='now'&&skin.clad!==CLAD.plain&&this.b.wallMaterial){
      const clad={wood:CLAD.board,brick:CLAD.brick,concrete:CLAD.concrete,metal:CLAD.metal,glass:CLAD.plain}[this.b.wallMaterial];
      skin={clad,tint:this.b.wallMaterial==='glass'?[84,107,122]:skin.tint};
    }
    const cut=open&&pack4.buildings!=='now'&&open.layer<OPENING.soffitLight&&this.facing(e)>-.15
      &&(pack4.buildings!=='c'||entrance(open.layer))&&this.reveal(e,t0,t1,y0,y1,open,skin,low,high);
    (cut?this.flatWall:this.main).quad([x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0], e.nx, 0, e.nz, skin.clad, skin.tint, [e.from + t0, e.from + t1, e.from + t1, e.from + t0], [y0 - this.floor, y0 - this.floor, y1 - this.floor, y1 - this.floor], this.seed, open, low, high);
  }
  private reveal(e:Edge,a:number,b:number,y:number,top:number,o:Opening,skin:Skin,shade0:number,shade1:number){
    const cols=Math.max(1,Math.round(o.u1-o.u0)),rows=Math.max(1,Math.round(o.v1-o.v0));
    const width=(b-a)/cols,height=(top-y)/rows;
    if(width<1.1||height<1.6)return false;
    const door=entrance(o.layer),trim:Skin={clad:CLAD.plain,tint:door?TRIM_DARK:TRIM_LIGHT};
    if(pack4.buildings==="c"&&!door)return;
    const first=this.close.vertices;
    const block=(l:number,r:number,low:number,high:number,depth:number)=>{
      if(pack4.buildings!=='b'){this.ledge(this.trim,e,l,r,depth,low,high,trim);return;}
      let data=blocks.get(this.trim);
      if(!data){
        blocks.set(this.trim,data=[]);
        this.box(this.trim,0,0,1,0,.5,.5,0,1,trim,{bottom:trim});
      }
      const t=(l+r)/2;
      data.push(e.ux*(r-l),0,e.uz*(r-l),0,0,high-low,0,0,-e.uz*depth,0,e.ux*depth,0,
        e.ax+t*e.ux+e.nx*depth/2,low,e.az+t*e.uz+e.nz*depth/2,1);
    };
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const left=a+width*i,right=left+width,base=y+j*height;
      const {margin,bottom,lintel,depth}=bayCut(width,height,o.layer);
      const l=left+margin,r=right-margin,low=base+bottom,high=base+lintel;
      const at=(t:number,h:number,d=0)=>[e.ax+e.ux*t-e.nx*d,h,e.az+e.uz*t-e.nz*d];
      const U=(t:number)=>o.u0+(t-a)/(b-a)*(o.u1-o.u0);
      const V=(h:number)=>o.v0+(h-y)/(top-y)*(o.v1-o.v0);
      const shade=(h:number)=>shade0+(shade1-shade0)*(h-y)/(top-y);
      const panel=(p:number,q:number,h:number,k:number,d=0)=>{
        if(k<=h)return;
        this.close.quad([...at(p,h,d),...at(q,h,d),...at(q,k,d),...at(p,k,d)],e.nx,0,e.nz,skin.clad,skin.tint,
          [p,q,q,p].map(t=>e.from+t),[h,h,k,k].map(t=>t-this.floor),this.seed,
          {...o,u0:U(p),u1:U(q),v0:V(h),v1:V(k)},shade(h),shade(k));
      };
      panel(left,l,base,base+height);panel(r,right,base,base+height);
      panel(l,r,base,low);panel(l,r,high,base+height);panel(l,r,low,high,depth);
      for(const side of [1,-1]){
        const t=side===1?l:r,h=side===1?low:high;
        this.close.quad([...at(t,low),...at(t,low,depth),...at(t,high,depth),...at(t,high)],side*e.ux,0,side*e.uz,
          CLAD.plain,trim.tint,[0,depth,depth,0],[0,0,high-low,high-low],0,undefined,.62,.75);
        this.close.quad([...at(l,h),...at(r,h),...at(r,h,depth),...at(l,h,depth)],0,side,0,
          CLAD.plain,trim.tint,[0,r-l,r-l,0],[0,0,depth,depth],0,undefined,.87,.48);
      }
      block(l-.055,l,low,high,.115);block(r,r+.055,low,high,.115);
      block(l-.055,r+.055,high,high+.074,.13);
      block(l-.09,r+.09,low-.068,low,.21);
      if(door&&j===0&&Math.abs(base-this.floor)<.1){
        for(let k=0;k<3;k++)this.ledge(this.detail,e,l-.17,r+.17,.96-k*.29,base-.55,base-.33+.15*k,{clad:CLAD.concrete,tint:FOOTING});
      }
    }
    this.close.flattenFrom(first,e.ax,e.az,e.nx,e.nz);
    return true;
  }
  /** A strip on a wall that goes on behind it: it stands PROUD_M out, since two faces in one plane would flicker through each other. */
  strip(e: Edge, y0: number, y1: number, tint: Tint) {
    const out = { ...e, ax: e.ax + e.nx * PROUD_M, az: e.az + e.nz * PROUD_M, bx: e.bx + e.nx * PROUD_M, bz: e.bz + e.nz * PROUD_M };
    this.wall(out, y0, y1, { clad: CLAD.plain, tint }, undefined, -PROUD_M, e.length + PROUD_M);
  }
  /** The footing: concrete from under the lowest ground to the floor, with a lit basement storey where the ground falls away. Doors that reach below the floor (`doors`, along one edge) are left out of it. */
  footing(skin: Skin | null, tint: Tint = FOOTING, front: Edge | null = null, doors: readonly { t0: number; t1: number; dropM: number }[] = []) {
    const drop = this.floor - this.base, basement = skin && drop > 3 ? 2.55 : 0;
    const part = (e: Edge, t0: number, t1: number, top: number) => {
      this.wall(e, this.base, Math.min(top, this.floor - basement), { clad: CLAD.concrete, tint }, undefined, t0, t1, .62, .8);
      if (basement && top > this.floor - basement) this.wall(e, this.floor - basement, top, skin!, t1 - t0 > 2.4 ? this.bays(t0 || t1 < e.length ? { length: t1 - t0, from: e.from + t0 } : e, 3.4, OPENING.basement, 1, LIT.rooms, 9) : undefined, t0, t1, .84, .9);
    };
    for (const e of this.edges) {
      let t = 0;
      if (e === front) for (const door of doors) { part(e, t, door.t0, this.floor); part(e, door.t0, door.t1, this.floor - door.dropM); t = door.t1; }
      part(e, t, e.length, this.floor);
    }
  }
  /** An opening range of whole bays along an edge; `storey` keeps the choice of window different on each. */
  bays(e: { length: number; from: number }, widthM: number, layer: number, count = 1, lit: number = LIT.rooms, storey = 0, storeys = 1): Opening {
    const n = Math.max(1, Math.round(e.length / widthM)), u0 = Math.floor(e.from) % 61;
    if(this.b.town&&lit===LIT.rooms&&this.r(910+Math.floor(e.from)+storey)>this.b.town.occupied)lit=LIT.never;
    return { layer, count, lit, u0, u1: u0 + n, v0: storey, v1: storey + storeys };
  }
  /** A box along a direction: sides, top and (unless hidden) underside. */
  box(w: FacadeWriter, cx: number, cz: number, ux: number, uz: number, hl: number, hw: number, y0: number, y1: number, skin: Skin, options: { top?: Skin | null; bottom?: Skin | null; open?: Opening; sides?: boolean } = {}) {
    const c = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([l, q]) => [cx + ux * l! - uz * q!, cz + uz * l! + ux * q!] as const);
    const normals = [[uz, -ux], [ux, uz], [-uz, ux], [-ux, -uz]] as const;
    if (options.sides !== false) for (let i = 0; i < 4; i++) {
      const a = c[i]!, b = c[(i + 1) % 4]!, length = i % 2 ? 2 * hw : 2 * hl, [nx, nz] = normals[i]!;
      w.quad([a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y1, a[1]], nx, 0, nz, skin.clad, skin.tint, [0, length, length, 0], [0, 0, y1 - y0, y1 - y0], this.seed, options.open, .9, 1);
    }
    const flat = (y: number, ny: number, s: Skin, shade: number) => w.quad(c.flatMap(p => [p[0], y, p[1]]), 0, ny, 0, s.clad, s.tint, [0, 2 * hl, 2 * hl, 0], [0, 0, 2 * hw, 2 * hw], this.seed, undefined, shade, shade);
    if (options.top !== null) flat(y1, 1, options.top ?? skin, 1);
    if (options.bottom) flat(y0, -1, options.bottom, .72);
  }

  /** A pitched roof over a rectangle: hipped, or gabled with the wall carried up into the gable. */
  pitched(rect: Rect, eave: number, slope: number, over: number, roof: Skin, trim: Tint, gable: Skin | null, kneeShare = 0, kneeSlope = 0) {
    const w = this.main, { ux, uz } = rect, hl = rect.hl, hw = rect.hw, cx = rect.cx - this.anchor.x, cz = rect.cz - this.anchor.z, thick = .1, endOver = gable ? Math.min(over, .45) : over;
    const at = (l: number, q: number, y: number) => [cx + ux * l - uz * q, y, cz + uz * l + ux * q];
    const edgeY = eave - slope * over + thick, len = Math.hypot(1, slope), ny = 1 / len, nh = slope / len;
    // A gambrel (barn) is steep to the knee and shallower above it.
    const knee = kneeShare ? hw * (1 - kneeShare) : 0, kneeY = eave + (hw - knee) * slope + thick, ridgeY = kneeShare ? kneeY + knee * kneeSlope : eave + slope * hw + thick;
    const ridge = gable ? hl + endOver : Math.max(0, hl - hw), out = hl + endOver;
    for (const side of [-1, 1]) {
      const nx = -uz * side, nz = ux * side, run = (hw + over) * len, q = side * (hw + over);
      if (kneeShare) {
        const mid = (hw + over - knee) * len, len2 = Math.hypot(1, kneeSlope);
        w.quad([...at(-out, q, edgeY), ...at(out, q, edgeY), ...at(out, side * knee, kneeY), ...at(-out, side * knee, kneeY)], nx * nh, ny, nz * nh, roof.clad, roof.tint, [0, 2 * out, 2 * out, 0], [0, 0, mid, mid], this.seed);
        w.quad([...at(-out, side * knee, kneeY), ...at(out, side * knee, kneeY), ...at(out, 0, ridgeY), ...at(-out, 0, ridgeY)], nx * kneeSlope / len2, 1 / len2, nz * kneeSlope / len2, roof.clad, roof.tint, [0, 2 * out, 2 * out, 0], [mid, mid, mid + knee * len2, mid + knee * len2], this.seed);
      } else w.quad([...at(-out, q, edgeY), ...at(out, q, edgeY), ...at(ridge, 0, ridgeY), ...at(-ridge, 0, ridgeY)], nx * nh, ny, nz * nh, roof.clad, roof.tint, [0, 2 * out, out + ridge, out - ridge], [0, 0, run, run], this.seed);
      // Fascia (with its gutter) and, at a gable, the raking barge board.
      w.quad([...at(-out, q, edgeY - .2), ...at(out, q, edgeY - .2), ...at(out, q, edgeY), ...at(-out, q, edgeY)], nx, 0, nz, CLAD.plain, trim, [0, 2 * out, 2 * out, 0], [0, 0, .2, .2]);
      if (gable && !kneeShare) for (const end of [-1, 1]) {
        w.quad([...at(end * out, q, edgeY - .2), ...at(end * out, 0, ridgeY - .2), ...at(end * out, 0, ridgeY), ...at(end * out, q, edgeY)], ux * end, 0, uz * end, CLAD.plain, trim, [0, run, run, 0], [0, 0, .2, .2]);
        w.quad([...at(end * out, q, edgeY - .1), ...at(end * out, 0, ridgeY - .1), ...at(end * hl, 0, ridgeY - .1), ...at(end * hl, q, edgeY - .1)], -nx * nh, -ny, -nz * nh, CLAD.plain, trim, [0, run, run, 0], [0, 0, .4, .4], 0, undefined, .62, .62);
      }
    }
    for (const end of [-1, 1]) {
      const nx = ux * end, nz = uz * end;
      if (gable) {
        // The gable laps the wall under it by 2 cm, a little proud of it: no crack between them, and no two faces in one plane.
        const corner = eave - .02, face = end * (hl + .012), tip = ridgeY - thick, u = [0, 2 * hw, hw, hw], v = [0, 0, tip - eave, tip - eave];
        if (kneeShare) {
          w.quad([...at(face, -hw, corner), ...at(face, hw, corner), ...at(face, knee, kneeY - thick), ...at(face, -knee, kneeY - thick)], nx, 0, nz, gable.clad, gable.tint, [0, 2 * hw, hw + knee, hw - knee], [0, 0, kneeY - eave, kneeY - eave], this.seed);
          w.quad([...at(face, -knee, kneeY - thick), ...at(face, knee, kneeY - thick), ...at(face, 0, tip), ...at(face, 0, tip)], nx, 0, nz, gable.clad, gable.tint, [hw - knee, hw + knee, hw, hw], [kneeY - eave, kneeY - eave, tip - eave, tip - eave], this.seed);
        } else w.quad([...at(face, -hw, corner), ...at(face, hw, corner), ...at(face, 0, tip), ...at(face, 0, tip)], nx, 0, nz, gable.clad, gable.tint, u, v, this.seed, undefined, .9, .8);
      } else {
        const run = (hw + over) * len, tip = at(end * ridge, 0, ridgeY);
        w.quad([...at(end * out, -(hw + over), edgeY), ...at(end * out, hw + over, edgeY), ...tip, ...tip], nx * nh, ny, nz * nh, roof.clad, roof.tint, [0, 2 * (hw + over), hw + over, hw + over], [0, 0, run, run], this.seed);
        w.quad([...at(end * out, -(hw + over), edgeY - .2), ...at(end * out, hw + over, edgeY - .2), ...at(end * out, hw + over, edgeY), ...at(end * out, -(hw + over), edgeY)], nx, 0, nz, CLAD.plain, trim, [0, 2 * hw, 2 * hw, 0], [0, 0, .2, .2]);
      }
    }
    // The boxed soffit, dark in its own shade.
    const soffit = gable ? hl : out;
    w.quad([...at(-soffit, -(hw + over), edgeY - .2), ...at(soffit, -(hw + over), edgeY - .2), ...at(soffit, hw + over, edgeY - .2), ...at(-soffit, hw + over, edgeY - .2)], 0, -1, 0, CLAD.plain, trim, [0, 2 * out, 2 * out, 0], [0, 0, 2 * hw, 2 * hw], 0, undefined, .6, .6);
    return ridgeY;
  }
  /** Flat roof on the footprint itself, with a metal coping round it. */
  flat(coping: Tint, tint: Tint = pickOf(FLAT, this.r(20)), copingM = .28) {
    this.main.cap(this.b.ring, triangulateFootprint(this.b.ring), this.top, this.anchor.x, this.anchor.z, CLAD.membrane, tint);
    if (copingM) for (const e of this.edges) this.strip(e, this.top - copingM, this.top, coping);
  }
  /** Air handlers, vents and hatches on a flat roof, kept inside its edge. */
  roofUnits(most: number) {
    const { shape, b } = this, n = Math.min(most, Math.max(1, Math.round(shape.areaM2 / 320)));
    for (let i = 0, made = 0; i < n * 3 && made < n; i++) {
      const l = (this.r(40 + i * 3) - .5) * 1.7 * shape.halfLengthM, q = (this.r(41 + i * 3) - .5) * 1.6 * shape.halfWidthM, hl = .7 + this.r(42 + i * 3) * 1.1, hw = hl * .62;
      const x = shape.cx + shape.ux * l - shape.uz * q, z = shape.cz + shape.uz * l + shape.ux * q;
      if (![[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([s, t]) => insideRing(b.ring, x + shape.ux * s! * (hl + 1) - shape.uz * t! * (hw + 1), z + shape.uz * s! * (hl + 1) + shape.ux * t! * (hw + 1)))) continue;
      made++;
      this.box(this.detail, x - this.anchor.x, z - this.anchor.z, shape.ux, shape.uz, hl, hw, this.top, this.top + .8 + hl * .5, { clad: CLAD.metal, tint: STEEL }, { top: { clad: CLAD.plain, tint: [120, 122, 122] } });
    }
  }
  /** A sign board on a wall face, `out` metres off it. */
  sign(e: Edge, at: number, y: number, width: number, word: SignWord, out: number) {
    const i = SIGN_WORDS.indexOf(word), row = i % SIGNS_PER_LAYER, h = width / 4, d = out + .16;
    const x0 = e.ax + e.ux * (at - width / 2) + e.nx * d, z0 = e.az + e.uz * (at - width / 2) + e.nz * d, x1 = x0 + e.ux * width, z1 = z0 + e.uz * width;
    this.main.quad([x0, y, z0, x1, y, z1, x1, y + h, z1, x0, y + h, z0], e.nx, 0, e.nz, CLAD.plain, TRIM_LIGHT, [0, width, width, 0], [0, 0, h, h], 0,
      { layer: OPENING.signs + Math.floor(i / SIGNS_PER_LAYER), lit: LIT.always, u0: 0, u1: 1, v0: (row + .02) / SIGNS_PER_LAYER, v1: (row + .98) / SIGNS_PER_LAYER });
  }
  /** Something fixed along a wall: an awning, sign band or balcony. */
  ledge(w: FacadeWriter, e: Edge, t0: number, t1: number, out: number, y0: number, y1: number, skin: Skin, bottom: Skin | null = { clad: CLAD.plain, tint: TRIM_DARK }) {
    const c = (t0 + t1) / 2;
    this.box(w, e.ax + e.ux * c + e.nx * out / 2, e.az + e.uz * c + e.nz * out / 2, e.ux, e.uz, (t1 - t0) / 2, out / 2, y0, y1, skin, { bottom });
  }
  /** Whether something `out` metres deep has room on this wall: clear of the building's own other wings and of what was `placed` before it. */
  room(e: Edge, t0: number, t1: number, out: number, placed: Edge[]): boolean {
    for (let i = 0; i <= 6; i++) for (const deep of [.15, .55, 1]) {
      const t = t0 + (t1 - t0) * i / 6, x = e.ax + e.ux * t + e.nx * out * deep, z = e.az + e.uz * t + e.nz * out * deep;
      if (insideRing(this.b.ring, x + this.anchor.x, z + this.anchor.z)) return false;
      for (const q of placed) { const along = (x - q.ax) * q.ux + (z - q.az) * q.uz, off = (x - q.ax) * q.nx + (z - q.az) * q.nz; if (along > -.1 && along < q.length + .1 && off > -.1 && off < out + .1) return false; }
    }
    placed.push({ ...e, ax: e.ax + e.ux * t0, az: e.az + e.uz * t0, length: t1 - t0 });
    return true;
  }
  post(e: Edge, t: number, out: number, y0: number, y1: number, tint: Tint, r = .07) {
    this.box(this.detail, e.ax + e.ux * t + e.nx * out, e.az + e.uz * t + e.nz * out, e.ux, e.uz, r, r, y0, y1, { clad: CLAD.plain, tint }, { top: null });
  }
  /** The longest edge by a score. */
  best(score: (e: Edge) => number): Edge { return this.edges.reduce((a, e) => score(e) > score(a) ? e : a); }
}

function house(d: Draw) {
  const { shape, kind } = d, small = kind === 'garage' || kind === 'shed', town = kind === 'townhouse', mobile = kind === 'mobile';
  const wallClad: Clad = mobile ? CLAD.siding : kind === 'shed' ? CLAD.board : pickOf([CLAD.siding, CLAD.siding, CLAD.siding, CLAD.stucco, CLAD.stucco, CLAD.board], d.r(10));
  const wall: Skin = { clad: wallClad, tint: pickOf(wallClad === CLAD.stucco ? STUCCO : wallClad === CLAD.board ? WOOD : SIDING, d.r(11)) };
  const lower: Skin = !small && !mobile && d.r(12) < .3 ? pickOf<Skin>([{ clad: CLAD.brick, tint: pickOf(BRICK, d.r(13)) }, { clad: CLAD.stucco, tint: pickOf(STUCCO, d.r(13)) }, { clad: CLAD.board, tint: pickOf(WOOD, d.r(13)) }], d.r(14)) : wall;
  const metalRoof = mobile || d.r(15) < .16, roof: Skin = metalRoof ? { clad: CLAD.seam, tint: pickOf(SEAM, d.r(16)) } : { clad: CLAD.shingle, tint: pickOf(SHINGLE, d.r(16)) };
  const trim = d.r(17) < .72 ? TRIM_LIGHT : TRIM_DARK, tall = d.top - d.floor;
  const rects = small || mobile ? [{ cx: shape.cx, cz: shape.cz, ux: shape.ux, uz: shape.uz, hl: shape.halfLengthM, hw: shape.halfWidthM }] : coveringRectangles(d.b.ring, shape);
  // A few newer houses have a shallow roof hidden behind a flat edge.
  const flatRoof = !small && !mobile && !town && d.r(18) < .07;
  const widest = Math.max(...rects.map(q => q.hw));
  const wanted = mobile ? .2 : kind === 'shed' ? .35 : pickOf([.33, .42, .42, .5, .67], d.r(19)), rise = flatRoof ? 0 : Math.min(wanted * widest, Math.max(.5, tall - 2.35), 4.2), slope = rise / widest, eave = d.top - rise;
  const storeys = Math.max(1, Math.round((eave - d.floor) / 2.75)), storey = (eave - d.floor) / storeys;
  // The street side of a house is not mapped: its id picks one of the long sides.
  const front = d.best(e => e.length * (.55 + .45 * (d.r(5) < .5 ? 1 : -1) * d.facing(e)) + (e.length < 3 ? -50 : 0));
  const doors: { t0: number; t1: number; dropM: number }[] = [];
  for (const e of d.edges) {
    const windows = e.length > 1.7 && !small, o = windows ? d.bays(e, 3.1, OPENING.house, OPENING.houseCount) : undefined;
    let t = 0;
    const groundTop = d.floor + storey;
    if (e === front && e.length > 2.2) {
      const put = (width: number, layer: number) => { const dropM = layer === OPENING.door ? 0 : Math.min(.45, d.floor - d.base); if (dropM) doors.push({ t0: t, t1: Math.min(t + width, e.length), dropM }); d.wall(e, d.floor - dropM, groundTop, lower, { layer, lit: LIT.rooms, u0: 0, u1: 1, v0: 0, v1: 1 }, t, t + width, .88, storeys > 1 ? 1 : .8); t += width; };
      if (kind === 'garage') put(Math.min(e.length, e.length > 5.4 ? 5.8 : 3.4), e.length > 5.4 ? OPENING.garageDouble : OPENING.garage);
      else if (kind === 'shed') put(Math.min(3, e.length), OPENING.door);
      else if (town) while (t + 6 <= e.length + .3) { const width = Math.min(e.length - t, 6); put(width * .52, OPENING.garage); put(width * .48, OPENING.door); }
      else {
        if (!mobile && e.length > 9 && d.r(21) < .7) put(5.6, OPENING.garageDouble); else if (!mobile && e.length > 7 && d.r(21) < .85) put(3.3, OPENING.garage);
        const doorAt = t; put(Math.min(3, e.length - t), OPENING.door);
        // A porch roof on two posts over the door.
        if (e.length > 6 && storey > 2.3 && !mobile) {
          const t1 = Math.min(e.length, doorAt + 3.1), y = d.floor + Math.min(2.5, storey - .15);
          d.ledge(d.detail, e, doorAt, t1, 1.45, y, y + .22, { clad: CLAD.plain, tint: trim }); for (const q of [doorAt + .15, t1 - .15]) d.post(e, q, 1.32, d.base, y, trim);
          d.ledge(d.detail, e, doorAt, t1, 1.45, d.base, d.floor - .02, { clad: CLAD.concrete, tint: FOOTING }, null);
        }
      }
    }
    if (e.length - t > .05) { const rest = { length: e.length - t, from: e.from + t }; d.wall(e, d.floor, groundTop, lower, windows && rest.length > 1.7 ? d.bays(rest, 3.1, OPENING.house, OPENING.houseCount, LIT.rooms, 0) : undefined, t, e.length, .86, storeys > 1 ? 1 : .8); }
    if (storeys > 1) d.wall(e, groundTop, eave, wall, o && { ...o, v0: 1, v1: storeys }, 0, e.length, 1, .8);
  }
  d.footing(small || mobile ? null : lower, mobile ? [120, 118, 112] : FOOTING, front, doors);
  if (flatRoof) { d.flat(trim, undefined, .32); return; }
  // Hips suit broken outlines; a plain rectangle is as often gabled.
  const gabled = small || mobile || town || d.r(22) < (rects.length === 1 ? .62 : .4);
  rects.forEach((q, i) => {
    const gable = (gabled || i > 0 && d.r(23 + i) < .6) && q.hl > q.hw * .8, skin: Skin = d.r(24) < .25 && !small ? { clad: CLAD.board, tint: pickOf(WOOD, d.r(25)) } : wall;
    d.pitched(tucked(q, i), eave - WING_UNDER_M * i, pack4.review==='a'&&i?slope*(1-.07*i):slope, small || mobile ? .25 : .55, roof, trim, gable ? skin : null);
  });
  // Whatever the rectangles leave over is closed at the eave.
  if (shape.fill < .985) d.main.cap(d.b.ring, triangulateFootprint(d.b.ring), eave + .02, d.anchor.x, d.anchor.z, roof.clad, roof.tint);
  const body = rects[0]!, X = body.cx - d.anchor.x, Z = body.cz - d.anchor.z;
  if (town) for (let l = -body.hl + 3; l < body.hl - 1; l += 6) { // a cross gable over each unit
    const side = d.r(5) < .5 ? 1 : -1, depth = body.hw * .5;
    d.pitched({ cx: body.cx + body.ux * l - body.uz * side * depth, cz: body.cz + body.uz * l + body.ux * side * depth, ux: -body.uz, uz: body.ux, hl: depth + .02, hw: 2 }, eave, slope * 1.15, .3, roof, trim, wall);
  }
  if (!small && !mobile && d.r(26) < .5) { // chimney
    const l = (d.r(27) - .5) * body.hl * 1.1, q = (d.r(28) < .5 ? -1 : 1) * body.hw * .35, brick = d.r(29) < .6;
    d.box(d.detail, X + body.ux * l - body.uz * q, Z + body.uz * l + body.ux * q, body.ux, body.uz, .48, .36, eave, d.top + .75, brick ? { clad: CLAD.brick, tint: pickOf(BRICK, d.r(30)) } : wall, { top: { clad: CLAD.plain, tint: TRIM_DARK } });
  } else if (!small) d.box(d.detail, X + body.uz * body.hw * .4, Z - body.ux * body.hw * .4, body.ux, body.uz, .09, .09, eave + rise * .4, eave + rise * .6 + .55, { clad: CLAD.plain, tint: TRIM_DARK });
  if (!small && !mobile && !town && d.r(31) < .45) { // a raised deck on the other long side
    const back = d.best(e => e === front ? -99 : e.length * (1 - .8 * (e.nx * front.nx + e.nz * front.nz)));
    if (back.length > 5) {
      const t0 = back.length * .15, t1 = Math.min(back.length, t0 + 5), y = storeys > 1 && d.r(32) < .5 ? d.floor + storey : d.floor, wood = pickOf(WOOD, d.r(33));
      d.ledge(d.detail, back, t0, t1, 1.65, y - .18, y - .02, { clad: CLAD.board, tint: wood }); d.ledge(d.detail, back, t0, t1, 1.65, y + .55, y + 1, { clad: CLAD.board, tint: wood }, null);
      for (const q of [t0 + .1, t1 - .1]) d.post(back, q, 1.55, d.base, y + 1, wood);
    }
  }
}

function apartment(d: Draw) {
  const hotel = d.kind === 'hotel', tower = d.kind === 'tower', r = d.r(10);
  const wall: Skin = tower ? { clad: CLAD.concrete, tint: pickOf(CONCRETE, d.r(11)) } : r < .4 ? { clad: CLAD.stucco, tint: pickOf(STUCCO, d.r(11)) } : r < .75 ? { clad: CLAD.siding, tint: pickOf(SIDING, d.r(11)) } : { clad: CLAD.brick, tint: pickOf(BRICK, d.r(11)) };
  const lower: Skin = d.r(12) < .5 ? { clad: CLAD.brick, tint: pickOf(BRICK, d.r(13)) } : wall, trim = d.r(14) < .5 ? TRIM_DARK : TRIM_LIGHT;
  const tall = d.top - d.floor, single = d.shape.fill > .82 && d.shape.halfWidthM < 11 && !tower, pitched = single && d.r(15) < .5 && tall > 6.5, slope = .3, rise = pitched ? slope * d.shape.halfWidthM : .7, eave = d.top - rise;
  const n = Math.max(1, Math.round((eave - d.floor) / 2.95)), storey = (eave - d.floor) / n, glassTower = tower && d.r(16) < .5;
  const layer = glassTower ? OPENING.curtain : hotel ? OPENING.punched : OPENING.apartment, count = glassTower || hotel ? 1 : OPENING.apartmentCount, width = hotel ? 3.6 : 4;
  d.footing(null);
  let balconies = 0; const placed: Edge[] = [];
  for (const e of d.edges) {
    const o = e.length > 2.2 ? d.bays(e, width, layer, count, LIT.rooms, 0) : undefined, shop = hotel && d.facing(e) > .3 && e.length > 5;
    d.wall(e, d.floor, d.floor + storey, lower, shop ? d.bays(e, 3.4, OPENING.shop, 1, LIT.business) : o, 0, e.length, .85, 1);
    d.wall(e, d.floor + storey, eave, wall, o && { ...o, v0: 1, v1: n }, 0, e.length, 1, .92);
    if (!pitched) d.wall(e, eave, d.top, wall, undefined, 0, e.length, .95, 1);
    // Balconies stand under every second bay's patio door.
    if (!hotel && !glassTower && e.length > 8) {
      const bays = Math.round(e.length / width), w = e.length / bays;
      for (let i = Math.floor(d.r(17) * 2); i < bays; i += 2) if (d.room(e, i * w + w * .1, i * w + w * .72, 1.35, placed)) for (let s = 1; s < n && balconies < 90; s++, balconies++) {
        const y = d.floor + storey * s; d.ledge(d.detail, e, i * w + w * .1, i * w + w * .72, 1.35, y - .16, y + .95, { clad: d.r(18) < .5 ? CLAD.metal : CLAD.plain, tint: trim });
      }
    }
  }
  if (pitched) d.pitched({ cx: d.shape.cx, cz: d.shape.cz, ux: d.shape.ux, uz: d.shape.uz, hl: d.shape.halfLengthM, hw: d.shape.halfWidthM }, eave, slope, .6, { clad: CLAD.shingle, tint: pickOf(SHINGLE, d.r(19)) }, trim, d.r(21) < .4 ? wall : null);
  else { d.flat(trim); d.roofUnits(5); }
  if (pitched && d.shape.fill < .985) d.main.cap(d.b.ring, triangulateFootprint(d.b.ring), eave, d.anchor.x, d.anchor.z, CLAD.shingle, pickOf(SHINGLE, d.r(19)));
  if (tower && insideRing(d.b.ring, d.shape.cx, d.shape.cz)) d.box(d.main, d.shape.cx - d.anchor.x, d.shape.cz - d.anchor.z, d.shape.ux, d.shape.uz, d.shape.halfLengthM * .3, d.shape.halfWidthM * .35, d.top, d.top + 3.2, wall);
  if (hotel) { const e = d.best(e => e.length * (.4 + d.facing(e))); if (e.length > 7) d.sign(e, e.length / 2, eave - 1.6, Math.min(7, e.length * .5), 'HOTEL', .05); }
}

const SHOP_WORDS: readonly SignWord[] = ['CAFE', 'GROCERY', 'BAKERY', 'PHARMACY', 'HARDWARE', 'TIRES', 'FURNITURE', 'DENTAL', 'PIZZA', 'AUTO PARTS'];
function shops(d: Draw) {
  const r = d.r(10), wall: Skin = r < .4 ? { clad: CLAD.stucco, tint: pickOf(STUCCO, d.r(11)) } : r < .65 ? { clad: CLAD.brick, tint: pickOf(BRICK, d.r(11)) } : r < .85 ? { clad: CLAD.siding, tint: pickOf(SIDING, d.r(11)) } : { clad: CLAD.board, tint: pickOf(WOOD, d.r(11)) };
  const tall = d.top - d.floor, upper = tall > 7, ground = upper ? 3.6 : Math.min(3.6, tall - .9), band = pickOf<Skin>([{ clad: CLAD.metal, tint: pickOf(SEAM, d.r(12)) }, { clad: CLAD.board, tint: pickOf(WOOD, d.r(12)) }, { clad: CLAD.stucco, tint: pickOf(STUCCO, d.r(12)) }], d.r(13));
  const front = d.best(e => e.length * (.35 + d.facing(e)));
  d.footing(null);
  for (const e of d.edges) {
    const glazed = e.length > 3 && (e === front || d.facing(e) > .55 || d.r(14) < .5 && e.length > 6 && d.facing(e) > -.3);
    if (glazed) {
      // One unit every 9 m or so: glazing, a door bay, glazing, its own sign on the band.
      const units = Math.max(1, Math.round(e.length / (d.b.town?.bay??9))), w = e.length / units, door = Math.min(w, 3.2);
      for (let i = 0; i < units; i++) {
        const t = i * w, mid = t + (w - door) * (.3 + .4 * d.r(50 + i)), part = (a: number, b: number, layer: number) => b - a > .4 && d.wall(e, d.floor, d.floor + ground, wall, { ...d.bays({ length: b - a, from: e.from + a }, 3.2, layer, 1, LIT.business), ...(layer === OPENING.shopDoor ? { u0: 0, u1: 1 } : {}) }, a, b, .9, .62);
        part(t, mid, OPENING.shop); part(mid, mid + door, OPENING.shopDoor); part(mid + door, t + w, OPENING.shop);
        if (e === front && w > 4) d.sign(e, t + w / 2, d.floor + ground + .02, Math.min(4.4, w * .62), pickOf(SHOP_WORDS, d.r(60 + i)), 1.25);
      }
      d.ledge(d.main, e, 0, e.length, d.b.town ? .7+d.b.town.pitched : 1.25, d.floor + ground - .45, d.floor + ground + (e === front ? 1.35 : .3), band);
    } else {
      const door = e.length > 5 && d.r(15) < .7 ? 3 : 0;
      if (door) d.wall(e, d.floor, d.floor + ground, wall, { layer: OPENING.manDoor, lit: LIT.business, u0: 0, u1: 1, v0: 0, v1: ground / 2.9 }, 0, door, .82, 1);
      d.wall(e, d.floor, d.floor + ground, wall, undefined, door, e.length, .82, 1);
    }
    d.wall(e, d.floor + ground, d.top, wall, upper && e.length > 2.5 ? d.bays(e, 3.4, OPENING.punched, 1, LIT.rooms, 1, Math.max(1, Math.round((tall - ground) / 3.3))) : undefined);
  }
  if (!upper && d.shape.fill > .93 && d.shape.halfWidthM < 9 && d.r(16) < (d.b.town?.pitched??.35)) {
    const slope = .26+.32*(d.b.town?.pitched??.3125); d.pitched({ cx: d.shape.cx, cz: d.shape.cz, ux: d.shape.ux, uz: d.shape.uz, hl: d.shape.halfLengthM, hw: d.shape.halfWidthM }, d.top - .1, slope, .5, { clad: CLAD.seam, tint: pickOf(SEAM, d.r(17)) }, TRIM_DARK, null);
  } else { d.flat(d.r(18) < .5 ? TRIM_DARK : TRIM_LIGHT); d.roofUnits(8); }
}

function bigBox(d: Draw) {
  const wall: Skin = d.r(10) < .65 ? { clad: CLAD.concrete, tint: pickOf(CONCRETE, d.r(11)) } : { clad: CLAD.stucco, tint: pickOf(STUCCO, d.r(11)) }, accent = pickOf([...BRICK, ...SEAM], d.r(12));
  const front = d.best(e => e.length * (.35 + d.facing(e)));
  d.footing(null);
  for (const e of d.edges) {
    const dark: Skin = { clad: CLAD.concrete, tint: accent };
    d.wall(e, d.floor, d.floor + 1.1, dark, undefined, 0, e.length, .8, 1);
    const docks = e !== front && e.length > 24 && d.facing(e) < .2, o = docks ? { ...d.bays(e, 11, OPENING.dock, 1, LIT.business), v0: 0 } : undefined;
    d.wall(e, d.floor + 1.1, d.top - 1.6, wall, undefined);
    if (o) { const n = Math.min(6, Math.floor(e.length / 12)); for (let i = 0; i < n; i++) { const t = 6 + i * 6; d.ledge(d.main, e, t, t + 4.2, .3, d.floor, d.floor + 4.4, wall); dockDoor(d, e, t + .1, t + 4.1, .32); } }
    d.wall(e, d.top - 1.6, d.top - .9, dark); d.wall(e, d.top - .9, d.top, wall);
  }
  if (front.length > 16) {
    const w = Math.min(22, front.length * .4), t0 = front.length * (.3 + .3 * d.r(13)) - w * .2, t1 = Math.min(front.length - 1, t0 + w), y = d.floor + 4.2;
    d.ledge(d.main, front, t0, t1, 1.6, y, d.top + 1.5, { clad: wall.clad, tint: accent });
    for (const [a, b] of [[t0, t0 + 1.1], [t1 - 1.1, t1]] as const) d.ledge(d.main, front, a, b, 1.6, d.base, y, { clad: CLAD.concrete, tint: accent }, null);
    faceQuad(d, front, t0 + 1.1, t1 - 1.1, .06, d.floor, y, { ...d.bays({ length: t1 - t0 - 2.2, from: 0 }, 3.2, OPENING.shopDoor, 1, LIT.business) });
    d.sign(front, (t0 + t1) / 2, y + .7, Math.min(11, (t1 - t0) * .7), pickOf(['GROCERY', 'HARDWARE', 'FURNITURE'] as const, d.r(14)), 1.6);
  }
  d.flat(TRIM_LIGHT); d.roofUnits(14);
}
/** A flat panel just off a wall: doors set in a pier or portal. */
function faceQuad(d: Draw, e: Edge, t0: number, t1: number, out: number, y0: number, y1: number, open: Opening) {
  const x0 = e.ax + e.ux * t0 + e.nx * out, z0 = e.az + e.uz * t0 + e.nz * out, x1 = e.ax + e.ux * t1 + e.nx * out, z1 = e.az + e.uz * t1 + e.nz * out;
  d.main.quad([x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0], e.nx, 0, e.nz, CLAD.plain, TRIM_DARK, [0, t1 - t0, t1 - t0, 0], [0, 0, y1 - y0, y1 - y0], d.seed, open, .85, .75);
}
const dockDoor = (d: Draw, e: Edge, t0: number, t1: number, out: number) => faceQuad(d, e, t0, t1, out, d.floor, d.floor + 4.2, { layer: OPENING.dock, lit: LIT.business, u0: 0, u1: 1, v0: 0, v1: 1 });

function warehouse(d: Draw) {
  const metal = d.r(10) < .68, wall: Skin = metal ? { clad: CLAD.metal, tint: pickOf(METAL, d.r(11)) } : { clad: CLAD.concrete, tint: pickOf(CONCRETE, d.r(11)) }, trim = pickOf(SEAM, d.r(12));
  const { shape } = d, tall = d.top - d.floor, pitched = shape.fill > .9 && shape.halfWidthM < 24 && d.r(13) < (metal ? .8 : .2), slope = .12 + .1 * d.r(14), rise = pitched ? Math.min(tall * .35, slope * shape.halfWidthM) : 0, eave = d.top - rise;
  const front = d.best(e => e.length * (1 + .6 * d.facing(e)));
  d.footing(null);
  for (const e of d.edges) {
    let t = 0;
    const doors = e === front || e.length > 18 && d.r(15) < .6 ? Math.min(8, Math.floor((e.length - 4) / 7)) : 0, doorTop = Math.min(4.2, eave - d.floor - .4);
    if (e === front && e.length > 6) { d.wall(e, d.floor, d.floor + doorTop, wall, { layer: OPENING.manDoor, lit: LIT.business, u0: 0, u1: 1, v0: 0, v1: doorTop / 2.9 }, 0, 3, .82, 1); t = 3; }
    for (let i = 0; i < doors; i++) { // loading doors with blank wall between
      const at = t + 1.2, end = Math.min(e.length, at + 4); if (e.length - at < 4) break;
      d.wall(e, d.floor, d.floor + doorTop, wall, undefined, t, at, .82, 1); d.wall(e, d.floor, d.floor + doorTop, wall, { layer: OPENING.dock, lit: LIT.business, u0: 0, u1: 1, v0: 0, v1: 1 }, at, end, .82, 1); t = end + (i % 3 === 2 ? 3 : 1.4);
      d.wall(e, d.floor, d.floor + doorTop, wall, undefined, end, Math.min(e.length, t), .82, 1); t = Math.min(t, e.length);
    }
    d.wall(e, d.floor, d.floor + doorTop, wall, undefined, t, e.length, .82, 1);
    const strip = eave - d.floor - doorTop > 1.6 && e.length > 8 && d.r(16) < .55;
    d.wall(e, d.floor + doorTop, eave, wall, strip ? { ...d.bays(e, 4, OPENING.clerestory, 1, LIT.business), v0: Math.max(0, 1 - (eave - d.floor - doorTop) / 3), v1: 1 } : undefined);
  }
  if (pitched) d.pitched({ cx: shape.cx, cz: shape.cz, ux: shape.ux, uz: shape.uz, hl: shape.halfLengthM, hw: shape.halfWidthM }, eave, rise / shape.halfWidthM, .25, { clad: CLAD.seam, tint: pickOf(METAL, d.r(17)) }, trim, wall);
  else { d.flat(trim, undefined, .45); d.roofUnits(8); }
  if (front.length > 12 && d.r(18) < .5) d.sign(front, front.length - 5, d.floor + Math.min(tall - rise - 2, 4.5), 6, pickOf(['STORAGE', 'LUMBER', 'AUTO PARTS', 'TIRES'] as const, d.r(19)), .03);
}

function office(d: Draw) {
  const civic = d.kind === 'civic', r = d.r(10), wall: Skin = r < .4 ? { clad: CLAD.brick, tint: pickOf(BRICK, d.r(11)) } : r < .75 ? { clad: CLAD.concrete, tint: pickOf(CONCRETE, d.r(11)) } : { clad: CLAD.stucco, tint: pickOf(STUCCO, d.r(11)) };
  const n = Math.max(1, Math.round((d.top - d.floor - .6) / 3.5)), storey = (d.top - d.floor - .6) / n, layer = civic ? pickOf([OPENING.punched, OPENING.ribbon], d.r(12)) : pickOf([OPENING.ribbon, OPENING.curtain, OPENING.punched], d.r(12));
  const front = d.best(e => e.length * (.4 + d.facing(e)));
  d.footing(null);
  for (const e of d.edges) {
    d.wall(e, d.floor, d.floor + n * storey, wall, e.length > 2.4 ? d.bays(e, 3.3, layer, 1, LIT.rooms, 0, n) : undefined, 0, e.length, .85, 1);
    d.wall(e, d.floor + n * storey, d.top, wall);
  }
  if (front.length > 8) {
    const c = front.length / 2; d.ledge(d.main, front, c - 3, c + 3, 1.6, d.floor + 2.9, d.floor + 3.25, { clad: CLAD.plain, tint: TRIM_DARK });
    faceQuad(d, front, c - 1.6, c + 1.6, .12, d.floor, d.floor + 2.9, { layer: OPENING.shopDoor, lit: LIT.business, u0: 0, u1: 1, v0: 0, v1: .84 });
    for (const q of [c - 2.8, c + 2.8]) d.post(front, q, 1.45, d.base, d.floor + 2.9, TRIM_DARK, .1);
    if (!civic) d.sign(front, c, d.top - 1.7, Math.min(5, front.length * .4), 'OFFICES', .02);
  }
  d.flat(d.r(13) < .5 ? TRIM_DARK : TRIM_LIGHT); d.roofUnits(9);
  if (civic && d.shape.halfWidthM > 9 && insideRing(d.b.ring, d.shape.cx, d.shape.cz)) d.box(d.main, d.shape.cx - d.anchor.x, d.shape.cz - d.anchor.z, d.shape.ux, d.shape.uz, Math.min(9, d.shape.halfLengthM * .3), d.shape.halfWidthM * .4, d.top, d.top + 2.6, wall, { top: { clad: CLAD.membrane, tint: FLAT[0]! } });
}

function motel(d: Draw) {
  const wall: Skin = d.r(10) < .5 ? { clad: CLAD.stucco, tint: pickOf(STUCCO, d.r(11)) } : { clad: CLAD.siding, tint: pickOf(SIDING, d.r(11)) }, trim = d.r(12) < .5 ? TRIM_DARK : TRIM_LIGHT, { shape } = d;
  const slope = .28, single = shape.fill > .8, rise = single ? Math.min(slope * shape.halfWidthM, 2.4) : .6, eave = Math.max(d.floor + 2.4, d.top - rise), n = Math.max(1, Math.round((eave - d.floor) / 2.75)), storey = (eave - d.floor) / n;
  const front = d.best(e => e.length * (1.1 + d.facing(e)));
  d.footing(null);
  for (const e of d.edges) {
    const rooms = e.length > 9 && (e.nx * front.nx + e.nz * front.nz > .8);
    d.wall(e, d.floor, eave, wall, rooms ? d.bays(e, 4, OPENING.motel, 1, LIT.rooms, 0, n) : e.length > 3 ? d.bays(e, 4, OPENING.house, OPENING.houseCount, LIT.rooms, 0, n) : undefined, 0, e.length, .85, .7);
    if (!rooms) continue;
    // The open walkway past the upper rooms, its rail and posts.
    for (let s = 1; s < n; s++) { const y = d.floor + s * storey; d.ledge(d.main, e, 0, e.length, 1.5, y - .22, y, { clad: CLAD.concrete, tint: FOOTING }); d.ledge(d.detail, e, 0, e.length, 1.5, y + .5, y + 1, { clad: CLAD.metal, tint: trim }, null); }
    for (let t = .2; t <= e.length; t += Math.max(3.9, e.length / 14)) d.post(e, t, 1.4, d.base, eave, trim);
  }
  if (single) d.pitched({ cx: shape.cx, cz: shape.cz, ux: shape.ux, uz: shape.uz, hl: shape.halfLengthM, hw: shape.halfWidthM }, eave, rise / shape.halfWidthM, 1.55, { clad: CLAD.shingle, tint: pickOf(SHINGLE, d.r(13)) }, trim, d.r(14) < .5 ? wall : null);
  else for (const e of d.edges) d.wall(e, eave, d.top, wall);
  if (!single) d.flat(trim);
  d.sign(front, Math.min(front.length / 2, 5), eave - .2, Math.min(5, front.length * .5), 'MOTEL', 1.55);
}

function barn(d: Draw) {
  const { shape, kind } = d, glass = kind === 'greenhouse', metal = kind === 'farmshed' || d.r(10) < .3;
  const wall: Skin = glass ? { clad: CLAD.plain, tint: GLASS_ROOF } : metal ? { clad: CLAD.metal, tint: pickOf(METAL, d.r(11)) } : { clad: CLAD.board, tint: pickOf(BARN, d.r(11)) }, roof: Skin = glass ? { clad: CLAD.seam, tint: GLASS_ROOF } : { clad: CLAD.seam, tint: pickOf(METAL, d.r(12)) };
  const tall = d.top - d.floor, gambrel = !metal && !glass && shape.fill > .85 && d.r(13) < .45 && tall > 6, slope = gambrel ? 1.5 : metal || glass ? .3 : .6, share = .38, upper = .45;
  const full = gambrel ? shape.halfWidthM * (share * slope + (1 - share) * upper) : slope * shape.halfWidthM, scale = Math.min(1, Math.max(.6, tall - 2.4) / full), eave = d.top - full * scale;
  const end = d.best(e => -Math.abs(e.length - 2 * shape.halfWidthM) + d.facing(e) * 2);
  d.footing(null);
  for (const e of d.edges) {
    const h = eave - d.floor;
    if (e === end && e.length > 5 && !glass) {
      const w = Math.min(e.length, 4.6), t = (e.length - w) / 2; d.wall(e, d.floor, eave, wall, undefined, 0, t, .8, .85); d.wall(e, d.floor, eave, wall, { layer: OPENING.barnDoor, u0: 0, u1: 1, v0: 0, v1: Math.max(.9, h / 4) }, t, t + w, .8, .85); d.wall(e, d.floor, eave, wall, undefined, t + w, e.length, .8, .85);
    } else d.wall(e, d.floor, eave, wall, glass ? { ...d.bays(e, 3.2, OPENING.curtain, 1, LIT.never), v0: .3, v1: 1 } : e.length > 12 && !metal ? { ...d.bays(e, 5, OPENING.house + 3, 1, LIT.never), v0: .2, v1: .2 + h / 2.9 } : undefined, 0, e.length, .8, .85);
  }
  d.pitched({ cx: shape.cx, cz: shape.cz, ux: shape.ux, uz: shape.uz, hl: shape.halfLengthM, hw: shape.halfWidthM }, eave, slope * scale, .4, roof, metal || glass ? STEEL : TRIM_LIGHT, wall, gambrel ? share : 0, upper * scale);
  if (shape.fill < .985) d.main.cap(d.b.ring, triangulateFootprint(d.b.ring), eave, d.anchor.x, d.anchor.z, roof.clad, roof.tint);
  if (kind === 'farmshed') for (let l = -shape.halfLengthM + 5; l < shape.halfLengthM - 3; l += 9) d.box(d.detail, shape.cx - d.anchor.x + shape.ux * l, shape.cz - d.anchor.z + shape.uz * l, shape.ux, shape.uz, .5, .5, d.top - .3, d.top + .55, { clad: CLAD.plain, tint: STEEL });
}

function church(d: Draw) {
  const wall: Skin = d.r(10) < .6 ? { clad: CLAD.siding, tint: [228, 225, 216] } : { clad: CLAD.brick, tint: pickOf(BRICK, d.r(11)) }, { shape } = d, tall = d.top - d.floor, slope = Math.min(.95, (tall - 2.6) / shape.halfWidthM), eave = d.top - slope * shape.halfWidthM, roof: Skin = { clad: CLAD.shingle, tint: pickOf(SHINGLE, d.r(12)) };
  d.footing(null);
  const end = d.best(e => -Math.abs(e.length - 2 * shape.halfWidthM) + 3 * d.facing(e));
  for (const e of d.edges) d.wall(e, d.floor, eave, wall, e === end && e.length > 3 ? { layer: OPENING.door, lit: LIT.never, u0: 0, u1: Math.max(1, Math.round(e.length / 4)), v0: 0, v1: (eave - d.floor) / 2.9 } : e.length > 3 ? { ...d.bays(e, 3.6, OPENING.church, 1, LIT.rooms), v0: 0, v1: 1 } : undefined, 0, e.length, .85, .85);
  const rects = coveringRectangles(d.b.ring, shape, 3); rects.forEach((q, i) => d.pitched(tucked(q, i), eave - WING_UNDER_M * i, pack4.review==='a'&&i?slope*(1-.07*i):slope, .45, roof, TRIM_LIGHT, i ? null : wall));
  if (shape.fill < .985) d.main.cap(d.b.ring, triangulateFootprint(d.b.ring), eave, d.anchor.x, d.anchor.z, roof.clad, roof.tint);
  // A small belfry and spire near the entrance end.
  const body = rects[0]!, side = (end.nx * body.ux + end.nz * body.uz) >= 0 ? 1 : -1, l = side * Math.max(0, body.hl - 2.2), x = body.cx + body.ux * l - d.anchor.x, z = body.cz + body.uz * l - d.anchor.z, y = d.top + 1.6;
  d.box(d.main, x, z, body.ux, body.uz, 1.1, 1.1, eave, y, wall, { top: null });
  d.pitched({ cx: x + d.anchor.x, cz: z + d.anchor.z, ux: body.ux, uz: body.uz, hl: 1.1, hw: 1.1 }, y, 2.6, .15, roof, TRIM_LIGHT, null);
}

function canopy(d: Draw) {
  const deep = Math.min(.7, (d.top - d.floor) * .2), y = d.top - deep, trim = pickOf(SEAM, d.r(10));
  for (const e of d.edges) d.wall(e, y, d.top, { clad: CLAD.plain, tint: e.length > 4 ? trim : TRIM_LIGHT });
  const tris = triangulateFootprint(d.b.ring);
  d.main.cap(d.b.ring, tris, d.top, d.anchor.x, d.anchor.z, CLAD.membrane, FLAT[1]!);
  const s = d.shape, x = s.cx - d.anchor.x, z = s.cz - d.anchor.z;
  d.main.quad([[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([l, q]) => [x + s.ux * l! * s.halfLengthM * .97 - s.uz * q! * s.halfWidthM * .97, y + .02, z + s.uz * l! * s.halfLengthM * .97 + s.ux * q! * s.halfWidthM * .97]), 0, -1, 0, CLAD.plain, TRIM_LIGHT, [0, 4, 4, 0], [0, 0, 4, 4], 0,
    { layer: OPENING.soffitLight, lit: LIT.always, u0: 0, u1: Math.max(1, Math.round(s.halfLengthM / 2)), v0: 0, v1: Math.max(1, Math.round(s.halfWidthM / 2)) }, .85, .85);
  for (const p of canopyPosts(d.b.ring, s)) d.box(d.main, p.x - d.anchor.x, p.z - d.anchor.z, s.ux, s.uz, CANOPY_POST_M, CANOPY_POST_M, d.base, y, { clad: CLAD.plain, tint: STEEL }, { top: null });
}
function tank(d: Draw) {
  const tint = pickOf([[214, 214, 208], [188, 192, 190], [150, 122, 100]] as Tint[], d.r(10)), skin: Skin = { clad: CLAD.plain, tint }, { ring } = d.b, cx = ring.reduce((s, p) => s + p.x, 0) / ring.length - d.anchor.x, cz = ring.reduce((s, p) => s + p.z, 0) / ring.length - d.anchor.z, peak = d.top + .12 * d.shape.halfWidthM;
  d.footing(null);
  for (const e of d.edges) {
    d.wall(e, d.floor, d.top, skin, undefined, 0, e.length, .85, 1); d.strip(e, d.top - .15, d.top + .05, STEEL);
    d.main.quad([e.ax, d.top, e.az, e.bx, d.top, e.bz, cx, peak, cz, cx, peak, cz], e.nx * .12, .99, e.nz * .12, CLAD.plain, tint, [0, 1, 1, 0], [0, 0, 1, 1]);
  }
}

const DRAW: Readonly<Record<BuildingKind, (d: Draw) => void>> = { house, townhouse: house, mobile: house, garage: house, shed: house, apartment, tower: apartment, hotel: apartment, retail: shops, bigbox: bigBox, warehouse, office, civic: office, motel, church, barn, farmshed: barn, greenhouse: barn, canopy, tank };

/**
 * Draws a tile's buildings into one mesh of walls and roofs and one of small parts per
 * FACADE_CELL_M square. Yields after each building, so the streaming installer can hand the
 * frame back.
 */
export function* facadeSteps(buildings: readonly PlacedBuilding[], anchor: Readonly<Vec3>): Generator<void, FacadeMesh[], void> {
  const size=pack4.buildings==="now"?FACADE_CELL_M:112;
  const cells = new Map<string, { close:FacadeWriter;flat:FacadeWriter;main: FacadeWriter; trim:FacadeWriter; detail: FacadeWriter }>();
  for (const b of buildings) {
    const key = `${Math.floor(((b.bbox[0] + b.bbox[2]) / 2 - anchor.x) / size)},${Math.floor(((b.bbox[1] + b.bbox[3]) / 2 - anchor.z) / size)}`;
    let cell = cells.get(key); if (!cell) cells.set(key, cell = { close:new FacadeWriter('bay-'+key,false),flat:new FacadeWriter('flat-'+key,false),trim:new FacadeWriter('near-'+key,true), main: new FacadeWriter(key, false), detail: new FacadeWriter(key, true) });
    const d = new Draw(b, cell.main, cell.detail, anchor,cell.trim,cell.close,cell.flat);
    if (d.edges.length > 2) {
      DRAW[d.kind](d);
      if(pack4.buildings!=='now')frontage(d);
      if(pack4.buildings!=='now'&&d.kind!=='tank'&&d.kind!=='canopy'){
        const e=d.best(e=>e.length*(1+d.facing(e)));
        d.ledge(d.detail,e,0,e.length,.16,d.top-.16,d.top-.04,{clad:CLAD.metal,tint:STEEL});
        d.post(e,.12,.085,d.base,d.top-.1,STEEL,.052);
        if(b.service&&e.length>6){
          const school=b.service==='school',centre=e.length/2,w=Math.min(e.length*.44,school?3.6:5.5);
          const reach=school?1.75:2.3,y=Math.min(d.top-.82,d.floor+3.1);
          d.ledge(d.detail,e,centre-w,centre+w,reach,y,y+.24,{clad:CLAD.metal,tint:school?[132,71,47]:[50,79,91]});
          for(const side of [-1,1]){
            d.post(e,centre+side*(w-.24),reach-.2,d.base,y,STEEL,.11);
            if(school)d.post(e,centre+side*(w-.56),reach-.2,d.base,y,STEEL,.065);
          }
          d.sign(e,centre,y-.35,Math.min(3,w),school?'ELM SCHOOL':'CEDAR STOP',reach);
        }
      }
    }
    yield;
  }
  return [...cells.values()].flatMap(c => [c.main, c.detail,c.trim,c.close].filter(w => w.vertices > 0).map(w => {
    const mesh=w.finish(),data=blocks.get(w);
    if(w===c.close)mesh.flat=c.flat.finish();
    if(data)mesh.instances=Float32Array.from(data);
    return mesh;
  }));
}

/** Only detail geometry here. No additional triangles in the distant shell. */
function frontage(d:Draw){
 const e=d.best(edge=>edge.length*(1+d.facing(edge)));
 if(e.length<4||d.top-d.floor<2.5)return;
 const mid=e.length/2,h=d.floor,roof=d.top;
 const band=(at:number,w:number,y:number,t:number,depth:number,tint:Tint=STEEL)=>{
   if(at-w/2<0||at+w/2>e.length||y+t>roof)return;
   d.ledge(d.detail,e,at-w/2,at+w/2,depth,y,y+t,{clad:CLAD.plain,tint});
 };
 const bays=(pitch:number,draw:(x:number,w:number)=>void)=>{
   const n=Math.min(16,Math.max(1,Math.floor(e.length/pitch))),w=e.length/n;
   for(let i=0;i<n;i++)draw((i+.5)*w,w);
 };
 switch(d.kind){
   case 'house':case 'mobile':
     band(.87,.45,h+1.1,.48,.17,TRIM_DARK);band(.87,.51,h+1.58,.06,.22);break;
   case 'townhouse':
     bays(5,(x,w)=>{band(x,w*.58,h+2.22,.14,.72);band(x-w*.33,.29,h+1,.42,.12,TRIM_DARK);});break;
   case 'apartment':case 'tower':case 'hotel':
     bays(4,(x,w)=>{for(let y=h+3.3;y+1<roof;y+=3.15){
       band(x,w*.64,y,.12,.24);d.post(e,x-w*.31,.21,y,y+.87,STEEL,.024);
       d.post(e,x+w*.31,.21,y,y+.87,STEEL,.024);
     }});break;
   case 'retail':case 'bigbox':
     bays(d.kind==='retail'?4:9,(x,w)=>{band(x,w*.91,h+2.7,.22,.96,TRIM_DARK);band(x,w*.84,h+2.64,.06,.92,[242,226,185]);});break;
   case 'motel':
     bays(4,(x,w)=>{for(let i=0;i<4;i++)band(x+w*.28,.61,h+.53+i*.074,.042,.19);});break;
   case 'warehouse':case 'garage':
     bays(6,(x,w)=>{for(const sign of [-1,1])band(x+sign*w*.32,.17,h+.18,.6,.23,TRIM_DARK);});break;
   case 'church':
     band(mid,.15,h+2.55,1.6,.18);band(mid,1,h+3.55,.15,.2);break;
   case 'barn':case 'farmshed':case 'shed':
     band(mid,e.length*.79,h+2.31,.1,.21,TRIM_DARK);
     for(const side of [-1,1])band(mid+side*.25,.09,h+1,.42,.17);break;
   case 'greenhouse':bays(2,x=>d.post(e,x,.035,h,roof-.2,STEEL,.03));break;
   case 'civic':case 'office':
     bays(d.b.service==='school'?3:5,(x,w)=>band(x,w*.91,h+2.16,.08,.48,d.b.service==='school'?[151,69,48]:STEEL));break;
 }
}
