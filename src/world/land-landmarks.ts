import { footprintShape } from './building-kinds';
import { ownsRoutePoint, type ThingsInput } from './land-things';
import { coveringRectangles } from './building-shapes';
import type { Vec3 } from './geodesy';
import type { ThingBuilder, Rgb } from './land-things';
import type { PlacedBuilding } from './roadside-buildings';

type Wing=ReturnType<typeof coveringRectangles>[number];
/** Strict plan overlap, including roofs extending across the top of another wing. */
function overlaps(a:Wing,b:Wing):boolean{
  for(const [x,z] of [[a.ux,a.uz],[-a.uz,a.ux],[b.ux,b.uz],[-b.uz,b.ux]] as const){
    const extent=(q:Wing)=>q.hl*Math.abs(q.ux*x+q.uz*z)+q.hw*Math.abs(-q.uz*x+q.ux*z);
    if(Math.abs((a.cx-b.cx)*x+(a.cz-b.cz)*z)>=extent(a)+extent(b)+.1)return false;
  }
  return true;
}
/** The chateau has distinctive rows of cream gabled dormers with red
 * roofs (Shuswap Tourism's exterior photos). Fit modelled dormers on
 * the roofs of the fallback wings without inventing separate buildings
 * or putting them into another wing's roof valley. */
function fallbackHotelDormers(q:Wing,all:readonly Wing[],y:number,rise:number,anchor:Vec3,out:ThingBuilder){
  if(q.hl<9||q.hw<3)return;
  const roof:Rgb=[163,43,36],wall:Rgb=[236,217,182],glass:Rgb=[76,100,107],n=Math.floor(q.hl/3.6);
  for(let i=0;i<n;i++)for(const side of [-1,1]){
    const a=q.hl*((2*i+1)/n-1),d=side*q.hw*.62,candidate={cx:q.cx+a*q.ux-d*q.uz,cz:q.cz+a*q.uz+d*q.ux,ux:q.ux,uz:q.uz,hl:1.1,hw:q.hw*.22};
    if(all.some(other=>other!==q&&overlaps(candidate,other)))continue;
    const x=candidate.cx-anchor.x,z=candidate.cz-anchor.z,base=y+rise*.15,high=rise*.56,angle=Math.atan2(q.uz,q.ux)+Math.PI/2;
    out.begin(x,z,false);
    out.box(x,base,z,2*candidate.hw,2*candidate.hl,high,angle,wall,roof,0,0,Math.min(1.1,rise*.38),0,.06);
    // A glazed vertical face at the lower end of each cross-gable. It
    // sits just forward of the wall, not coplanar with it.
    const at=(u:number,h:number)=>[x+q.ux*u-side*q.uz*(candidate.hw+.014),base+h,z+q.uz*u+side*q.ux*(candidate.hw+.014)] as const;
    const corners=[at(-.66,high*.22),at(.66,high*.22),at(.66,high*.83),at(-.66,high*.83)];
    out.face(side>0?corners:corners.reverse(),glass);
  }
}

/** OSM way ids in the packaged roadside footprints. The ridges, pitches and colours
 * are modelled. Rogers Pass uses the accepted footprint. Three Valley can also be fitted wing by wing. */
