import type {CampaignState} from '../race/types';
import {warningDistance,responseLevel} from './police-tactics';

export function aheadAlert(c:CampaignState,speed:number){
 const a=c.worldActors;
 if(!a)return;
 let station=Infinity,kind='Roadblock';
 if(a.strip&&!a.strip.pulledM&&a.strip.station>=c.progressM){station=a.strip.station;kind='Spike strip'}
 for(const unit of a.ground)if(unit.post&&unit.progressM>c.progressM&&unit.progressM<station-15){
   station=unit.progressM;kind='Roadblock';
 }
 const gap=station-c.progressM;
 if(gap<Math.max(500,warningDistance(speed,.25)))return {kind,station,gap};
}

export function dispatch(c:CampaignState,speed:number){
 const ticket=c.pursuit.citation;
 if(ticket&&ticket.until>c.elapsedS)return ticket.label+" · $"+ticket.amount+" · Clear to leave";
 const hazard=aheadAlert(c,speed);
 if(hazard)return hazard.kind+' ahead · '+Math.ceil(hazard.gap/25)*25+' m · Slow down';
 const p=c.pursuit,level=responseLevel(p.heat);
 if(!level)return '';
 const event=p.wanted?.lastEvent;
 const why=event&&event!=='chase'?event.replaceAll('-',' '):'traffic offences';
 const line=p.wanted?.unseenS?'Out of sight · Keep clear to lower level':
   p.captureS?'Remain stopped':c.worldActors?.helicopter?'Air unit tracking · Pull over':
   c.worldActors?.ground.some(a=>a.waits)?'Units waiting ahead · Pull over':'Pull over safely · Lose sight to lower level';
 return 'Level '+level+' · '+why+' · '+line;
}
