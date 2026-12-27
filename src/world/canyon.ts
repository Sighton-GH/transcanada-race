import { canyon, canyonRoute } from './generated/canyon-structures';
import { frameAt, type MeshBuilder, type Vec } from './interchanges';
import { crossSection } from './carriageway';
import { oppositeAt } from './medians';
import { linkOpenings } from './road-links';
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

/** Keep the full station grid around bends. On straighter runs a chord may
 * replace several bays if both edges of the section move at most 2.5 cm at
 * every intermediate station. A roadside section is linear in lateral offset,
 * so this also bounds the error everywhere between those edges. */
function simplify(ss:number[], rows:Section[], left:number, right:number) {
  const keep=[rows[0]!];
  const edges=[left,right].map(d=>rows.map(row=>row(d,0)));
  function visit(a:number,b:number) {
    let worst=.025**2, split=-1;
    for(const edge of edges) {
      const p=edge[a]!, q=edge[b]!;
      for(let i=a+1;i<b;i++) {
        const t=(ss[i]!-ss[a]!)/(ss[b]!-ss[a]!), r=edge[i]!;
        const x=r[0]-p[0]-t*(q[0]-p[0]), y=r[1]-p[1]-t*(q[1]-p[1]), z=r[2]-p[2]-t*(q[2]-p[2]);
        const error=x*x+y*y+z*z;
        if(error>worst){ worst=error; split=i; }
      }
    }
    if(split<0) keep.push(rows[b]!);
    else { visit(a,split); visit(split,b); }
  }
  visit(0,rows.length-1);
  return keep;
}

/** What is left of a stretch of road outside its openings. */
function between(from:number,to:number,openings:readonly {fromM:number;toM:number}[]) {
  let runs:Array<readonly [number,number]>=[[from,to]];
  for(const o of openings) runs=runs.flatMap(([a,b])=>o.toM<=a||o.fromM>=b?[[a,b] as const]:[[a,o.fromM] as const,[o.toM,b] as const].filter(([c,d])=>d-c>.5));
  return runs;
}

export function buildCanyon(route: WorldRoute, start:number, end:number, concrete:MeshBuilder, steel:MeshBuilder, earth:MeshBuilder) {
  if(route.id!==canyonRoute || end<=start) return;
  for(const deck of canyon.decks) {
    if(deck.from>=end || deck.to<=start) continue;
    const girder = deck.name==='SHEEP' || deck.span===23 ? concrete : steel;
    const ss=stations(deck.from,deck.to,start,end,8);
    const openings=linkOpenings(route,deck.from,deck.to);
    for(const side of [-1,1]) {
      const rows=simplify(ss,ss.map(s=>roadside(route,s,side)),-1.1,.17);
      sweep(girder,rows,side,rectangle(-1.1,-.7,-(deck.span===23?2.1:3.4),-1.6));
      // The handrail ends where the barrier under it does: at the mouth of a road that comes in from the side.
      for(const [from,to] of between(ss[0]!,ss.at(-1)!,openings.filter(o=>o.side===(side>0?1:0)))) {
        const own=stations(deck.from,deck.to,from,to,8);
        sweep(steel,simplify(own,own.map(s=>roadside(route,s,side)),-1.1,.17),side,rectangle(.03,.17,1.02,1.14));
      }
    }
  }
  for(const wall of canyon.walls) {
    if(wall.from>=end || wall.to<=start) continue;
    // The downslope face steps out towards its toe on the earth walls. The concrete
    // wall has a vertical face. Let the modelled footing disappear into the bank.
    const ss=stations(wall.from,wall.to,start,end,6);
    const toe=wall.kind==='MSE'?1.25+wall.height*.12:1.25;
    const rows=simplify(ss,ss.map(s=>roadside(route,s,1)),.05,Math.max(toe,1.36));
    sweep(concrete,rows,1,[[.1,-wall.height],[toe,-wall.height],[1.25,-.08],[.1,-.08]]);
    sweep(concrete,rows,1,rectangle(.05,1.36,-.08,.25));
  }
  for(const cut of canyon.faces) {
    if(cut.from>=end || cut.to<=start) continue;
    const d=cut.ditch;
    const ss=stations(cut.from,cut.to,start,end,6);
    const rows=ss.map(s=>roadside(route,s,-1));
    // Each of the three strips shares vertices along its length. Split
    // normals at the ditch bottom and toe so both creases stay sharp.
    for(let i=0;i<ss.length;i++) {
      const row=rows[i]!, s=ss[i]!;
      const height=cut.height*Math.min(1,(s-cut.from)/55,(cut.to-s)/55);
      const crest=row(d+height*.45,height*(.93+.07*Math.cos((s-cut.from)*.19)));
      const bottom=row(d/2,-1.4), toe=row(d,0);
      for(const point of [row(0,-.2),bottom,bottom,toe,toe,crest]) earth.vertex(point);
      if(i===0) continue;
      const prev=earth.positions.length/3-12;
      for(const k of [prev,prev+2,prev+4]) {
        // The cut tapers down to its toe at each end, leaving a triangle.
        if(k!==prev+4 || s<cut.to) earth.indices.push(k,k+7,k+6);
        if(k!==prev+4 || ss[i-1]!>cut.from) earth.indices.push(k,k+1,k+7);
      }
    }
    const rails=simplify(ss,rows,d-1,d);
    sweep(concrete,rails,-1,rectangle(d-1,d,-1.5,1.1));
    // Simple rails stand in for the fine mesh. Each post belongs to its starting tile.
    for(let s=cut.from;s<=cut.to;s+=6) {
      const foot=Math.min(s,cut.to-.16);
      if(foot>=start && foot<end) sweep(steel,[roadside(route,foot,-1),roadside(route,foot+.16,-1)],-1,rectangle(d-.65,d-.46,1,4.1));
    }
    for(const h of [1.8,2.55,3.3,4]) sweep(steel,rails,-1,rectangle(d-.6,d-.52,h,h+.07));
  }
}
