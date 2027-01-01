import type { WorldRoute } from './route';
import type { MeshBuilder, Vec } from './interchanges';
import { directionalBridges, rivers } from './generated/river-structures';
import { carriagewayEdge, frameAt } from './interchanges';
import { roadside, strip } from './canyon';

/** A straight member between two points, square in section (steel or concrete). */
export function member(mesh: MeshBuilder, a: Vec, b: Vec, size: number): void {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz) || 1;
  // Two directions across the member.
  let px = -dz, pz = dx; const py = 0, pl = Math.hypot(px, pz);
  if (pl < 1e-6) { px = 1; pz = 0; } else { px /= pl; pz /= pl; }
  const qx = (dy * pz - dz * py) / l, qy = (dz * px - dx * pz) / l, qz = (dx * py - dy * px) / l;
  const h = size / 2, c: Vec[] = [];
  for (const p of [a, b]) for (const [u, v] of [[-h, -h], [h, -h], [h, h], [-h, h]] as const) c.push([p[0] + px * u + qx * v, p[1] + py * u + qy * v, p[2] + pz * u + qz * v]);
  // box() wants bottom four then top four: here the two ends.
  mesh.box(c, { top: true, bottom: true });
}

/** Panels at each end of a truss that stand on shallow girders: there the bank, or a road that
 * passes under the bridge (Colvin Road at Spences Bridge), comes closer to the deck than a truss
 * is deep. The lengths follow the ground, not a drawing of the bridge. */
const SHORE_PANELS: Readonly<Record<string, readonly [number, number]>> = { REVELSTOKE: [5, 5], ALEXANDRA: [4, 4], 'SPENCES NEW': [6, 8] };

/** Fascia girders and trusses follow the same frames as the deck. Keep
 * through-truss bracing above truck clearance, outside the parapets. */
export function buildRiverSpans(route:WorldRoute,start:number,end:number,concrete:MeshBuilder,steel:MeshBuilder) {
  for(const d of rivers[route.id]??[]){
    if(d.from>=end || d.to<=start) continue;
    // These crossings have separately mapped decks below, not one union span.
    if(directionalBridges[route.id]?.some(p=>d.source===`OSM ${p.east.way}/${p.west.way}`))continue;
    const count=Math.ceil((d.to-d.from)/10), pitch=(d.to-d.from)/count;
    // DriveBC camera 586 looks east at the open approach and inclined
    // end posts. Approach lengths and truss height are visual estimates.
    const [near,far]=SHORE_PANELS[d.name]??[0,0];
    for(let i=0;i<count;i++){
      const s=d.from+i*pitch;
      if(s<start || s>=end) continue;
      const t=s+pitch;
      const truss=d.kind!=='girder' && i>=near && i<count-far, through=truss && d.kind==='through';
      const entering=through && i===near, leaving=through && i===count-far-1;
      const top=through?12:-1.6, base=through?-.8:-9;
      for(const side of [-1,1]){
        const a=roadside(route,s,side), b=roadside(route,t,side);
        if(!truss){
          // The web ends inside the flange, so the two undersides never share a plane.
          const depth=d.name==='Park'?4.8:d.name==='R.W. BRUHN'?3.6:3;
          strip(d.name==='DONALD'?concrete:steel,a,b,-1.2,-.7,-depth+.1,-1.65);
          strip(steel,a,b,-1.45,-.45,-depth,-depth+.16);
          // Exposed steel webs under each half of the Bruhn replacement
          // and the Park and Yoho decks. The spacing and depth are modelled.
          if(d.name==='Park' || d.name==='Yoho' || d.name==='R.W. BRUHN') {
            strip(steel,a,b,-4.3,-4.05,-depth+.1,-1.65);
            strip(steel,a,b,-4.6,-3.75,-depth,-depth+.16);
            member(steel,a(-4.18,-depth+.3),a(-.95,-1.7),.17);
            member(steel,a(-4.18,-1.7),a(-.95,-depth+.3),.17);
          }
        }else{
          const x=through?.85:-.6;
          member(steel,a(x,base),b(x,base),.47);
          member(steel,a(x,entering?base:top),b(x,leaving?base:top),.48);
          if(!entering) member(steel,a(x,base),a(x,top),.38);
          if(!entering && !leaving) member(steel,a(x,i%2?top:base),b(x,i%2?base:top),.34);
          if(!through && i===count-far-1) member(steel,b(x,base),b(x,top),.38);
        }
      }
      if(through && !entering) member(steel,roadside(route,s,-1)(.85,top),roadside(route,s,1)(.85,top),.45);
    }
  }
  for(const p of directionalBridges[route.id]??[]) for(const direction of ['east','west'] as const){
    const d=p[direction];if(d.from>=end||d.to<=start)continue;
    const count=Math.ceil((d.to-d.from)/10),pitch=(d.to-d.from)/count;
    const edgeAt=(s:number)=>{const f=frameAt(route,s),e=carriagewayEdge(route,s,direction==='east'?'with':'against',f);
      return (offset:number,h:number):Vec=>[f.x+(e.verge+e.sign*offset)*f.nx,e.height+h,f.z+(e.verge+e.sign*offset)*f.nz];};
    for(let i=0;i<count;i++){
      const s=d.from+i*pitch,t=s+pitch;if(s<start||s>=end)continue;
      // Modelled girder web, kept completely within that deck's footprint.
      // Moraine Creek's visible concrete beams use the concrete material.
      const mesh=p.material==='concrete'?concrete:steel;
      strip(mesh,edgeAt(s),edgeAt(t),-1.2,-.7,-2.2,-1.65);
    }
  }

}
