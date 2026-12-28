import {pack7} from '../trials/pack-7';
import { footprintShape, insideRing } from './building-kinds';
import { LAND } from './land-classes';
import { LANES, SITES } from './land-sites';
import { FACE, type Rgb, type ThingBuilder, type ThingsInput } from './land-things';
import type { WorldRoute } from './route';

const steel: Rgb = [74, 81, 84],
  timber: Rgb = [140, 98, 62],
  cream: Rgb = [210, 207, 192];
// These pullouts are on high fills. Their approach aprons run all the way to
// the pavement clearance boundary, inside the usual tree setback.
import {layout} from './generated/route-sites';
export const shoulderLots:number[]=layout.shoulderLots;
export const stripHalfWidth=(id:number)=>(layout.halfWidths as Record<number,number>)[id]??2.5;

export function roadsideStops(
  route: Pick<WorldRoute, 'frame'>,
  input: Pick<ThingsInput, 'anchor' | 'bounds' | 'use' | 'sampler' | 'built' | 'beyondVerge' | 'clearing'>,
  out: ThingBuilder,
  lamps: number[],
) {
  const { anchor, bounds, use, sampler } = input;
  let extraRigs=4;
  for (const site of SITES) {
    const point = (v: number[]) => route.frame.toLocal({ lat: v[0]!, lon: v[1]!, height: v[2]! });
    const ring=site.ring.map(point),lane=LANES[site.way]?.map(point)??[];
    if(!touchesStop(ring,bounds,8)&&!touchesStop(lane,bounds,8))continue;
    const { cx, cz, ux, uz, halfLengthM: l, halfWidthM: w } = footprintShape(ring);
    // A long rest lot can straddle a tile boundary. A bank beyond the middle
    // may be the only level part. Test the candidate footprint on this tile.

    const height = (x: number, z: number) => sampler.sampleHeight(x - anchor.x, z - anchor.z);

    const half = stripHalfWidth(site.way);
    // Drape the mapped service strip on the existing physical ground, leaving the
    // highway mesh and collision unchanged. Subdivide where ground height varies.
    const runs = lane.slice(1).map((q, i) => {
      const p = lane[i]!,
        dx = q.x - p.x,
        dz = q.z - p.z,
        len = Math.hypot(dx, dz);
      const nx = dz / len,
        nz = -dx / len;
      const edge = (t: number, d: number) => {
        const x = p.x + t * dx + nx * d,
          z = p.z + t * dz + nz * d,
          h = height(x, z);
        if (
          h === undefined ||
          use.waterWithin(x, z, 1) ||
          (input.beyondVerge(x, z) < 0 && !shoulderLots.includes(site.way)) ||
          input.built(x, z) ||
          !input.clearing(x, z, 0, 0)
        )
          return;
        return [x - anchor.x, h + 0.045, z - anchor.z] as const;
      };
      out.begin(p.x - anchor.x, p.z - anchor.z, false);
      const n = Math.ceil(len / 3);
      for (let k = 0; k < n; k++) {
        const a = edge(k / n, -half),
          b = edge((k + 1) / n, -half),
          c = edge((k + 1) / n, half),
          d = edge(k / n, half);
        if (a && b && c && d && Math.abs(a[1] - b[1]) < 0.5 && Math.abs(a[1] - d[1]) < 0.6) {
          // The metal deck centres on OSM weighbridge node 2679826794.
          const deck = site.way === layout.scale && Math.hypot(a[0] + anchor.x - lane[8]!.x, a[2] + anchor.z - lane[8]!.z) < 9;
          out.face([a, b, c, d], deck ? [156, 161, 159] : half < 4 ? [88, 88, 89] : [140, 128, 107]);
          if (deck)
            for (const [one, two] of [
              [a, b],
              [c, d],
            ] as const)
              out.line(
                { x: one[0], y: one[1] + 0.035, z: one[2] },
                { x: two[0], y: two[1] + 0.035, z: two[2] },
                0.064,
                [242, 186, 60],
              );
        }
      }
      return (x: number, z: number) => {
        const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / (len * len)));
        return Math.hypot(x - p.x - t * dx, z - p.z - t * dz) < half + 1;
      };
    });
    const angle = Math.atan2(uz, ux);
    const local = (a: number, b: number) => ({ x: cx + a * ux - b * uz, z: cz + a * uz + b * ux });
    // Service lanes have their own surface. Fill only the unoccupied
    // apron, clipped by the real lot perimeter and sampled on the bank.
    if(site.kind==='scale'){
      const step=1.25;
      const seat=(a:number,b:number)=>{
        const {x,z}=local(a,b),y=height(x,z);
        if(y===undefined||!insideRing(ring,x,z)||runs.some(run=>run(x,z))||
           !input.clearing(x,z,0,.8)||use.waterWithin(x,z,1))return;
        return [x-anchor.x,y+.041,z-anchor.z] as const;
      };
      out.begin(cx-anchor.x,cz-anchor.z,true);
      for(let a=-l;a<l;a+=step)for(let b=-w;b<w;b+=step){
        const p=seat(a,b),q=seat(a,b+step),r=seat(a+step,b+step),s=seat(a+step,b);
        if(!p||!q||!r||!s)continue;
        if([q,r,s].every(v=>Math.abs(v[1]-p[1])<.25))out.face([p,q,r,s],[96,95,93]);
      }
    }
    if(!ring.some(p=>height(p.x,p.z)!==undefined)&&height(cx,cz)===undefined)continue;
    const occupied: { a: number; b: number; length: number; width: number }[] = [];
    // Find a level bay from the outside in. Reserve the middle for circulation.
    function fit(length: number, width: number, draw: (box: Box, axle: Axle) => void, model?:string) {
      // Keep the small inspection booth back from the edge of the work area.
      const inset = site.way === layout.scale ? 0.55 : 0;
      for (let b = w - width / 2 - inset; b >= width / 2 + 2; b -= 3)
        for (const side of [1, -1])
          for (let a = 0; a <= l - length / 2; a += 5)
            for (const sign of a ? [1, -1] : [1]) {
              const u = a * sign,
                v = b * side;
              if (
                occupied.some(
                  (p) => Math.abs(p.a - u) < (p.length + length) / 2 + 1 && Math.abs(p.b - v) < (p.width + width) / 2 + 1,
                )
              )
                continue;
              const { x, z } = local(u, v),
                y = height(x, z);
              if (y === undefined || input.built(x, z) || input.beyondVerge(x, z) < 3) continue;
              let clear = true;
              for (let i = 0; i <= Math.ceil(length / 2) && clear; i++)
                for (const j of [-0.5, 0, 0.5]) {
                  const p = local(u + length * (i / Math.ceil(length / 2) - 0.5), v + j * width),
                    h = height(p.x, p.z);
                  if (
                    h === undefined ||
                    runs.some((run) => run(p.x, p.z)) ||
                    Math.abs(y - h) > 0.35 ||
                    !insideRing(ring, p.x, p.z) ||
                    use.waterWithin(p.x, p.z, 2) ||
                    [LAND.street, LAND.rail].some((k) => use.at(p.x, p.z) === k) ||
                    input.built(p.x, p.z) ||
                    !input.clearing(p.x, p.z, 0, 1.2)
                  ) {
                    clear = false;
                    break;
                  }
                }
              if (!clear) continue;
              occupied.push({ a: u, b: v, length, width });
              out.begin(x - anchor.x, z - anchor.z, true);
              if(site.kind==='rest'){
                const corners=([[-1,-1],[1,-1],[1,1],[-1,1]] as const).map(([a,b])=>{
                  const p=local(u+a*length/2,v+b*width/2);
                  return [p.x-anchor.x,(height(p.x,p.z)??y)+.045,p.z-anchor.z] as const;
                });
                out.face(corners.reverse(),[95,94,91]);
              }
              const finish=model&&pack7.parking==='c'?out.parked(model):undefined;
              draw(
                (along, across, up, len, wide, high, rgb, face = FACE.plain, gable = 0) => {
                  const p = local(u + along, v + across);
                  out.box(
                    p.x - anchor.x,
                    y + up,
                    p.z - anchor.z,
                    len,
                    wide,
                    high,
                    angle,
                    rgb,
                    gable ? steel : rgb,
                    face,
                    0.47,
                    gable,
                    up === 0 ? 0.35 : 0,
                  );
                  // Whatever is as big as a bin stops a car, down to the ground; a mast does so by its own width.
                  if (Math.min(len, wide) >= 0.6 && up < 1.3 && (high >= 0.4 || len >= 1.5))
                    out.solid(p.x - anchor.x, y + up, p.z - anchor.z, len / 2, wide / 2, high, up + 0.3, angle);
                  else if (up === 0 && high >= 3) out.solid(p.x - anchor.x, y, p.z - anchor.z, 0, Math.max(len, wide) / 2, high, 0.5);
                  if (face === FACE.lamp) lamps.push(p.x - anchor.x, y + up, p.z - anchor.z, 0);
                },
                (along) => {
                  const rubber: Rgb = [38, 39, 40];
                  for (const side of [-1, 1]) {
                    const ring = (d: number, r: number) =>
                      Array.from({ length: 8 }, (_, k) => {
                        const a = (k * Math.PI) / 4,
                          p = local(u + along + r * Math.cos(a), v + side * d);
                        return [p.x - anchor.x, y + 0.51 + r * Math.sin(a), p.z - anchor.z] as const;
                      });
                    const outer = ring(1.27, 0.52),
                      inner = ring(0.78, 0.52),
                      rim = ring(1.29, 0.27);
                    for (let k = 0; k < 8; k++) {
                      const n = (k + 1) % 8;
                      const tread = [inner[k]!, inner[n]!, outer[n]!, outer[k]!];
                      out.face(side > 0 ? tread : tread.reverse(), rubber);
                    }
                    out.face(side > 0 ? outer : outer.reverse(), rubber);
                    out.face(side > 0 ? rim : rim.reverse(), [156, 159, 163]);
                  }
                },
              );
              finish?.();
              return true;
            }
    }
    if ((site.kind === 'rest' && site.way !== layout.noBuilding) || site.kind === 'scale') {
      const scale = site.kind === 'scale',
        compact = site.way === layout.scale,
        len = compact ? 5 : scale ? 8 : 4,
        width = compact ? 2.8 : 4;
      fit(len + 1, width + 1, (box) => {
        box(0, 0, 0, len, width, 2.9, scale ? cream : timber, FACE.plain, 0.95);
        for (const s of [-1, 1]) {
          box(-1, (s * width) / 2, 0.01, 0.95, 0.09, 2.15, steel);
          box(
            scale ? 1 : 0.65,
            (s * width) / 2,
            scale ? 1.1 : 2.1,
            compact ? 2.2 : scale ? 4 : 1.6,
            0.1,
            scale ? 1.35 : 0.4,
            [65, 92, 104],
            FACE.glass,
          );
        }
      });
    }
    if (site.kind !== 'view' && site.way !== layout.scale) {
      const twin = site.kind === 'check' || site.way % 3 === 0;
      if (!twin || !fit(26, 3.6, (box, axle) => truck(box, axle, true),'double-trailer')) fit(20, 3.6, truck,'tractor-trailer');
    }
    if(pack7.parking==='c'&&extraRigs>0&&(site.kind==='rest'||site.kind==='view')){
      const rig=site.kind==='view'?'boat':['camper','trailer','tractor'][site.way%3];
      if(fit(9,3.5,(box,axle)=>parkedRig(box,axle,rig),rig))extraRigs--;
    }
    if (site.kind === 'rest' || site.kind === 'view')
      fit(4, 3, (box) => {
        for (const s of [-1, 1]) {
          box(s * 0.72, 0, 0, 0.12, 1.55, 0.45, steel);
          box(0, s * 0.7, 0.45, 2, 0.32, 0.09, timber);
          box(s * 0.72, 0, 0.45, 0.12, 0.5, 0.3, steel);
        }
        box(0, 0, 0.75, 2, 0.8, 0.09, timber);
        box(1.6, 0, 0, 0.65, 0.65, 1, [52, 77, 65]);
        box(1.6, 0, 1, 0.74, 0.74, 0.15, steel);
      });
    fit(1.8, 1, (box) => {
      box(0, 0, 0, 0.14, 0.14, 6, steel);
      box(0.35, 0, 6, 0.95, 0.42, 0.16, steel);
      box(0.48, 0, 5.91, 0.56, 0.32, 0.09, [255, 228, 184], FACE.lamp);
    });
  }
}
type Box = (
  a: number,
  b: number,
  y: number,
  length: number,
  width: number,
  height: number,
  rgb: Rgb,
  face?: number,
  gable?: number,
) => void;
type Axle = (along: number) => void;
/** Static parking models. A B-train has a shorter lead trailer with its own
 * fifth wheel projecting behind the last axle. Dimensions in metres, estimated. */
