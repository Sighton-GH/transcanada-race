import { canyon, canyonRoute } from './generated/canyon-structures';
import { frameAt, type MeshBuilder, type Vec } from './interchanges';
import { crossSection } from './carriageway';
import { oppositeAt } from './medians';
import type { WorldRoute } from './route';

export function canyonDeck(id: string, s: number) {
  return id === canyonRoute ? canyon.decks.find(d => d.from <= s && s <= d.to) : undefined;
}

/** Closed strips in the road's frame. The same section is sampled on both sides of a tile seam. */
export function strip(mesh: MeshBuilder, a: (d:number,h:number)=>Vec, b: (d:number,h:number)=>Vec,
  left: number, right: number, base: number, top: number) {
  mesh.box([a(left,base),b(left,base),b(right,base),a(right,base),
    a(left,top),b(left,top),b(right,top),a(right,top)]);
}
export function roadside(route: WorldRoute, s: number, side: number) {
  const f = frameAt(route,s), c = crossSection(f.width);
  const edge = route.hasOppositeCarriageway(s) ? side < 0 ? -oppositeAt(route,s,f.width).vergeOuterM : c.vergeRightM
    : f.width / 2 + 1.8;
  return (d:number,h:number): Vec => [f.x+side*(edge+d)*f.nx,f.y+h,f.z+side*(edge+d)*f.nz];
}

type Section = ReturnType<typeof roadside>;
type Profile = readonly (readonly [number,number])[];

/** Sweep a convex, counter-clockwise roadside profile. Adjacent bays share one ring of
 * vertices and have no cross-wall faces between them. Cap the two ends of the run. */
function sweep(mesh:MeshBuilder, rows:Section[], side:number, profile:Profile) {
  const n=profile.length, start=mesh.positions.length/3;
  const triangle=(a:number,b:number,c:number)=>{
    if (side>0) mesh.indices.push(a,b,c);
    else mesh.indices.push(a,c,b);
  };
  for(const row of rows) for(const [d,y] of profile) mesh.vertex(row(d,y));
  const last=start+(rows.length-1)*n;
  for(let k=start;k<last;k+=n) for(let i=0;i<n;i++){
    const a=k+i,b=k+(i+1)%n;
    triangle(a,b,b+n);
    triangle(a,b+n,a+n);
  }
  for(let i=1;i<n-1;i++){
    triangle(start,start+i+1,start+i);
    triangle(last,last+i,last+i+1);
  }
}

const rectangle=(l:number,r:number,b:number,t:number):Profile=>[[l,b],[r,b],[r,t],[l,t]];

/** Anchor panel boundaries to the feature, including when the tile clips its first bay. */
function stations(from:number,to:number,start:number,end:number,step:number) {
  const lo=Math.max(from,start),hi=Math.min(to,end);
  const values=[lo];
  for(let i=Math.floor((lo-from)/step)+1;from+i*step<hi;i++) values.push(from+i*step);
  values.push(hi);
  return values;
}

export function buildCanyon(route: WorldRoute, start:number, end:number, concrete:MeshBuilder, steel:MeshBuilder, earth:MeshBuilder) {
  if(route.id!==canyonRoute || end<=start) return;
  for(const deck of canyon.decks) {
    if(deck.from>=end || deck.to<=start) continue;
    const girder = deck.name==='SHEEP' || deck.span===23 ? concrete : steel;
    const ss=stations(deck.from,deck.to,start,end,8);
    for(const side of [-1,1]) {
      const rows=ss.map(s=>roadside(route,s,side));
      sweep(girder,rows,side,rectangle(-1.1,-.7,-(deck.span===23?2.1:3.4),-1.6));
      sweep(steel,rows,side,rectangle(.03,.17,1.02,1.14));
    }
  }
  for(const wall of canyon.walls) {
    if(wall.from>=end || wall.to<=start) continue;
    // The downslope face steps out towards its toe on the earth walls. The concrete
    // wall has a vertical face. Let the modelled footing disappear into the bank.
    const rows=stations(wall.from,wall.to,start,end,6).map(s=>roadside(route,s,1));
    const toe=wall.kind==='MSE'?1.25+wall.height*.12:1.25;
    sweep(concrete,rows,1,[[.1,-wall.height],[toe,-wall.height],[1.25,-.08],[.1,-.08]]);
    sweep(concrete,rows,1,rectangle(.05,1.36,-.08,.25));
  }
  for(const cut of canyon.faces) {
    if(cut.from>=end || cut.to<=start) continue;
    const d=cut.ditch;
    const ss=stations(cut.from,cut.to,start,end,6);
    const rows=ss.map(s=>roadside(route,s,-1));
    const crests=ss.map((s,i)=>{
      const height=cut.height*Math.min(1,(s-cut.from)/55,(cut.to-s)/55);
      return rows[i]!(d+height*.45,height*(.93+.07*Math.cos((s-cut.from)*.19)));
    });
    for(let i=1;i<rows.length;i++) {
      const a=rows[i-1]!,b=rows[i]!;
      earth.face([a(0,-.2),b(0,-.2),b(d/2,-1.4),a(d/2,-1.4)],a(0,-4));
      earth.face([a(d/2,-1.4),b(d/2,-1.4),b(d,0),a(d,0)],a(d,-4));
      earth.face([a(d,0),b(d,0),crests[i]!,crests[i-1]!],a(d+10,0));
    }
    sweep(concrete,rows,-1,rectangle(d-1,d,-1.5,1.1));
    // Simple rails stand in for the fine mesh. Each post belongs to its starting tile.
    for(let s=cut.from;s<=cut.to;s+=6) {
      const foot=Math.min(s,cut.to-.16);
      if(foot>=start && foot<end) strip(steel,roadside(route,foot,-1),roadside(route,foot+.16,-1),d-.65,d-.46,1,4.1);
    }
    for(const h of [1.8,2.55,3.3,4]) sweep(steel,rows,-1,rectangle(d-.6,d-.52,h,h+.07));
  }
}
