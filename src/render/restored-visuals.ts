import type {PhysicalAgentOptions} from '../ai/physical-agents';
import type {CampaignState} from '../race/types';
import type {Vec3} from '../vehicles/types';

export type RestoredVisualBudget=Required<Pick<PhysicalAgentOptions,'promotionRadiusM'|'maxActors'>>;
export function selectRestoredVisuals(campaign:Pick<CampaignState,'progressM'|'rivals'|'worldActors'>,position:Vec3,budget:RestoredVisualBudget):Set<string>{
 const candidates:{id:string;distanceM:number}[]=[];
 const add=(id:string,pose:Vec3)=>{const distanceM=Math.hypot(pose.x-position.x,pose.z-position.z);if(distanceM<=budget.promotionRadiusM)candidates.push({id,distanceM});};
 for(const rival of campaign.rivals)if((rival.status==='racing'||rival.status==='servicing')&&Math.abs(rival.progressM-campaign.progressM)<=450)add(rival.id,rival.vehicle.position);
 for(const actor of campaign.worldActors?.ground??[])if(actor.active)add(actor.id,actor.vehicle.position);
 return new Set(candidates.sort((a,b)=>a.distanceM-b.distanceM||a.id.localeCompare(b.id)).slice(0,budget.maxActors).map(candidate=>candidate.id));
}
