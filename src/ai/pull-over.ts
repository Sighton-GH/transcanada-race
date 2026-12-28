import type {VehicleInput} from '../vehicles';
import {orders} from '../trials/pack-5';
export function obey(input:VehicleInput,speed:number,lateral:number,width:number,throttle:number,clear:boolean){
 if(orders==='now'||(orders==='b'&&throttle>.5))return;
 const remaining=width/2-1.35-lateral;
 input.nitro=false;
 input.throttle=0;
 input.brake=Math.max(input.brake,speed>18?.42:speed>4&&remaining>.4&&clear?.19:.75);
 if(clear&&speed>1&&speed<23)input.steer=Math.max(-1,Math.min(1,input.steer+Math.max(-.1,Math.min(.11,remaining*.055))));
 if(speed<.4)input.handbrake=true;
}
