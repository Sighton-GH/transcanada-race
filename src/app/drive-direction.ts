/**
 * Brake-to-reverse, as in most driving games: hold brake while stopped to
 * select reverse, then the brake key backs the car up and the accelerate key
 * brakes. Pressing accelerate once the car has (nearly) stopped selects drive
 * again. This lives on the player's input path only; AI and scripted inputs
 * never set reverse.
 */
export const REVERSE_ENGAGE_HOLD_S = 0.3;
const STOPPED_MPS = 0.6;
export interface PedalInput {brakeOnly?:boolean;throttle:number;brake:number;}
export interface DirectedPedals {throttle:number;brake:number;reverse:boolean;}
export class DriveDirection {
  private reverseSelected=false;
  private brakeHoldS=0;
  get reverse(){return this.reverseSelected;}
  reset(){this.reverseSelected=false;this.brakeHoldS=0;}
  /** Stopped at the pumps with no throttle: on the brakes, in drive, whether or not a pedal is held. */
  hold():DirectedPedals {this.reset();return {throttle:0,brake:1,reverse:false};}
  apply(pedals:PedalInput,speedMps:number,dt:number):DirectedPedals {
    if(pedals.brakeOnly){
      this.reset();
      return {throttle:0,brake:1,reverse:false};
    }
    const accelerate=pedals.throttle,brake=pedals.brake,speed=Number.isFinite(speedMps)?speedMps:0;
    if(!this.reverseSelected){
      if(brake>0.5&&accelerate<0.05&&Math.abs(speed)<STOPPED_MPS){
        this.brakeHoldS+=Math.max(0,dt);
        if(this.brakeHoldS>=REVERSE_ENGAGE_HOLD_S){this.reverseSelected=true;this.brakeHoldS=0;}
      }else this.brakeHoldS=0;
      if(!this.reverseSelected)return {throttle:accelerate,brake,reverse:false};
    }
    // Any real press will do: a thumb low on the gas pedal gives as little as 0.3 (touch-controls.ts).
    if(accelerate>0.05&&brake<0.05&&speed>-STOPPED_MPS){
      this.reverseSelected=false;
      return {throttle:accelerate,brake:0,reverse:false};
    }
    // In reverse the pedals swap roles: brake key backs up, accelerate key brakes.
    return {throttle:brake,brake:accelerate,reverse:true};
  }
}