function truck(box: Box, axle: Axle, twin = false) {
  const cab = twin ? 3 : 0,
    paint: Rgb = twin ? [42, 89, 121] : [142, 46, 36];
  box(cab + 2, 0, 0.6, 14, 2.25, 0.55, steel);
  box(cab + 6.35, 0, 1.15, 3.1, 2.45, 2.34, paint);
  box(cab + 7.36, 0, 2.22, 1.15, 2.49, 0.85, [47, 64, 72], FACE.glass);
  box(cab + 8.6, 0, 1.15, 1.5, 2.24, 1, paint);
  for (const a of [3.1, 4.45, 8.28]) axle(cab + a);
  function trailer(start: number, end: number) {
    const mid = (start + end) / 2;
    box(mid, 0, 1.15, end - start, 2.56, 2.92, cream, FACE.ribbed);
    box(mid, 0, 0.79, end - start, 1.4, 0.36, steel);
    for (const s of [-1, 1]) {
      box(start - 0.035, s * 0.48, 1.22, 0.07, 0.045, 2.7, steel);
      box(start - 0.04, s * 0.94, 0.97, 0.08, 0.3, 0.14, [170, 31, 22]);
    }
    axle(start + 1.4);
    axle(start + 2.75);
  }
  if (twin) {
    trailer(-12.45, -2.8);
    trailer(-2.05, 7.6);
    box(-2.6, 0, 0.76, 1.5, 1.16, 0.25, steel);
    axle(2.05);
  } else trailer(-9.4, 4.6);
}