export function landmarkRoofs(buildings: readonly PlacedBuilding[], anchor: Vec3, out: ThingBuilder, input: ThingsInput) {
  cutNet(input,out);
  // The entire hotel footprint may be rejected on the steep shore. Keep only
  // individual wings with dry ground and road clearance in that case.
  const route = input.route;
  if (route && !buildings.some((b) => b.id === 'w165405168')) {
    const project = ([lon, lat]: number[]) => route.frame.toLocal({ lat: lat!, lon: lon!, height: 500 });
    const p = project(hotel[0]!);
    if (Math.abs(p.x - anchor.x) < 2500 && Math.abs(p.z - anchor.z) < 2500) {
      const ring = hotel.map(project);
      // Keep the complete fallback under one footprint owner, as for the
      // accepted mapped building, rather than duplicating individual wings.
      const cx=ring.reduce((sum,p)=>sum+p.x,0)/ring.length,cz=ring.reduce((sum,p)=>sum+p.z,0)/ring.length;
      const rectangles=ownsRoutePoint(route,input.interval,cx,cz)?coveringRectangles(ring, footprintShape(ring), 10):[];
      for (const q of rectangles) {
        if (q.hw < 2 || q.hl < 3) continue;
        let low = Infinity,
          high = -Infinity;
        for (let i = 0; i <= Math.ceil(q.hl) && !Number.isNaN(low); i++)
          for (let j = 0; j <= Math.ceil(q.hw); j++) {
            const a = q.hl * ((2 * i) / Math.ceil(q.hl) - 1),
              b = q.hw * ((2 * j) / Math.ceil(q.hw) - 1);
            const x = q.cx + q.ux * a - q.uz * b,
              z = q.cz + q.uz * a + q.ux * b;
            const y = input.sampler.sampleHeight(x - anchor.x, z - anchor.z);
            if (
              y === undefined ||
              input.use.waterWithin(x, z, 2) ||
              input.built(x, z) ||
              input.beyondVerge(x, z) < 2 ||
              !input.clearing(x, z, 0, 2)
            ) {
              low = NaN;
              break;
            }
            low = Math.min(low, y);
            high = Math.max(high, y);
          }
        if (!(high - low < 9)) continue;
        const x = q.cx - anchor.x,
          z = q.cz - anchor.z;
        // These fallback wings have fixed collision bodies, so their
        // rendered geometry must remain visible at every quality setting.
        out.begin(x, z, false, true);
        out.box(
          x,
          low,
          z,
          2 * q.hl,
          2 * q.hw,
          11,
          Math.atan2(q.uz, q.ux),
          [223, 206, 177],
          [163, 43, 36],
          3,
          0.61,
          3,
          1,
          0.55,
        );
        out.solid(x, low, z, q.hl, q.hw, 11, 3, Math.atan2(q.uz, q.ux));
        fallbackHotelDormers(q,rectangles,low+11,3,anchor,out);
      }
    }
  }
  for (const b of buildings) {
    if (b.id === 'n3b15ccf02de8' && b.facing && b.shape) {
      // Hell's Gate upper station. Clad the road-facing walls of the
      // existing NRCan footprint, keeping its walls and collision intact.
      const red: Rgb = [164, 49, 35],
        iron: Rgb = [52, 61, 59],
        glass: Rgb = [85, 125, 137],
        ivory: Rgb = [236, 222, 183];
      for (const [i, p] of b.ring.entries()) {
        const q = b.ring[(i + 1) % b.ring.length]!,
          dx = q.x - p.x,
          dz = q.z - p.z,
          len = Math.hypot(dx, dz);
        if (len < 4) continue;
        const sign = (p.x - b.shape.cx) * -dz + (p.z - b.shape.cz) * dx > 0 ? 1 : -1;
        const nx = (-sign * dz) / len,
          nz = (sign * dx) / len;
        if (nx * b.facing.x + nz * b.facing.z < 0.1) continue;
        const x = (p.x + q.x) / 2 - anchor.x,
          z = (p.z + q.z) / 2 - anchor.z,
          y = b.topY - anchor.y;
        out.begin(x, z, false);
        const block = (u: number, d: number, h: number, w: number, t: number, r: number, c: Rgb) =>
          out.box(x + u * nz + nx * d, y + h, z - u * nx + nz * d, w, t, r, Math.atan2(dz, dx), c, c, 0, 0, 0, 0);
        block(0, 0.09, -3, len, 0.28, 2.5, red);
        block(0, 0.18, -3.2, len, 0.36, 0.2, ivory);
        block(0, 0.08, -7.2, len, 0.21, 4, iron);
        const bays = Math.floor(len / 2);
        for (let j = 0; j < bays; j++)
          block(((j + 0.5) / bays - 0.5) * len, 0.21, -6.96, len / bays - 0.18, 0.1, 3.5, glass);
        block(0, 0.37, -7.5, len, 0.9, 0.32, red);
        if (len < 7) continue;
        // A suspended car pictogram above the entrance.
        block(0, 0.13, -13.5, 5.6, 0.35, 5.8, iron);
        block(0, 0.34, -13.2, 5.1, 0.12, 5.2, ivory);
        block(0, 0.45, -9, 4.6, 0.14, 0.14, iron);
        block(0, 0.46, -10.4, 0.19, 0.16, 1.42, iron);
        block(0, 0.48, -12.6, 3.2, 0.18, 2.4, red);
        for (const side of [-1, 1]) block(side * 0.74, 0.6, -11.52, 1.29, 0.1, 1.06, iron);
      }
    }
    const gap = b.id === 'w165405168';
    if ((!gap && b.id !== 'w305885310') || !b.shape) continue;
    const roof: Rgb = gap ? [163, 43, 36] : [61, 85, 78];
    const trim: Rgb = gap ? [236, 217, 182] : [135, 101, 72];
    const y = b.topY - anchor.y;
    for (const [i, q] of coveringRectangles(b.ring, b.shape, 10).entries()) {
      const x = q.cx - anchor.x,
        z = q.cz - anchor.z;
      out.begin(x, z, false);
      const rise = Math.min(gap ? 4.8 : 6, q.hw * (gap ? 0.52 : 0.8));
      const angle = Math.atan2(q.uz, q.ux);
      // Distinct ridge elevations where two wings intersect.
      out.box(x, y, z, 2 * q.hl, 2 * q.hw, 0.3 + i * 0.035, angle, trim, roof, 0, 0, rise, 0.1, 0.45);
      if (!gap || q.hl < 9 || q.hw < 3) continue;
      // Pairs of projecting dormers on the two roof slopes.
      const n = Math.floor(q.hl / 3.6);
      for (let j = 0; j < n; j++)
        for (const side of [-1, 1]) {
          const a = q.hl * ((2 * j + 1) / n - 1),
            d = side * q.hw * 0.78;
          out.box(
            x + a * q.ux - d * q.uz,
            y,
            z + a * q.uz + d * q.ux,
            q.hw * 0.45,
            2.25,
            rise * 0.53,
            angle + Math.PI / 2,
            trim,
            roof,
            0,
            0,
            0.95,
            0,
            0.12,
          );
        }
    }
  }
}

