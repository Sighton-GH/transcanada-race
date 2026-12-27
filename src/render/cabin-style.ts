import {trials} from '../trials/pack-2';
export function styleFor(id:string){
 switch(id){
  case 'atlas-v16':case 'monarch-ss':return 'classic';
  case 'aurora-e':case 'vesper-e':return 'wide';
  case 'longbow-gt':case 'northstar-rs':case 'boreal-absolut':return 'race';
  default:return 'tour';
 }
}
export function cabinStyle(id:string){return trials.cabin==='a'?styleFor(id):'now'}
