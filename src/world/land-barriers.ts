/** Fences and walls beside the road, where the map shows them: chain-link, rail and board fences, noise walls, retaining and garden walls and hedges. */
import { BARRIERS, LAND } from './land-classes';
import { LAND_STEP_M } from './land-map';
import { FACE, ownsRoutePoint, type Rgb, type ThingBuilder, type ThingsInput } from './land-things';
import type { Ground, FenceStanding } from './land-wires';

const HEIGHT_M: readonly number[] = [1.8, 1.2, 1.7, 3.6, 1.6, 1.4, 1.6];
const POST: Rgb = [146, 150, 152], MESH: Rgb = [158, 162, 164], TIMBER: Rgb = [118, 100, 80], BRICK: Rgb = [128, 104, 86], CAP: Rgb = [150, 128, 110], CONCRETE: Rgb = [150, 148, 142], LEAF: Rgb = [62, 84, 44];
const STEP_M = 3;
const flexible = (kind:number) => kind===BARRIERS.chainLink || kind===BARRIERS.railFence || kind===BARRIERS.boardFence;
/** How thick the kinds are that stop a car. Wire, rails on posts and hedges give way. */
const WALL_M: Readonly<Record<number, number | undefined>> = { [BARRIERS.noiseWall]: .3, [BARRIERS.retainingWall]: .4, [BARRIERS.wall]: .24 };

export function barriers({ cells, bounds, anchor, beyondVerge, taken, clearing, route, interval }: ThingsInput, out: ThingBuilder, ground: Ground): void {
  for (const cell of cells) for (const [kind, tall, flat] of cell.data.barriers ?? []) {
    let a = 0, b = 0; const at: { x: number; z: number }[] = [];
    for (let k = 0; k < flat.length; k += 2) {
      a += flat[k]!; b += flat[k + 1]!;
      const x = cell.x + a * LAND_STEP_M, z = cell.z + b * LAND_STEP_M, previous = at.at(-1);
      // Rounded map vertices can coincide. No panel is drawn for them, and
      // a zero-length fixed wall would otherwise become an invisible post.
      if (!previous || Math.hypot(x - previous.x, z - previous.z) >= .3) at.push({ x, z });
    }
    const high = tall ? Math.min(7, Math.max(.8, tall / 10)) : HEIGHT_M[kind]!; let last: { x: number; y: number; z: number } | null = null; const thick = WALL_M[kind];
    for (let k = 1; k < at.length; k++) {
      const p = at[k - 1]!, q = at[k]!, length = Math.hypot(q.x - p.x, q.z - p.z), steps = Math.max(1, flexible(kind) ? Math.ceil(length / 1.55) : Math.round(length / STEP_M));
      // One solid for a straight piece of wall: a car scraping along it finds no seams.
      let from = last, low = Infinity, top = -Infinity; const close = () => { if (from && last && last !== from) out.solid((from.x + last.x) / 2, low, (from.z + last.z) / 2, Math.hypot(last.x - from.x, last.z - from.z) / 2, thick! / 2, top - low + high, 1.5, Math.atan2(last.z - from.z, last.x - from.x)); from = null; low = Infinity; top = -Infinity; };
      for (let i = k === 1 ? 0 : 1; i <= steps; i++) {
        const x = p.x + (q.x - p.x) * i / steps, z = p.z + (q.z - p.z) * i / steps, y = x >= bounds.x0 && x < bounds.x1 && z >= bounds.z0 && z < bounds.z1 ? ground(x, z) : undefined;
        // The highway's own barriers stand along its pavement.
        if (y === undefined || beyondVerge(x, z) < -4 || taken(x, z) || !clearing(x, z, 0, .4)) { if (thick) close(); last = null; continue; }
        const here = { x: x - anchor.x, y, z: z - anchor.z };
        if (last) {
          // Allocate each span by its midpoint, not its endpoints. The
          // adjacent owner starts exactly where this owner's collider ends.
          if (ownsRoutePoint(route,interval,(last.x+here.x)/2+anchor.x,(last.z+here.z)/2+anchor.z)) {
            panel(out, kind, last, here, high);
            from ??= last;
            low = Math.min(low,last.y,y); top = Math.max(top,last.y,y);
          } else if (thick) close();
        }
        last = here;
      }
      if (thick) close();
    }
  }
}

