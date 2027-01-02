import {tankHillBridgeAt,tankHillBridgeBounds} from './tank-hill';
import { rivers } from './generated/river-structures';
import type { WorldRoute } from './route';

/** Verified common-deck intervals that replace a broader raw bridge tag.
 * Unlike directional decks, both carriageways share the same slab. */
interface ExactCommonDeck { from:number;to:number;scopeFrom:number;scopeTo:number }
const cache=new WeakMap<WorldRoute,readonly ExactCommonDeck[]>();
const routeIds=new Set(Object.entries(rivers).filter(([,spans])=>spans.some(d=>d.replaceRaw)).map(([id])=>id));
function exactCommonDecks(route:WorldRoute):readonly ExactCommonDeck[]{
 let spans=cache.get(route);if(spans)return spans;
 const sections=route.sections.length?route.sections:[{route,offsetM:0,startM:0,endM:route.length}];
 spans=sections.flatMap(({route:r,offsetM,startM,endM})=>(rivers[r.id]??[]).flatMap(d=>d.replaceRaw?[{from:Math.max(startM,d.from+offsetM),to:Math.min(endM,d.to+offsetM),scopeFrom:Math.max(startM,d.replaceRaw[0]+offsetM),scopeTo:Math.min(endM,d.replaceRaw[1]+offsetM)}]:[])).filter(d=>d.from<=d.to&&d.scopeFrom<=d.scopeTo);
 cache.set(route,spans);return spans;
}
/** Undefined retains existing route semantics outside the checked raw run. */
export function mappedCommonBridgeAt(route:WorldRoute,s:number):boolean|undefined{
 const tank=tankHillBridgeAt(route,s);if(tank!==undefined)return tank;
 if(!route.sections.length&&!routeIds.has(route.id))return;
 for(const d of exactCommonDecks(route))if(s>=d.scopeFrom-1e-6&&s<=d.scopeTo+1e-6)return s>=d.from-1e-6&&s<=d.to+1e-6;
}
export function commonBridgeBoundaryStations(route:WorldRoute,start:number,end:number):number[]{
 return [...tankHillBridgeBounds(route,start,end),...exactCommonDecks(route).flatMap(d=>[d.from,d.to]).filter(s=>s>=start&&s<=end)];
}
