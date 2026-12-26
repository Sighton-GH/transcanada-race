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

export function buildCanyon(route: WorldRoute, start:number, end:number, concrete:MeshBuilder, steel:MeshBuilder, earth:MeshBuilder) {
  if(route.id!==canyonRoute) return;
  for(const deck of canyon.decks) {
    const girder = deck.name==='SHEEP' || deck.span===23 ? concrete : steel;
    for(let s=Math.max(start,deck.from);s<Math.min(end,deck.to);s+=8) {
      const t=Math.min(end,deck.to,s+8);
      for(const side of [-1,1]) {
        const a=roadside(route,s,side), b=roadside(route,t,side);
        strip(girder,a,b,-1.1,-.7,-(deck.span===23?2.1:3.4),-1.6);
        strip(steel,a,b,.03,.17,1.02,1.14);
      }
    }
  }
  for(const cut of canyon.faces) {
    // Uphill to the left. Taper the exposed rock at each end of the excavation.
    const section=(s:number)=>{
      const at=roadside(route,s,-1);
      const height=cut.height*Math.min(1,(s-cut.from)/55,(cut.to-s)/55);
      return {at,crest:at(cut.ditch+height*.45, height*(.93+.07*Math.cos(s*.19)))};
    };
    for(let s=Math.max(start,cut.from);s<Math.min(end,cut.to);) {
      const t=Math.min(end,cut.to,cut.from+6*(1+Math.floor((s-cut.from)/6)));
      const a=section(s), b=section(t), d=cut.ditch;
      // V ditch and battered cut, facing the road.
      earth.face([a.at(0,-.2),b.at(0,-.2),b.at(d/2,-1.4),a.at(d/2,-1.4)],a.at(0,-4));
      earth.face([a.at(d/2,-1.4),b.at(d/2,-1.4),b.at(d,0),a.at(d,0)],a.at(d,-4));
      earth.face([a.at(d,0),b.at(d,0),b.crest,a.crest],a.at(d+10,0));
      strip(concrete,a.at,b.at,d-1,d,-1.5,1.1);
      if((s-cut.from)%6===0) strip(steel,a.at,roadside(route,s+.16,-1),d-.65,d-.46,1,4.1);
      for(const h of [1.8,2.55,3.3,4]) strip(steel,a.at,b.at,d-.6,d-.52,h,h+.07);
      s=t;
    }
  }
}