/** A place on the line of a fence beside the highway; `out` points away from the road. The first of a run starts anew. */
export interface RoadFencePoint { readonly x: number; readonly z: number; readonly outX: number; readonly outZ: number; readonly game: boolean; readonly first: boolean; readonly id?:string; readonly index?:number; readonly seam?:boolean }
const WEATHERED: Rgb = [128, 116, 98], WIRE: Rgb = [132, 134, 134], FARMED: ReadonlySet<number> = new Set([LAND.field, LAND.pasture, LAND.orchard, LAND.vineyard, LAND.nursery, LAND.farmyard, LAND.grassland]), TOWN: ReadonlySet<number> = new Set([LAND.residential, LAND.commercial, LAND.industrial, LAND.parking, LAND.railyard, LAND.civic]);
/** Beside the highway: the 2.4 m game fence of Banff, four strands of wire along farms and ranges, chain link along towns. */
export function roadFences({ roadFence, use, anchor, taken, lines }: ThingsInput, out: ThingBuilder, ground: Ground): void {
  type Own = {p:RoadFencePoint; at:FenceStanding; n:number; bays:{from:FenceStanding;to:FenceStanding;n:number}[]};
  let last:{p:RoadFencePoint;at:FenceStanding;own?:Own}|undefined, n=0;
  const own:Own[]=[];
  for(const p of roadFence){
    if(p.first)last=undefined;
    const here=use.at(p.x,p.z),beyond=use.at(p.x+p.outX*9,p.z+p.outZ*9),kind=p.game?0:FARMED.has(beyond)?1:TOWN.has(beyond)?2:-1;
    if(kind<0||here===LAND.water||here===LAND.street||here===LAND.rail||taken(p.x,p.z)){last=undefined;continue;}
    const id=p.id,known=p.seam&&id?lines?.book.fencePost(lines.sheet,id):undefined,y=ground(p.x,p.z);
    if((!known&&y===undefined)||(known&&known.kind!==kind)){last=undefined;continue;}
    const at=known??{x:p.x,y:y!+anchor.y,z:p.z,kind};
    const post:Own|undefined=known?undefined:{p,at,n:p.index??++n,bays:[]};
    if(post){
      own.push(post);
      if(p.seam&&id)lines?.sheet.fencePosts.set(id,at);
    }
    if(last&&last.at.kind===kind&&Math.abs(last.at.y-at.y)<=4.5){
      const bay=id&&last.p.id?last.p.id+'|'+id:undefined,owner=post??last.own;
      if(owner&&(!bay||!lines?.book.fenceBay(lines.sheet,bay))){
        owner.bays.push({from:last.at,to:at,n:p.index??n});
        if(bay&&(p.seam||last.p.seam))lines?.sheet.fenceBays.add(bay);
      }
    }
    last={p,at,own:post};
  }
  for(const {at,n,bays} of own){
    const {kind}=at,q={x:at.x-anchor.x,y:at.y-anchor.y,z:at.z-anchor.z};
    out.begin(q.x,q.z,true,true);const finish=out.post();
    const up=(p:{x:number;y:number;z:number},h:number)=>({...p,y:p.y+h}),post=(h:number,half:number,rgb:Rgb)=>out.line(up(q,-.2),up(q,h),half,rgb,true);
    if(kind===0)post(n%6?2.45:2.75,.055,WEATHERED);else if(kind===1)post(1.25,.05,WEATHERED);else post(1.85,.03,POST);
    for(const {from,to,n} of bays){
      const a={x:from.x-anchor.x,y:from.y-anchor.y,z:from.z-anchor.z},b={x:to.x-anchor.x,y:to.y-anchor.y,z:to.z-anchor.z};
      const strand=(h:number,half:number,rgb:Rgb)=>out.line(up(a,h),up(b,h),half,rgb,true);
      if(kind===0)for(const h of [.12,.45,.8,1.2,1.65,2.05,2.4])strand(h,.008,WIRE);
      else if(kind===1)for(const h of [.35,.62,.9,1.17])strand(h,.005,WIRE);
      else{strand(1.83,.022,POST);for(const h of [.1,.45,.8,1.15,1.5])strand(h,.008,MESH);}
      if(kind===0){
        for(let k=1;k<6;k++){
          const t=k/6,x=a.x+t*(b.x-a.x),z=a.z+t*(b.z-a.z),y=a.y+t*(b.y-a.y);
          out.line({x,y:y+.12,z},{x,y:y+2.4,z},.008,WIRE,true);
        }
        if(n%6===0)out.line(up(a,.12),up(b,2.4),.04,WEATHERED,true);
      }
    }
    finish();
  }
}