/** The service lanes are missing from some planting masks. Clear only their
 * mapped widths plus the half diagonal of a 4.8 x 1.8 m parked car. The
 * same clearance applies to parked cars, lamp posts, trees and scatter. */
export function servicePavement(route: WorldRoute, bounds: ThingsInput['bounds'], clearanceM = 2.6) {
  const strips: ((x: number, z: number) => boolean)[] = [];
  for(const site of SITES){
    const ring=site.ring.map(([lat,lon,height])=>route.frame.toLocal({lat,lon,height}));
    const {cx,cz,ux,uz,halfLengthM,halfWidthM}=footprintShape(ring);
    const margin=(site.kind==='scale'?8:3),r=Math.hypot(halfLengthM+margin,halfWidthM+margin);
    if(cx+r<bounds.x0||cx-r>bounds.x1||cz+r<bounds.z0||cz-r>bounds.z1)continue;
    strips.push((x,z)=>Math.abs((x-cx)*ux+(z-cz)*uz)<halfLengthM+margin&&
      Math.abs((z-cz)*ux-(x-cx)*uz)<halfWidthM+margin);
  }
  for (const [id, points] of Object.entries(LANES)) {
    const local = points.map(([lat, lon, height]) => route.frame.toLocal({ lat: lat!, lon: lon!, height: height! }));

    const half = stripHalfWidth(Number(id)) + clearanceM;
    const xs = local.map((p) => p.x),
      zs = local.map((p) => p.z);
    const west = Math.min(...xs) - half,
      east = Math.max(...xs) + half,
      south = Math.min(...zs) - half,
      north = Math.max(...zs) + half;
    if(east<bounds.x0||west>bounds.x1||north<bounds.z0||south>bounds.z1)continue;
    const segments: ((x: number, z: number) => boolean)[] = [];
    strips.push((x, z) => x >= west && x <= east && z >= south && z <= north && segments.some((hit) => hit(x, z)));
    for (let i = 1; i < local.length; i++) {
      const p = local[i - 1]!,
        q = local[i]!,
        dx = q.x - p.x,
        dz = q.z - p.z,
        len2 = dx * dx + dz * dz;
      if (!len2) continue;
      segments.push((x, z) => {
        const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / len2));
        return (x - p.x - t * dx) ** 2 + (z - p.z - t * dz) ** 2 < half * half;
      });
    }
  }
  return strips.length ? (x: number, z: number) => strips.some((hit) => hit(x, z)) : undefined;
}

