import { directionalBridges } from './generated/river-structures';
import type { WorldRoute } from './route';

type DirectionalSpan=(typeof directionalBridges)[string][number];
export interface DeckSides { readonly east: boolean; readonly west: boolean }
const states:readonly DeckSides[]=Object.freeze([
  Object.freeze({east:false,west:false}),Object.freeze({east:true,west:false}),
  Object.freeze({east:false,west:true}),Object.freeze({east:true,west:true}),
]);
const flags=(pair:DirectionalSpan,at:number)=>states[Number(at>=pair.east.from-1e-6&&at<=pair.east.to+1e-6)+2*Number(at>=pair.west.from-1e-6&&at<=pair.west.to+1e-6)];
interface JoinedSpan { pair:DirectionalSpan; offset:number; from:number; to:number }
const joinedCache=new WeakMap<WorldRoute,readonly JoinedSpan[]>();
/** A checked pair overrides raw undirected flags only within its source scope.
 * Sample() is a hot path. Keep translated ranges per immutable joined route,
 * and reuse the four side flags instead of allocating a result each time. */
export function mappedDeckSides(route:WorldRoute,s:number):DeckSides|undefined{
  if(!route.sections.length){
    const pairs=directionalBridges[route.id];if(!pairs)return;
    for(const p of pairs)if(s>=p.from-1e-6&&s<=p.to+1e-6)return flags(p,s);
    return;
  }
  let spans=joinedCache.get(route);
  if(!spans){spans=route.sections.flatMap(section=>(directionalBridges[section.route.id]??[]).map(pair=>({pair,offset:section.offsetM,from:Math.max(section.startM,pair.from+section.offsetM),to:Math.min(section.endM,pair.to+section.offsetM)})).filter(p=>p.from<=p.to));joinedCache.set(route,spans);}
  for(const p of spans)if(s>=p.from-1e-6&&s<=p.to+1e-6)return flags(p.pair,s-p.offset);
}
/** Source-observed outer rail on a directional deck; no guessed style elsewhere. */
export function mappedOuterCapRail(route:WorldRoute,s:number,side:keyof DeckSides):boolean{
  const section=route.sections.length?route.sectionAt(s):undefined,at=s-(section?.offsetM??0);
  return !!directionalBridges[section?.route.id??route.id]?.some(p=>p.outerCapRail&&at>=p[side].from-1e-6&&at<=p[side].to+1e-6);
}
/** The physical deck boundaries in the current route frame (not the raw NRN flags). */
export function deckBoundaryStations(route:WorldRoute,start:number,end:number,side?:keyof DeckSides):number[]{
  const sections=route.sections.length?route.sections:[route.sectionAt(start)];
  const out=new Set<number>();
  for(const section of sections)for(const p of directionalBridges[section.route.id]??[]){
    for(const d of side?[p[side]]:[p.east,p.west,p])for(const local of [d.from,d.to]){
      const s=local+section.offsetM;
      if(s>=section.startM&&s<=section.endM&&s>=start&&s<=end)out.add(s);
    }
  }
  return [...out].sort((a,b)=>a-b);
}

/** Keep the mapped rail centreline plus a modelled four metre half-width clear
 * of concrete. Coordinates are in the section's own frame, like its land cells. */
export function railUnderDirectionalDeck(route:WorldRoute,x:number,z:number,s:number):boolean{
  const pairs=directionalBridges[route.id];if(!pairs)return false;
  for(const p of pairs){if(s<p.from-20||s>p.to+20)continue;
    for(const [ax,az,bx,bz] of p.rail){
      const dx=bx-ax,dz=bz-az,t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1)));
      if((x-ax-dx*t)**2+(z-az-dz*t)**2<=16)return true;
    }
  }
  return false;
}
