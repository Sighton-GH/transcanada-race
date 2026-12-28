import {canopyHz,waterDrop} from './place';
import {trials as pack} from '../trials/pack-6';
import type {CampaignState} from '../race/types';
import {drawnSeason,drawnWeather,isChristmas,skyUtcMs} from '../race/drive-look';
import type {WorldRoute} from '../world/route';
import {tunnelSpans,tunnelSpanAt} from '../world/tunnel-lining';
import {coveredSpans} from '../world/highway-structures';
import {walls} from '../world/generated/highway-walls';
import {passRoute,sheds} from '../world/generated/pass-structures';
import {vegetationForRoute} from '../render/roadside-trees';
import {profileKeyAt} from '../world/roadside-vegetation';
import {sceneryFor,riverLevelAt} from '../world/canyon-scenery';
import {snowCover} from '../world/snow-line';
import type {VehicleDefinition,WheelId,WheelState} from '../vehicles/types';
import {surface} from './road';
import {smoothstep} from './timbre';

export interface Surroundings {
  wind?:number;canopy?:number;canopyRight?:number;riverSide?:number;underpass?:boolean;drop?:number;
  tunnel:boolean; tunnelLengthM?:number; tunnelWidthM?:number; gallery?:boolean;
  wall?:boolean;river?:number;town?:number;birds?:number;trainM?:number;
}

/** Ambient beds follow mapped stretches. Bird calls represent habitat, not
 * individual tracked birds. Sample daylight in local solar hours. */
export function habitat(left:string,right:string,hour:number,winter:boolean){
  const town=/town|urban/.test(left+' '+right);
  const wooded=/forest|wood|montane|fir|shuswap/.test(left+' '+right);
  const daylight=smoothstep(5,7,hour)*(1-smoothstep(18,20,hour));
  return {town:town?.3+.7*daylight:0,birds:wooded&&!town&&!winter?daylight*(hour<10?1:.42):0};
}

/** Reuse the lighting spans, including the open side of a snow gallery.
 * No generic echo for places where the road just passes below a short arch. */
export function roadAudio(route:WorldRoute,at:number,position:{x:number;z:number},car:VehicleDefinition,
  campaign:CampaignState,trainM?:number,wheels?:Record<WheelId,WheelState>){
  const p=route.sample(at),w=drawnWeather(campaign),season=isChristmas(campaign)?'christmas':drawnSeason(campaign);
  const snow=Math.max(w.kind==='snow'?w.intensity:0,snowCover(season,p.height,p.lon,.5,0,p.lat));
  const road=surface(route,at,position,car,w.wetness,snow,wheels,p);
  const section=route.sectionAt(at),local=at-section.offsetM,id=section.route.id;
  const gallery=id===passRoute?sheds.find(d=>local>=d.from&&local<=d.to):undefined;
  const lined=tunnelSpanAt(tunnelSpans(route),at),covered=lined??tunnelSpanAt(coveredSpans(route),at);
  const length=gallery?gallery.to-gallery.from:covered?covered[1]-covered[0]:0;
  const tunnel=!!gallery||!!lined||length>100;
  const wall=!tunnel&&!!walls[id]?.some(d=>d.above&&d.from<=local&&local<=d.to);
  const spec=vegetationForRoute(section.route);
  let town=0,birds=0,river=0,drop=0,riverSide=0,left=0,right=0;
  const scenery=sceneryFor(id);
  if(scenery&&!tunnel){
    const water=riverLevelAt(scenery,local);
    if(water&&!/lake|reservoir/i.test(water.run.name)){
      const bank=Math.max(0,Math.abs(water.channelM)-water.run.halfWidthM);
      if(pack.place!=='now'){
       riverSide=Math.tanh(water.channelM/40)
       const before=riverLevelAt(scenery,local-30),after=riverLevelAt(scenery,local+30)
       if(before?.run===water.run&&after?.run===water.run)
        drop=waterDrop(after.heightM-before.heightM,60)
      }
      river=1-smoothstep(15,115,Math.hypot(bank,p.height-water.heightM));
    }
  }
  if(spec&&!tunnel){
    const hour=(skyUtcMs(campaign)/3600000+p.lon/15+24)%24;
    const l=profileKeyAt(spec,local,-1),r=profileKeyAt(spec,local,1)
    if(pack.place!=='now'){left=canopyHz(l);right=canopyHz(r)}
    ({town,birds}=habitat(l,r,hour,season==='winter'||season==='christmas'));
    for(const span of spec.waterSpans){
      const distance=Math.max(span.fromM-local,local-span.toM,0);
      if(distance<65&&/river|creek|brook/i.test(span.name))river=Math.max(river,1-distance/65);
    }
  }
  if(pack.place!=='now')return {road,tunnel,tunnelLengthM:length,tunnelWidthM:p.width+2,gallery:!!gallery,wall,river,town,birds,trainM,
   wind:w.windMps,underpass:!!covered&&!tunnel,drop,
   riverSide,canopy:pack.place==='b'?left:left||right,canopyRight:right}
  return {road,tunnel,tunnelLengthM:length,tunnelWidthM:p.width+2,gallery:!!gallery,wall,river,town,birds,trainM};
}
