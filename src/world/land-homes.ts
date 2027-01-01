import {LAND} from './land-classes';
import type { Region } from './land-classes';
import type { Rgb, ThingBuilder, ThingsInput } from './land-things';

const wood: Rgb[] = [
  [129, 86, 60],
  [156, 112, 75],
  [100, 83, 65],
  [173, 143, 108],
];
const tin: Rgb[] = [
  [96, 49, 42],
  [66, 83, 77],
  [84, 90, 99],
  [77, 70, 64],
];
const coast: Rgb[] = [
  [193, 200, 192],
  [130, 151, 160],
  [224, 214, 198],
  [159, 163, 162],
];
const valley: Rgb[] = [
  [176, 63, 49],
  [213, 208, 184],
  [154, 55, 43],
  [123, 113, 95],
];
const pick = (colours: Rgb[], t: number) => colours[Math.floor(t * colours.length)]!;
export function homeStyle(region: Region, wall: number, roof: number) {
  switch (region) {
    case 'north-shore':
    case 'metro':
      return { wall: pick(coast, wall), pitch: 0.24 };
    case 'thompson-canyon':
    case 'dry-thompson':
      return { wall: pick(wood, wall), roof: pick(tin, roof), pitch: 0.16, barn: pick(wood, wall) };
    case 'canyon':
    case 'shuswap':
      return { wall: pick(wood, wall), pitch: 0.28, roof: pick(tin, roof) };
    case 'valley':
    case 'valley-east':
      return { pitch: 0.23, barn: pick(valley, wall) };
    default:
      return { wall: pick(wood, wall), roof: pick(tin, roof), pitch: 0.39 };
  }
}

const frontKinds = new Set(['house', 'townhouse', 'barn', 'farmshed', 'motel', 'hotel', 'garage', 'retail', 'canopy']);
/** Small additions confined to a clear, nearly level frontage. Match the
 * direction of the long wall; leave the mapped footprint and solids intact. */
