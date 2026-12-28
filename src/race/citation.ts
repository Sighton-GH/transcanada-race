import {spend} from './wallet';
import type {CampaignState} from './types';
import {stops} from '../trials/pack-5';
import {createWanted} from '../ai/pursuit';
import {disposition} from '../ai/police-tactics';

export function assessment(total:number,available:number,mode:'a'|'b'){
 const base=total<3?40+15*total:120+35*total;
 return Math.max(0,Math.floor(Math.min(available,mode==='a'?base:Math.min(base*2,20+available*.07))));
}
export function settleStop(c:CampaignState){
 const p=c.pursuit,w=p.wanted;
 if(stops==='now'||p.stage!=='caught'||!w||w.total>=8)return;
 const amount=assessment(w.total,c.wallet?.credits??0,stops);
 if(c.wallet)spend(c.wallet,amount);
 p.citation={until:c.elapsedS+12,label:disposition(w.total),amount};
 p.heat=p.captureS=p.activeUnits=p.requestedGroundUnits=0;
 p.helicopterRequested=false;p.stage='calm';
 p.wanted={...createWanted(),total:w.total,serial:w.serial+1,graceS:15,lastEvent:'cleared'};
 const world=c.worldActors;
 if(!world)return;
 delete world.contact;
 if(world.strip)world.strip.expires=c.elapsedS;
 for(const a of world.ground){
  if(a.kind!=='police'||a.quarryId||a.crew)continue;
  if(a.post)a.post.untilS=c.elapsedS;
  a.status='withdrawing';a.restUntilS=c.elapsedS+20;a.emergencyLights=false;
  delete a.chase;delete a.noticed;delete a.reactS;
 }
}