// © OpenStreetMap contributors, ODbL 1.0. Way 165405168 from the packaged Salmon Arm roadside file.
const hotel = [
  [-118.4475088, 50.9339702],
  [-118.447461, 50.9339912],
  [-118.4472624, 50.93408],
  [-118.4468248, 50.9342757],
  [-118.4464504, 50.9344433],
  [-118.4458834, 50.9338891],
  [-118.4461674, 50.9337539],
  [-118.4463179, 50.9336828],
  [-118.4462696, 50.9336051],
  [-118.4469187, 50.9332568],
  [-118.4467364, 50.9331115],
  [-118.4460873, 50.933436],
  [-118.4461355, 50.9334935],
  [-118.4459301, 50.9335779],
  [-118.4458496, 50.9335305],
  [-118.4457691, 50.9335643],
  [-118.4458029, 50.9336118],
  [-118.4456029, 50.9336996],
  [-118.4456581, 50.9337369],
  [-118.4454795, 50.9337942],
  [-118.4455455, 50.933862],
  [-118.4462573, 50.9345481],
  [-118.4463378, 50.9345211],
  [-118.4463861, 50.9345752],
  [-118.4464933, 50.9345786],
  [-118.4466022, 50.9345382],
  [-118.4466505, 50.9345686],
  [-118.4475732, 50.9341494],
  [-118.4475448, 50.9341222],
  [-118.4475947, 50.934102],
  [-118.4475571, 50.9340716],
  [-118.4476038, 50.9340545],
];

import {roadside} from './canyon';
import {walls} from './generated/active-inventory';
export function netSpan(a:Vec3,b:Vec3){
  const run=Math.hypot(a.x-b.x,a.z-b.z);
  return run>.05&&run<2.7&&Math.abs(a.y-b.y)<run*2.8;
}
/** Pin each course independently. Missing probes break the run at cut ends. */
function cutNet(input:ThingsInput,out:ThingBuilder){
  const {route,anchor,interval}=input;
  if(!route||!interval)return;
  const cuts=walls[route.id]??[];
  for(const wall of cuts){
    if(!wall.above||wall.to<=interval[0]||wall.from>=interval[1])continue;
    let previous:(Vec3|undefined)[]=[];
    const end=Math.min(interval[1],wall.to),start=Math.max(wall.from,interval[0]);
    const n=Math.ceil((end-start)/1.25),continues=cuts.some(next=>next!==wall&&next.above&&next.id===wall.id&&next.side===wall.side&&next.from===end);
    for(let i=0;i<=n;i++){
      // The horizontal and diagonal strands still run to the shared final
      // row. The next tile or surveyed piece owns its vertical course and
      // anchors, so that boundary never draws two identical lines.
      const ownCourse=i<n||end===wall.to&&!continues;
      const at=roadside(route,start+(end-start)*i/n,wall.side),row:(Vec3|undefined)[]=[];
      const point=(d:number)=>{
        const [X,,Z]=at(d,0),x=X-anchor.x,z=Z-anchor.z,y=input.sampler.sampleHeight(x,z);
        if(y===undefined||!input.clearing(X,Z,0,.35)||input.use.waterWithin(X,Z,.4))return;
        return {x,y:y+.085,z};
      };
      const base=point(3),top=point(12);
      if(!base||!top||top.y-base.y<4){previous=[];continue;}
      out.begin(base.x,base.z,true);
      for(let j=0;j<=9;j++){
        const p=row[j]=point(3+j);
        if(!p)continue;
        const edge=(q:Vec3|undefined,r:number)=>{
          if(q&&netSpan(p,q))out.line(p,q,r,[82,85,82],true);
        };
        if(ownCourse)edge(row[j-1],.018);edge(previous[j],j===9||!j?.03:.014);
        edge(previous[j-1],.01);edge(previous[j+1],.01);
        if(ownCourse&&(!i||i===n||i%3===0))if(j%3===0)out.line({...p,y:p.y-.48},{...p,y:p.y+.08},.055,[119,118,111],true);
      }
      previous=row;
    }
  }
}