export function frontage(input: ThingsInput, out: ThingBuilder) {
  const { anchor, sampler } = input;
  for (const b of input.buildings ?? []) {
    const q = b.shape,
      f = b.facing;
    if (!q || !f || q.fill < 0.86 || q.halfLengthM < 4 || !b.kind || !frontKinds.has(b.kind)) continue;
    const { cx, cz, ux, uz } = q;
    const facing = ux * f.z - uz * f.x;
    if (Math.abs(facing) < 0.65 || input.beyondVerge(cx, cz) > 96) continue;
    const side = Math.sign(facing),
      angle = Math.atan2(uz, ux);
    const at = (a: number, d: number) => {
      const x = cx + ux * a - uz * (q.halfWidthM + d) * side,
        z = cz + uz * a + ux * (q.halfWidthM + d) * side;
      const y = sampler.sampleHeight(x - anchor.x, z - anchor.z);
      if (
        y === undefined ||
        input.use.waterWithin(x, z, 1.5) ||
        !input.clearing(x, z, 0, 1.5) ||
        (d > 2.5 && input.built(x, z))
      )
        return;
      return [x - anchor.x, y, z - anchor.z] as const;
    };
    const alpine =
      input.region === 'monashee' || input.region === 'selkirk' || input.region === 'columbia' || input.region === 'rockies';
    const ranch = input.region === 'dry-thompson' || input.region === 'thompson-canyon';
    const lodging = b.kind === 'hotel' || b.kind === 'motel';
    if(b.town&&b.kind==='house'){
      const d=b.town.yard;
      for(const sign of [-1,1]){
        const v=at(sign*(q.halfLengthM-.6),d);
        if(!v||!input.clearing(v[0]+anchor.x,v[2]+anchor.z,0,2))continue;
        out.begin(v[0],v[2],true);
        out.box(v[0],v[1],v[2],1.65,.62,.69,angle,[70,89,49],[83,101,55],0,0,0,.32);
      }
    }
    // Keep the roofline and forecourt of a mapped canopy. A pair of bands
    // identifies its fascia without inventing a retailer or a fuel interaction.
    if (b.kind === 'canopy') {
      const y = b.topY - anchor.y;
      for (const sign of [-1, 1]) {
        const u = q.halfWidthM * sign;
        const x = cx - uz * u - anchor.x,
          z = cz + ux * u - anchor.z;
        if (!input.clearing(x + anchor.x, z + anchor.z, 0, 0.15)) continue;
        out.begin(x, z, true);
        out.box(x, y - 0.55, z, 2 * q.halfLengthM, 0.14, 0.38, angle, [36, 94, 93], tin[1]!, 0, 0, 0, 0);
        out.box(x, y - 0.16, z, 2 * q.halfLengthM, 0.14, 0.1, angle, [227, 161, 68], tin[1]!, 0, 0, 0, 0);
      }
      continue;
    }
    const drive = b.kind === 'garage' || b.kind === 'barn' || b.kind === 'farmshed',
      half = drive ? 1.8 : 3;
    const a = at(-half, 0.3),
      c = at(half, 0.3),
      d = at(half, 6),
      e = at(-half, 6),
      m = at(0, 3);
    if (!a || !c || !d || !e || !m || [a, c, d, e].some((p) => Math.abs(p[1] - m[1]) > 0.22)) continue;
    const [x, y, z] = m;
    out.begin(x, z, true);
    if (drive) {
      const lift = ([x, y, z]: readonly number[]) => [x!, y! + 0.035, z!] as const;
      const corners = [a, e, d, c].map(lift);
      out.face(side > 0 ? corners : corners.reverse(), b.kind === 'garage' ? [155, 150, 140] : [165, 146, 112]);
      if (b.kind !== 'garage' && b.topY - anchor.y - y > 3.6) {
        // Sliding barn doors, diagonal rails and the overhead track.
        const panel = at(0, 0.12);
        if (!panel) continue;
        const [px, , pz] = panel;
        const paint: Rgb = ranch ? [119, 97, 74] : [154, 59, 49],
          trim: Rgb = [211, 203, 179];
        out.begin(px, pz, true, true); // The door stays visible wherever its solid does.
        out.box(px, y, pz, 3.55, 0.18, 3, angle, paint, paint, 0, 0, 0, 0.18);
        out.solid(px, y, pz, 1.78, 0.1, 3, 0.3, angle);
        out.begin(px, pz, true); // The overhead trim and diagonal markings are cosmetic.
        out.box(px, y + 3, pz, 4.7, 0.23, 0.13, angle, trim, trim, 0, 0, 0, 0);
        for (const sign of [-1, 1]) {
          const a = at(1.7 * sign, 0.23),
            b = at(0, 0.23);
          if (!a || !b) continue;
          out.line({ x: a[0], z: a[2], y: y + 0.15 }, { x: b[0], z: b[2], y: y + 2.9 }, 0.065, trim);
        }
      }
    } else {
      const roof = at(0, 1.35);
      if (!roof || b.topY - anchor.y - y < 3.4) continue;
      const rail: Rgb = alpine
        ? [103, 68, 46]
        : ranch
          ? [146, 115, 79]
          : input.region === 'canyon'
            ? [107, 78, 56]
            : [205, 200, 181];
      const retail = b.kind === 'retail';
      const supports=[-1,1].map(s=>at(2.45*s,2.15));
      // A retail awning is not cantilevered from a wall: its rear edge
      // stands .35m away. Require two grounded supports or leave it out.
      if(retail&&supports.some(p=>!p||Math.abs(p[1]-y)>.55))continue;
      const canopy: Rgb = retail ? [137, 60, 49] : lodging ? [47, 87, 83] : [67, 74, 73];
      const rise = retail ? 0.05 : alpine ? 0.81 : ranch ? 0.13 : 0.42;
      // A roof and tall structural supports are solid parts of the frontage, including at Minimum.
      // Keep just the slab's thickness solid so the open space beneath it stays open.
      out.begin(roof[0], roof[2], true, true);
      out.solid(roof[0], y + 2.48, roof[2], 2.8, 1, .16, 0, angle);
      out.box(roof[0], y + 2.48, roof[2], 5.6, 2, 0.16, angle, rail, canopy, 0, 0, rise, 0);
      // Unlike the walls of a closed building, the canopy is visible from below.
      const under = (a: number, b: number) => [roof[0] + ux * a - uz * b, y + 2.48, roof[2] + uz * a + ux * b] as const;
      out.face([under(-2.8, -1), under(2.8, -1), under(2.8, 1), under(-2.8, 1)], rail);
      out.begin(roof[0], roof[2], true); // The sign and fascia are cosmetic.
      if (lodging) {
        // Road-facing lodging pictogram. All parts share the existing tile batch.
        const board = at(0, 2.46);
        if (board) {
          const panel = (u: number, h: number, len: number, high: number, depth: number, colour: Rgb) => {
            out.box(board[0] + ux * u, y + h, board[2] + uz * u, len, depth, high, angle, colour, colour, 0, 0, 0, 0);
          };
          const white: Rgb = [240, 237, 212];
          panel(0, 2.44, 1.95, 0.91, 0.12, [37, 78, 109]);
          panel(0, 2.66, 1.48, 0.12, 0.16, white);
          panel(-0.7, 2.55, 0.09, 0.58, 0.16, white);
          panel(0.7, 2.55, 0.09, 0.28, 0.16, white);
          panel(0.2, 2.79, 0.92, 0.24, 0.16, white);
          panel(-0.47, 2.8, 0.24, 0.22, 0.16, white);
        }
      }
      if (retail) {
        out.box(
          roof[0] - side * uz * 0.97,
          y + 2.21,
          roof[2] + side * ux * 0.97,
          5.6,
          0.1,
          0.27,
          angle,
          canopy,
          canopy,
          0,
          0,
          0,
          0,
        );
      }
      for (const [index,s] of [-1, 1].entries()) {
        const p = supports[index];
        if (!p) continue;
        const size = alpine ? .31 : .16, base=retail?p[1]:y, high=y+2.48-base;
        out.begin(p[0], p[2], true, true);
        out.solid(p[0], base, p[2], size / 2, size / 2, high, .28, angle);
        // The roof underside closes these posts: do not put a second coplanar cap there.
        out.box(p[0], base, p[2], size, size, high, angle, rail, rail, 0, 0, 0, .28, 0, false);
        if (b.kind === 'house') {
          out.begin(p[0], p[2], true); // Small decorative railings are not structural supports.
          const end = at(2 * s, 5.8);
          if (!end) continue;
          for (const h of [0.48, 0.94]) out.box(end[0], y + h, end[2], 2, 0.1, 0.13, angle, rail, rail, 0, 0, 0, 0);
          for (const i of [1, 2.9])
            out.box(
              x + s * i * ux - 2.8 * side * uz,
              y,
              z + s * i * uz + 2.8 * side * ux,
              0.12,
              0.12,
              1.12,
              angle,
              rail,
              rail,
              0,
              0,
              0,
              0.25,
            );
        }
      }
    }
  }
}

