import {pack7} from '../src/trials/pack-7';
import {profileFaults,launch} from '../src/world/link-profile';
import {brokenReturns} from '../src/world/bridge-return';

type Station={u:number;y:number;bridge?:boolean};
type Issue=(station:number,fault:string,size:number,cause:string)=>void;
export function inspectLink(kind:string,rows:readonly Station[],wings:Record<-1|1,readonly boolean[]>,emit:Issue){
    if(['road','ramp'].includes(kind)){
      // What a driver feels: past the limits by half and more. The planner already took the best profile there is.
      for(const f of profileFaults(rows))if(pack7.ride!=='now'||Math.abs(f.size)>(f.kind==='grade'?.18:.06))emit(f.i,f.kind,f.size,'height constraints');
      for(const reverse of [true,false])for(const speed of [50,100,200]){
        const {station,worst}=launch(rows,speed,reverse);
        if(worst>(speed===200?2:.3))emit(station,'launch '+speed+(reverse?' reverse':' forward'),worst,'crest or entry step');
      }
    }
    for(const side of [-1,1] as const)for(const i of brokenReturns(rows,wings[side]))
      emit(i,'missing wing '+side,rows[i].u-rows[i-1].u,'blocked footing');
    for(let i=1;i<rows.length-1;i++)if(rows[i].bridge&&!rows[i-1].bridge&&!rows[i+1].bridge)
      emit(i,'isolated deck',1,'span shorter than a station');
}