// A lane may cross a tile even when both endpoints lie outside.
export function touchesStop(points:readonly {x:number;z:number}[],bounds:ThingsInput['bounds'],pad:number){
  return points.length>0&&!points.every(p=>p.x<bounds.x0-pad)&&!points.every(p=>p.x>bounds.x1+pad)&&
    !points.every(p=>p.z<bounds.z0-pad)&&!points.every(p=>p.z>bounds.z1+pad);
}

function parkedRig(box:Box,axle:Axle,kind:string){
 const glass:Rgb=[45,66,74],green:Rgb=[64,99,65];
 if(kind==='tractor'){
   axle(-1.25);axle(1.4);
   box(0,0,.66,4.1,1.7,.54,green);
   box(-.9,0,1.2,1.85,1.9,1.41,glass,FACE.glass);
   box(-.9,0,2.61,2,2.05,.13,cream);
   box(1,0,1.2,1.65,1.51,.57,green);
   box(1.6,.66,1.77,.13,.13,.86,steel);
   for(const s of [-1,1])box(-1.23,s*1.07,1.08,1.47,.55,.15,green);
   return;
 }
 box(-.3,0,.6,6.4,1.82,.23,steel);
 box(3.28,0,.59,1.52,.16,.16,steel);
 axle(-1.25);axle(-.14);
 if(kind==='boat'){
   for(let i=0;i<5;i++){
     const w=[2.17,2.25,2.12,1.66,.85][i];
     box(-2.82+1.24*i,0,.83+i*.045,1.24,w,.74,cream);
     box(-2.82+1.24*i,0,1.57+i*.045,1.24,w+.025,.11,[62,91,117]);
   }
   box(.41,0,1.82,1.63,1.78,.56,glass,FACE.glass);
   box(-3.61,0,.8,.34,.52,.98,steel);
 }else{
   box(-.32,0,.83,6.38,2.37,2.3,cream,FACE.ribbed);
   if(kind==='camper'){
     for(const sign of [-1,1])for(const x of [-2.3,.86])box(x,sign*1.2,1.92,1.28,.05,.7,glass,FACE.glass);
     box(-.7,0,3.13,1.12,.81,.26,steel);
     box(-.75,1.21,.83,.82,.07,2.03,[124,130,124]);
   }
 }
}