/** Only the rear of isolated homes. Reject the entire shed if a single
 * corner falls into a neighbouring footprint or off the buildable pad. */
export function rearYards(input:ThingsInput,out:ThingBuilder){
  for(const b of input.buildings??[]){
    const q=b.shape,f=b.facing;
    if(!q||!f||b.kind!=='house'||q.fill<.9||input.beyondVerge(q.cx,q.cz)>95)continue;
    const {ux,uz,cx,cz,halfWidthM:w,halfLengthM:l}=q;
    const toward=ux*f.z-uz*f.x;
    if(Math.abs(toward)<.72||l<4)continue;
    const sign=-Math.sign(toward);
    const spot=(a:number,d:number)=>{
      const x=cx+ux*a-uz*(w+d)*sign,z=cz+uz*a+ux*(w+d)*sign;
      const land=input.use.at(x,z);
      if(land!==LAND.residential&&land!==LAND.lawn&&land!==LAND.farmyard)return;
      if(input.built(x,z)||input.use.waterWithin(x,z,2)||!input.clearing(x,z,0,2))return;
      const X=x-input.anchor.x,Z=z-input.anchor.z,y=input.sampler.sampleHeight(X,Z);
      if(y!==undefined)return {x:X,y,z:Z};
    };
    const angle=Math.atan2(uz,ux),timber:Rgb=[123,97,73];
    const shed=spot(l-2,5.5);
    if(shed&&[-1.6,1.6].every(a=>[-1.3,1.3].every(d=>{
      const hit=spot(l-2+a,5.5+d);
      return hit&&Math.abs(hit.y-shed.y)<.28;
    }))){
      out.begin(shed.x,shed.z,true,true);
      out.solid(shed.x,shed.y,shed.z,1.5,1.15,2.5,.45,angle);
      out.box(shed.x,shed.y,shed.z,3,2.3,2.05,angle,timber,[78,79,76],0,0,.55,.45,.18);
    }
    for(let a=-l+.2;a+2<l;a+=2){
      const p=spot(a,8),r=spot(a+2,8);
      if(!p||!r||Math.abs(p.y-r.y)>.35)continue;
      out.begin(p.x,p.z,true,true);
      const done=out.post(undefined,true);
      // The bendable board already has its roadside collision owner.
      // A second fixed solid would remain after its visible panel falls.
      out.box(p.x+ux,p.y,p.z+uz,1.98,.095,1.13,angle,timber,timber,0,0,0,.42);
      out.box(p.x,p.y,p.z,.13,.14,1.24,angle,timber,timber,0,0,0,.4);
      done();
    }
  }
}
