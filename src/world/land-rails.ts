/** Railway track on the land beside the highway: ballast, sleepers and rails on the tile's ground, and bridges where the map has them. */
import { FACE, type Rgb, type ThingBuilder, type ThingsInput } from './land-things';
import { CAR_REACH_M } from './solid-land';
import type { RailDeck } from './clear-of-pavement';
import { lyttonRailClearance, type LyttonRailClearance } from './lytton-rail-clearance';
import { edgeBetween, walk, type Ground } from './land-wires';
import {TANK_HILL} from './generated/tank-hill';
import {tankHillRailOpening,tankHillRailProfile,drawTankHillRailCulverts} from './tank-hill-rail-support';

/** One stretch of track on a tile. */
export interface RailPiece {
  /** Sidings and yards hold parked cars; trains run on the others. */
  readonly main: boolean;
  /** Number of the line that trains run along (RAIL_LINES), or -1. */
  readonly line: number;
  /** x, y, z of points on the top of the rails, relative to the tile's anchor. */
  readonly points: Float32Array;
  /** Metres along the line of each point; along the piece itself when it is on no line. */
  readonly along: Float32Array;
}
/** Top of the rails above the ground. */
const RAIL_TOP_M = .5, STEP_M = 6;
/** Beside the highway's railway bridges the track swings onto the bridge over this length, and climbs no steeper than this. */
const RUN_ON_M = 60, RAIL_GRADE = .025;
const BALLAST: Rgb = [124, 116, 108], GIRDER: Rgb = [92, 84, 80], PIER: Rgb = [150, 146, 138];
interface TrackPoint { x: number; y: number; z: number; dx: number; dz: number; s: number }
type Corner = [number, number, number];

export function layTracks({ route, interval, cells, bounds, anchor, beyondVerge, railDeck }: ThingsInput, out: ThingBuilder, ground: Ground, rails: RailPiece[]): void {
  const lytton=route&&(!interval||interval[0]<108400&&interval[1]>107500)?lyttonRailClearance(route,(x,z)=>{const y=ground(x,z);return y===undefined?undefined:y+anchor.y;}):undefined;
  const local=lytton&&{height:(x:number,z:number,y:number)=>lytton.height(x+anchor.x,z+anchor.z,y+anchor.y)-anchor.y,bridge:(x:number,z:number)=>lytton.bridge(x+anchor.x,z+anchor.z),opening:(x:number,z:number)=>lytton.opening(x+anchor.x,z+anchor.z),abutment:(x:number,z:number)=>lytton.abutment(x+anchor.x,z+anchor.z)};
  for (const cell of cells) cell.rails.forEach((line, r) => {
    const [siding, bridge, , number, from = 0, to = 0] = cell.data.rails[r]!; if (line.x1 < bounds.x0 || line.x0 > bounds.x1 || line.z1 < bounds.z0 || line.z0 > bounds.z1) return;
    // Every 12 m along the piece and at its very end, so that pieces meet.
    const track = [...walk(line, STEP_M, 0)].map(p => ({ x: p.x, z: p.z, dx: p.dx, dz: p.dz, s: p.n * STEP_M }));
    // Rounded or clipped map points can describe no track at all. Do not
    // let a collapsed record prevent the entire terrain tile from loading.
    if (!track.length) return;
    const n = line.x.length - 1, before = track.at(-1)!, end = { x: line.x[n]!, z: line.z[n]! }, rest = Math.hypot(end.x - before.x, end.z - before.z);
    if (rest > .5) track.push({ ...end, dx: (end.x - before.x) / rest, dz: (end.z - before.z) / rest, s: before.s + rest });
    const tank=route?.data.tankHillModel&&route.id===TANK_HILL.routeId&&number===10?
      (x:number,z:number)=>tankHillRailProfile(route,x,z):undefined;
    // Exact source-opening knots keep ballast and train samples continuous
    // where a 6m regular step would otherwise jump across a narrow brook.
    if(tank){
      const knots=TANK_HILL.railCulverts.flatMap(c=>c.opening),inserted:typeof track=[];
      for(let k=1;k<track.length;k++){
        const a=track[k-1]!,b=track[k]!,qa=tank(a.x,a.z),qb=tank(b.x,b.z);
        inserted.push(a);
        if(!qa||!qb||Math.abs(qb.offsetM-qa.offsetM)<.01)continue;
        for(const t of knots.map(d=>(d-qa.offsetM)/(qb.offsetM-qa.offsetM)).filter(t=>t>.005&&t<.995).sort((a,b)=>a-b)){
          const dx=a.dx+(b.dx-a.dx)*t,dz=a.dz+(b.dz-a.dz)*t,length=Math.hypot(dx,dz)||1;inserted.push({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,dx:dx/length,dz:dz/length,s:a.s+(b.s-a.s)*t});
        }
      }
      inserted.push(track.at(-1)!);track.splice(0,track.length,...inserted);
    }
    const localTank=tank?(x:number,z:number)=>{const q=tank(x+anchor.x,z+anchor.z);return q&&{...q,y:q.y-anchor.y};}:undefined;
    const length = track.at(-1)!.s || 1, near = (p: { x: number; z: number }) => p.x >= bounds.x0 && p.x < bounds.x1 && p.z >= bounds.z0 && p.z < bounds.z1 && p.x >= cell.x - 12 && p.x < cell.x + 4096 + 12 && p.z >= cell.z - 12 && p.z < cell.z + 4096 + 12;
    let run: TrackPoint[] = [];
    const add = (p: { x: number; z: number; dx: number; dz: number; s: number }, y: number) => run.push({ x: p.x - anchor.x, y, z: p.z - anchor.z, dx: p.dx, dz: p.dz, s: p.s });
    const finish = () => {
      if (run.length > 1) {
        layRun(out, run, !!bridge, (x,z)=>ground(x+anchor.x,z+anchor.z), (x, z) => railDeck(x + anchor.x, z + anchor.z), beyondVerge(run[run.length >> 1]!.x + anchor.x, run[run.length >> 1]!.z + anchor.z) < CAR_REACH_M, local,localTank);
        const points = new Float32Array(run.length * 3), along = new Float32Array(run.length); run.forEach((p, k) => { points[k * 3] = p.x; points[k * 3 + 1] = p.y + RAIL_TOP_M; points[k * 3 + 2] = p.z; along[k] = number === undefined ? p.s : from + (to - from) * p.s / length; });
        rails.push({ main: !siding, line: number ?? -1, points, along });
      }
      run = [];
    };
    track.forEach((p, k) => {
      const y = near(p) ? ground(p.x, p.z) : undefined, last = track[k - 1];
      if (y === undefined) { if (run.length && last) { const edge = edgeBetween(last, p, ground); if (edge && edge.t > .04) add({ ...p, x: edge.x, z: edge.z, s: last.s + (p.s - last.s) * edge.t }, edge.y); } finish(); return; }
      if (!run.length && last && near(last)) { const edge = edgeBetween(p, last, ground); if (edge && edge.t > .04) add({ ...p, x: edge.x, z: edge.z, s: p.s + (last.s - p.s) * edge.t }, edge.y); }
      add(p, y);
    });
    finish();
  });
  drawTankHillRailCulverts(route,interval,anchor,ground,beyondVerge,out);
}

