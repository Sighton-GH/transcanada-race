/**
 * Highway 1 Port Mann approaches: positive concrete outside-shoulder records
 * from BC MOT_GUARDRAILS_SP, licensed OGL-BC. The inventory uses carriageway
 * centrelines; projection uses both actual directional routes before choosing
 * the recorded right shoulder. Do not place unknown/Other records, or imply
 * absence of a barrier in an unlisted span. See docs/DATA-PROVENANCE.md.
 */
import {HOPE_ROUTE_ID} from './highway-lanes';
export interface PortMannBarrierRun{fromM:number;toM:number;direction:1|-1;height:number;source:readonly string[]}
export const PORT_MANN_BARRIER_RUNS:readonly PortMannBarrierRun[]=[
 {fromM:46598.84,toM:48130.30,direction:1,height:.69,source:['3213659','3213660']},
 {fromM:48341.54,toM:48391.98,direction:1,height:.69,source:['3213661']},
 {fromM:48391.98,toM:48827.61,direction:1,height:.81,source:['3213662']},
 {fromM:48874.41,toM:48991.95,direction:1,height:.81,source:['3213663']},
 {fromM:47734.82,toM:48052.80,direction:-1,height:.69,source:['3213707']},
];
export function portMannBarrierHeight(routeId:string,s:number,direction:1|-1):number|undefined{
 if(routeId!==HOPE_ROUTE_ID)return;
 let height:number|undefined;
 for(const row of PORT_MANN_BARRIER_RUNS)if(row.direction===direction&&s>=row.fromM&&s<=row.toM)height=Math.max(height??0,row.height);
 return height;
}