function panel(out: ThingBuilder, kind: number, p: { x: number; y: number; z: number }, q: { x: number; y: number; z: number }, high: number): void {
  const long = Math.hypot(q.x - p.x, q.z - p.z); if (long < .3) return;
  const x = (p.x + q.x) / 2, z = (p.z + q.z) / 2, low = Math.min(p.y, q.y), fall = Math.abs(p.y - q.y), angle = Math.atan2(q.z - p.z, q.x - p.x); out.begin(x, z, true, WALL_M[kind] !== undefined || flexible(kind));
  const rail = (up: number, half: number, rgb: Rgb) => out.line({ x: p.x, y: p.y + up, z: p.z }, { x: q.x, y: q.y + up, z: q.z }, half, rgb, true);
  const wall = (thick: number, rgb: Rgb, top: Rgb, height = high) => out.box(x, low, z, long + .06, thick, height + fall, angle, rgb, top, FACE.plain, 0, 0, .6);
  // Keep a breakable post per short span, including its wires or boards.
  // Structural walls keep their continuous fixed collider.
  const finish=flexible(kind)?out.post(undefined,kind===BARRIERS.boardFence):undefined;
  if (kind === BARRIERS.chainLink) { out.line({ x: q.x, y: q.y - .2, z: q.z }, { x: q.x, y: q.y + high, z: q.z }, .03, POST, true); rail(high, .022, POST); for (const up of [.12, .3, .5, .7, .86]) rail(high * up, .007, MESH); }
  else if (kind === BARRIERS.railFence) { out.line({ x: q.x, y: q.y - .2, z: q.z }, { x: q.x, y: q.y + high, z: q.z }, .07, TIMBER, true); for (const up of [.35, .65, .95]) rail(high * up, .045, TIMBER); }
  else if (kind === BARRIERS.boardFence) wall(.08, TIMBER, TIMBER);
  else if (kind === BARRIERS.noiseWall) { wall(.22, BRICK, CAP); out.box(q.x, q.y, q.z, .42, .42, high + .12, angle, CAP, CAP, FACE.plain, 0, 0, .6); }
  else if (kind === BARRIERS.hedge) wall(1.1, LEAF, [84, 108, 58]);
  else wall(kind === BARRIERS.retainingWall ? .4 : .24, CONCRETE, [166, 164, 158]);
  if(kind===BARRIERS.noiseWall){
    out.box(p.x,p.y,p.z,.4,.4,high+.12,angle,CAP,CAP,FACE.plain,0,0,.65);
    rail(high+.035,.075,CAP);
    for(let y=.6;y<high;y+=.6)rail(y,.115,BRICK);
  }
  finish?.();
}
