/** Positive BC MOTT concrete right-shoulder record on the eastbound Port
 * Mann collector, not numbered Highway 1 in the inventory. Geometry is
 * the reference centreline: apply its projected station range to the actual
 * generated collector shoulder, never across the through-lane merge. */
import {HOPE_ROUTE_ID} from './highway-lanes';
import type {LinkPlan,LinkRow} from './road-links';
export const PORT_COLLECTOR_BARRIER={link:'r310',source:'3213690',anchor:3205045,fromM:47995.42,toM:48286.04,height:.69} as const;
export function collectorBarrierPart(routeId:string,link:LinkPlan,a:LinkRow,b:LinkRow,side:1|-1):readonly [number,number]|undefined {
 const spec=PORT_COLLECTOR_BARRIER;
 if(routeId!==HOPE_ROUTE_ID||link.spec.id!==spec.link||side!==1||a.bridge||b.bridge||a.hideAll||b.hideAll||a.hideRight||b.hideRight||b.s<=a.s)return;
 const from=Math.max(a.s,spec.fromM),to=Math.min(b.s,spec.toM);
 return from<to?[(from-a.s)/(b.s-a.s),(to-a.s)/(b.s-a.s)]:undefined;
}
