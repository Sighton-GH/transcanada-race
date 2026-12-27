import type { VehicleEnvironment, VehicleState } from './types';

export interface RoadFilm { dirt: number; snow: number; bonnet: number }
const unit=(v:number)=>Math.max(0,Math.min(1,v));

/** Purely cosmetic. Integrated in simulation time so pausing and camera changes cannot alter accumulation. */
export function collectFilm(s:VehicleState,env:VehicleEnvironment,distance:number,dt:number){
 const weather=env.precipitation;
 if(!weather)return;
 if(s.service.mode==='stationary'&&s.service.phase==='transferring'){delete s.film;return;}
 const f=s.film??={dirt:0,snow:0,bonnet:0};
 const rain=weather.kind==='rain'?weather.intensity:0;
 const salt=(env.ambientTemperatureC??15)<2&&weather.wetness>.1?2:0;
 const deposit=distance*(1+weather.wetness*3+salt+(env.rough?14:0))/950000;
 f.dirt=unit(f.dirt+(1-f.dirt)*deposit-f.dirt*rain*dt/800);
 const speed=Math.abs(s.speedMps),fall=weather.kind==='snow'?weather.intensity:0;
 const add=fall*unit(1-speed/12)/80;
 const loss=Math.max(0,speed-5)/270+Math.max(0,env.ambientTemperatureC??0)/800+rain/60;
 f.snow=unit(f.snow+dt*(add-loss*f.snow));
 f.bonnet=unit(f.bonnet+dt*(add-(loss+Math.max(0,s.temperatureC-40)/550)*f.bonnet));
}
