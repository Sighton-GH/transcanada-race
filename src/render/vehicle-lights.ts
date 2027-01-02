import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {VehicleDefinition,VehicleState} from '../vehicles/types';
import {carDesign} from './car-design';
import {carShape} from './car-body';
import type {CarLights} from './car';

/** How brightly every car's headlamps burn, 0 to 1: on from dusk to dawn, in tunnels, and in thick rain, snow or fog. The same number is meant for the light they throw on the road. */
export function headlampBeam(view:{/** Height of the sun, -1 to 1 (sine of its angle). */sunHeight:number;fog:number;precipitation:number;tunnel:boolean}):number{
 if(view.tunnel)return 1;
 const dusk=Math.max(0,Math.min(1,(.14-view.sunHeight)/.08));return Math.max(dusk,view.fog>.35||view.precipitation>.45?1:0);
}
/** The same visible brake threshold for mesh lamps, pools and replay recording. */
export const brakeLampsOn=(state:Readonly<Pick<VehicleState,'accelerationMps2'>>,player=false):boolean=>state.accelerationMps2<(player?-.8:-.5);
/** Lamps of one car: beams as everybody's, and both signals flashing on a wreck. */
export function lightsOf(state:Readonly<Pick<VehicleState,'destroyed'>>,beam:number,timeS:number,/** The side a driver signals, where that is known. */turn:'none'|'left'|'right'='none',hazards=false):CarLights{const on=timeS%.9<.45,wreck=!!state.destroyed;return{beam:wreck?0:beam,left:on&&(wreck||hazards||turn==='left'),right:on&&(wreck||hazards||turn==='right')};}
/**
 * How much of their glow red lamps show. At the levels without a finishing pass each surface is turned into display colours by
 * itself, where a red as strong as the eye's night setting makes it comes out yellow and white: there it is held to its strength by day.
 */
export const tailShare=(exposure:number,finished:boolean):number=>finished?1:1/Math.max(1,exposure);
export interface LampPlaces{head:readonly [Vector3,Vector3];tail:readonly [Vector3,Vector3];}
const places=new Map<string,LampPlaces>();
/** Where the head and tail lamps sit (left, right) in a car's own frame, whose middle is its centre of gravity: for lights thrown on the road. */
export function lampPlaces(def:VehicleDefinition):LampPlaces{
 let known=places.get(def.id);if(known)return known;
 const l=def.lengthM/2,w=def.widthM/2,pair=(x:number,y:number,z:number)=>[new Vector3(-x,y-def.cogHeightM,z),new Vector3(x,y-def.cogHeightM,z)] as const;
 if(!def.bodyStyle||def.bodyStyle==='hypercar'){const shape=carShape(def,carDesign(def));known={head:pair(w*.70,shape.deck(l)+.16,l-.28),tail:pair(w*.68,shape.sill(-l)+(shape.deck(-l)-shape.sill(-l))*.78,-l-.02)};}
 else{const high=def.bodyStyle==='truck'?1.05:def.bodyStyle==='van'?.86:def.heightM*.46;known={head:pair(w*.72,high,l-.02),tail:pair(w*.80,high+(def.bodyStyle==='truck'?-.05:.06),-l+.01)};}
 places.set(def.id,known);return known;
}
