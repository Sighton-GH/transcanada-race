/**
 * Confirmed concrete shoulder barrier runs on the south shore of Three Valley
 * Lake. BC MOT_GUARDRAILS_SP (OGL-BC), anchor section 3284450, Hwy 1 eastbound.
 * The inventory geometry is the road centreline. Use the recorded shoulder
 * side, not its apparent lateral position. Chainages are projected onto the
 * actual Salmon Arm–Revelstoke route package; duplicate feature IDs for each
 * identical source run are listed together. See DATA-PROVENANCE.md.
 *
 * Positive evidence only: an unlisted span is not proof that no barrier exists.
 */
const ROUTE='hwy1-salmon-arm-revelstoke-dev-v1';
export const THREE_VALLEY_BARRIER_RUNS:readonly {from:number;to:number;side:0|1;source:readonly [string,string]}[]=[
  {from:76037.56,to:76232.13,side:0,source:['3348108','3366243']},
  {from:76097.43,to:76153.30,side:1,source:['3348109','3366244']},
  {from:76252.08,to:76604.29,side:0,source:['3348110','3366245']},
  {from:76308.95,to:76471.59,side:1,source:['3348111','3366246']},
  {from:76611.27,to:77227.70,side:0,source:['3348112','3366247']},
  {from:77236.68,to:77403.29,side:0,source:['3348113','3366248']},
  {from:77409.28,to:77578.86,side:0,source:['3348114','3366249']},
  {from:77589.84,to:77632.73,side:0,source:['3348115','3366250']},
  {from:77657.67,to:77900.96,side:0,source:['3348116','3366251']},
];
/** 690 mm NP Old/New Style is concrete roadside barrier. Actual lifting-hole
 * details are not represented by this height-and-placement correction. */
export function threeValleyBarrierHeight(routeId:string,chainage:number,side:0|1):number|undefined {
  return routeId===ROUTE&&THREE_VALLEY_BARRIER_RUNS.some(r=>r.side===side&&chainage>=r.from&&chainage<=r.to) ? .69 : undefined;
}
