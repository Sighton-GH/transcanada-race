import {trials as pack} from '../../trials/pack-6';
/**
 * How the eye takes the light. A photograph with one setting for a bright noon and a rainy evening shows one of them
 * white or the other black; the eye opens up, though not all the way, so rain still looks darker than sun and night is
 * still night. It takes a moment, which is what a tunnel mouth looks like.
 */
/** Light on level ground at a clear noon, the reference the picture is exposed for. */
const NOON=3.1;
/** Share of a change in light the eye makes up for. */
const ADAPTS=.62;
export const EXPOSURE_RANGE=[.7,9.5] as const;
export function eyeExposure(light:number):number{return Math.min(EXPOSURE_RANGE[1],Math.max(EXPOSURE_RANGE[0],(pack.light==='now'?1.02:.88)*Math.pow(NOON/Math.max(1e-4,light),ADAPTS)));}
/**
 * Sets the picture's exposure. Babylon's own setter has every mesh of the scene look its shader up again (9 ms a frame here),
 * which only a change to or from exactly 1 calls for: the number itself is sent with each draw anyway.
 */
export function setExposure(config:{exposure:number},value:number):void{
 const wanted=Math.abs(value-1)<.002?1.002:value,held=config as unknown as {_exposure?:number};
 if(typeof held._exposure!=='number'||(held._exposure===1)){config.exposure=wanted;return;}held._exposure=wanted;
}
/** Moves towards the wanted exposure: quicker into the light than into the dark. */
export class EyeAdaptation {
 private value:number|null=null;
 step(wanted:number,dtS:number):number{
  if(this.value===null||!(dtS>=0)||dtS>2)return this.value=wanted;
  const rate=pack.light==='now'?(wanted<this.value?3.2:1.5):(wanted<this.value?1.65:.68);return this.value*=Math.pow(wanted/this.value,1-Math.exp(-rate*dtS));
 }
 reset():void{this.value=null;}
}
