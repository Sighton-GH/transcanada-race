/** Positive BC MOTT concrete right-shoulder record on the eastbound Port
 * Mann collector, not numbered Highway 1 in the inventory. Geometry is
 * the reference centreline: apply its projected station range to the actual
 * generated collector shoulder, never across the through-lane merge. */
import {HOPE_ROUTE_ID} from './highway-lanes';
import type {LinkPlan,LinkRow} from './road-links';
import {PORT_NORTH_LINK_BARRIER_RUNS} from './port-north-link-barriers';
export const PORT_COLLECTOR_BARRIER={link:'r310',source:'3213690',anchor:3205045,fromM:47995.42,toM:48286.04,height:.69} as const;
type Run={readonly link:string;readonly side:1|-1;readonly fromM:number;readonly toM:number;readonly height:number};
const SOUTH:Run={...PORT_COLLECTOR_BARRIER,side:1};
// r310 north has unresolved overlap with existing walls/joins; retain its source inventory but activate only verified r309.
const RUNS:readonly Run[]=[SOUTH,...PORT_NORTH_LINK_BARRIER_RUNS.filter(run=>run.link==='r309')];
const EMPTY:readonly {fraction:readonly [number,number];height:number}[]=[];
function part(routeId:string,link:LinkPlan,a:LinkRow,b:LinkRow,side:1|-1,spec:Run):readonly [number,number]|undefined {
 if(routeId!==HOPE_ROUTE_ID||link.spec.id!==spec.link||side!==spec.side||a.bridge||b.bridge||a.hideAll||b.hideAll||(side>0?(a.hideRight||b.hideRight):(a.hideLeft||b.hideLeft))||b.s<=a.s)return;
 const from=Math.max(a.s,spec.fromM),to=Math.min(b.s,spec.toM);
 return from<to?[(from-a.s)/(b.s-a.s),(to-a.s)/(b.s-a.s)]:undefined;
}
/** South source audit uses this original single-run helper. */
export function collectorBarrierPart(routeId:string,link:LinkPlan,a:LinkRow,b:LinkRow,side:1|-1){return part(routeId,link,a,b,side,SOUTH);}
/** Keep actual interruptions, even when a single mesh row spans both ends. */
export function mappedLinkBarrierParts(routeId:string,link:LinkPlan,a:LinkRow,b:LinkRow,side:1|-1):readonly {fraction:readonly [number,number];height:number}[]{
 if(routeId!==HOPE_ROUTE_ID||(link.spec.id!=='r309'&&link.spec.id!=='r310'))return EMPTY;
 return RUNS.flatMap(run=>{const fraction=part(routeId,link,a,b,side,run);return fraction?[{fraction,height:run.height}]:[];});
}
