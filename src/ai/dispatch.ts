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

/** What the player is told about the chase, short enough for one line on a phone: the danger ahead first, then the level, what for, and what helps now. */
export function dispatch(c:CampaignState,speed:number){
 const hazard=aheadAlert(c,speed);
 if(hazard)return `${hazard.kind.toUpperCase()} ${Math.ceil(hazard.gap/25)*25} M · SLOW DOWN`;
 const p=c.pursuit,level=responseLevel(p.heat);
 if(!level)return '';
 if(p.captureS)return `LEVEL ${level} · STAY STOPPED`;
 if(p.wanted?.unseenS)return `LEVEL ${level} · OUT OF SIGHT · KEEP CLEAR`;
 const event=p.wanted?.lastEvent,why=event&&!['chase','cleared'].includes(event)?event.replaceAll('-',' ').toUpperCase()+' · ':'';
 return `LEVEL ${level} · ${why}PULL OVER`;
}

/** What a stop by the police comes to, by everything on the record. */
export function stoppedBy(crimes:number):string{
 return crimes>=8?'The police arrested you and stopped your run.':crimes>=3?'The police wrote you a ticket and stopped your run.':'The police fined you at the roadside and stopped your run.';
}
