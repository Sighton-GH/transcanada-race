import {trials} from '../trials/pack-2';
import {validateVehicleState} from './state';
import type {VehicleState} from './types';

const prefix='tcr-display-damage-';
const history=new Map<string,VehicleState['damage']>();
let source:VehicleState|undefined,display:VehicleState|undefined;
// A garage preview must never transfer a previous wreck to a fresh campaign.
export function parkDamage(v:VehicleState){
 if(trials.shape==='now')return;
 const saved=structuredClone(v.damage);
 history.set(v.definitionId,saved);
 source=undefined;
 try{localStorage.setItem(prefix+v.definitionId,JSON.stringify(saved))}catch{/* private storage */}
}
export function previewDamage(v:VehicleState){
 if(trials.shape==='now')return v;
 if(source!==v){
  source=v;display=structuredClone(v);
  let saved=history.get(v.definitionId);
  if(!saved)try{saved=JSON.parse(localStorage.getItem(prefix+v.definitionId)??'null')}catch{/* invalid storage */}
  if(saved){
   display.damage=saved;
   display.destroyed=saved.loss===1;
   if(!validateVehicleState(display))display=structuredClone(v);
  }
 }
 const copy=display!;
 copy.cosmetics=v.cosmetics;copy.tuning=v.tuning;
 return copy;
}