function layRun(out: ThingBuilder, run: TrackPoint[], bridge: boolean, ground:Ground, railDeck: RailDeck, near: boolean, lytton?:LyttonRailClearance,tank?:(x:number,z:number)=>{offsetM:number;y:number}|undefined): void {
  const raw = run.map(p => p.y), n = run.length; let deepest = 0;
  for (let k = 0; k < n; k++) {
    // The window closes toward the ends, so that the next tile, which does the same, meets it.
    const reach = Math.min(5, k, n - 1 - k); let sum = 0; for (let j = k - reach; j <= k + reach; j++) sum += raw[j]!;
    run[k]!.y = bridge ? raw[0]! + (raw[n - 1]! - raw[0]!) * k / (n - 1) : ballastLevel(raw[k]!,sum / (2 * reach + 1)); deepest = Math.max(deepest, run[k]!.y - raw[k]!);
  }
  // Over the highway the track lies on the bridge that is drawn there, not on the ground: it runs onto it from both sides.
  const decks = run.map(p => railDeck(p.x, p.z)), held = run.map(() => false);
  if (decks.some(d => d)) {
    const share = railDeckInfluences(run, decks);
    for (const { best, from, k } of share) { if (from < 0) continue; const d = decks[from]!, p = run[k]!; if (from === k) { p.y = d.y - .1; held[k] = true; } else if (d.y > p.y) p.y = Math.max(p.y, d.y - .1 - (1 - best) * RUN_ON_M * RAIL_GRADE); p.x += d.dx * best; p.z += d.dz * best; }
    if (held.every(Boolean)) deepest = 0;
  }
  if(lytton)for(let k=0;k<n;k++){const p=run[k]!;p.y=lytton.height(p.x,p.z,p.y);deepest=Math.max(deepest,p.y-raw[k]!);}
  const modelDeck=tank?new Uint8Array(n):undefined;
  if(tank)for(let k=0;k<n;k++){
    const p=run[k]!,q=tank(p.x,p.z);if(!q)continue;
    p.y=q.y;
    if(tankHillRailOpening(q.offsetM)&&p.y-raw[k]!>.25)modelDeck![k]=1;
  }
  const middle = run[n >> 1]!; out.begin(middle.x, middle.z, false);
  const row = (off: number, up: number) => run.map(p => [p.x + p.dz * off, p.y + up, p.z - p.dx * off] as Corner), along = run.map(p => p.s), join = (a: Corner[], b: Corner[]) => a.map((p, k) => [p, b[k]!] as const);
  const over = bridge && deepest > 2.5;
  const outer=(side:number)=>run.map((p,k)=>{const deck=over||!!modelDeck?.[k],off=side*(deck?1.9:2.7);return [p.x+p.dz*off,p.y+(deck?.1:-.35),p.z-p.dx*off] as Corner;});
  const l0=outer(-1),l1=row(-1.5,.34),r1=row(1.5,.34),r0=outer(1);
  if(!over)for(const edge of [l0,r0])edge.forEach((v,k)=>{
    if(!held[k]&&!modelDeck?.[k])v[1]=Math.min(v[1],(ground(v[0],v[2])??raw[k])-.15);
  });
  out.strip(join(l0, l1), BALLAST, FACE.track, [-2.7, -1.5], along); out.strip(join(l1, r1), BALLAST, FACE.track, [-1.5, 1.5], along); out.strip(join(r1, r0), BALLAST, FACE.track, [1.5, 2.7], along);
  if (!over) return;
  // A steel girder on concrete piers, as most of the railway bridges along the highway are. They stop a car; the track lets it through.
  out.begin(middle.x, middle.z, false, near);
  const length0 = (k: number) => Math.hypot(run[k]!.x - run[k - 1]!.x, run[k]!.z - run[k - 1]!.z);
  // The source crossing's deck ends need grounded supports; use the existing
  // modeled pier dimensions at mapped endpoints only, outside the opening.
  if(lytton)for(const k of [0,n-1]){const p=run[k]!,h=p.y-raw[k]!-2.3;if(h>.15&&lytton.abutment(p.x,p.z)){const angle=Math.atan2(p.dz,p.dx);out.box(p.x,raw[k]!,p.z,1.8,4.2,h,angle,PIER,PIER,FACE.plain,0,0,3);if(near)out.solid(p.x,raw[k]!,p.z,.9,2.1,h,3,angle);}}
  for (let k = 1; k < n; k++) {
    const a = run[k - 1]!, b = run[k]!, length = Math.hypot(b.x - a.x, b.z - a.z), angle = Math.atan2(b.z - a.z, b.x - a.x); if (length < .5 || held[k - 1] || held[k]) continue;
    // The girder climbs with its track: level lengths of it would stand like stairs under a steep one.
    const at = (p: TrackPoint, off: number, up: number) => [p.x + p.dz * off, p.y + up, p.z - p.dx * off] as const, [low, top] = [-2.3, .1];
    for (const [o0, h0, o1, h1] of [[1.3, top, -1.3, top], [-1.3, top, -1.3, low], [-1.3, low, 1.3, low], [1.3, low, 1.3, top]] as const) out.face([at(a, o0, h0), at(a, o1, h1), at(b, o1, h1), at(b, o0, h0)], GIRDER);
    if (k === 1 || held[k - 2] || length0(k - 1) < .5) out.face([at(a, 1.3, low), at(a, -1.3, low), at(a, -1.3, top), at(a, 1.3, top)], GIRDER);
    if (k === n - 1 || held[k + 1] || length0(k + 1) < .5) out.face([at(b, -1.3, low), at(b, 1.3, low), at(b, 1.3, top), at(b, -1.3, top)], GIRDER);
    // As far down as the roof of a car that comes against it where the bank is high.
    if (near) out.solid((a.x + b.x) / 2, (a.y + b.y) / 2 - 2.3, (a.z + b.z) / 2, length / 2, 1.3, 2.4, lytton?.bridge((a.x+b.x)/2,(a.z+b.z)/2)?0:1.4, angle);
    if (k % 3 === 0 && k < n - 1 && b.y - raw[k]! > 3&&!lytton?.opening(b.x,b.z)) { out.box(b.x, raw[k]!, b.z, 1.8, 4.2, b.y - raw[k]! - 2.3, angle, PIER, PIER, FACE.plain, 0, 0, 3); if (near) out.solid(b.x, raw[k]!, b.z, .9, 2.1, b.y - raw[k]! - 2.3, 3, angle); }
  }
}

/** The ballast shoulder is 35 cm deep. Leave at least 10 cm embedded. */
export function ballastLevel(ground:number,smoothed:number){
  return Math.max(ground-.24,Math.min(ground+.25,smoothed));
}


/** Track samples are in along-line order. Only the nearest defined deck
 * before and after each sample can have the greatest influence; visit the
 * deck array once, retaining the original earlier-index tie break. */
export function railDeckInfluences(run: readonly {s:number}[], decks: readonly ReturnType<RailDeck>[]) {
  let left=-1,right=-1;
  const next=(from:number)=>{ for(let i=from+1;i<decks.length;i++)if(decks[i])return i;return -1; };
  right=next(right);
  return run.map((p,k)=>{
    while(right>=0&&right<=k){
      if(left<0||run[right]!.s!==run[left]!.s)left=right;
      right=next(right);
    }
    let best=0,from=-1;
    if(left>=0){const v=1-Math.abs(run[left]!.s-p.s)/RUN_ON_M;if(v>best){best=v;from=left;}}
    if(right>=0){const v=1-Math.abs(run[right]!.s-p.s)/RUN_ON_M;if(v>best){best=v;from=right;}}
    return {best,from,k};
  });
}
