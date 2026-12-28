import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import type {Scene} from '@babylonjs/core/scene';
/** The spike strip that police lay across a lane: a dark band with reflective marks that a driver sees in time. */
export function buildStrip(scene:Scene){
 const bar=MeshBuilder.CreateBox('strip',{width:2.7,height:.055,depth:.42},scene);
 const dark=new StandardMaterial('strip rubber',scene),bright=new StandardMaterial('strip reflectors',scene);
 dark.diffuseColor.set(.04,.05,.06);bright.emissiveColor.set(.92,.53,.025);
 bar.material=dark;
 for(let i=-6;i<=6;i++){
  const tooth=MeshBuilder.CreateBox('strip marker',{width:.108,height:.083,depth:.43},scene);
  tooth.parent=bar;tooth.position.x=i*.202;tooth.material=bright;
 }
 bar.setEnabled(false);
 return (strip:{x:number;y:number;z:number;heading:number}|undefined,origin:{x:number;y:number;z:number})=>{
  bar.setEnabled(!!strip);
  if(!strip)return;
  bar.rotation.y=strip.heading;
  bar.position.set(strip.x-origin.x,strip.y-origin.y+.048,strip.z-origin.z);
 };
}

import {aheadAlert} from '../ai/dispatch';
import type {CampaignState} from '../race/types';
import type {WorldRoute} from '../world/route';
import {ROAD_SURFACE_RISE_M} from '../world/road-surface';
export function roadWarnings(scene:Scene){
 const amber=new StandardMaterial('police warning amber',scene);
 amber.emissiveColor.set(.92,.37,.025);
 const arrows=Array.from({length:6},(_,i)=>{
  const part=MeshBuilder.CreateBox('slow chevron',{width:1.65,height:.025,depth:.24},scene);
  part.isPickable=false;part.material=amber;part.setEnabled(false);return part;
 });
 return (c:CampaignState,route:WorldRoute,speed:number,origin:{x:number;y:number;z:number},live:boolean)=>{
  const alert=live?aheadAlert(c,speed):undefined;
  for(let i=0;i<6;i+=2){
   const ahead=Math.max(18,speed*1.35)+i*4;
   const active=!!alert&&ahead<alert.gap&&c.progressM+ahead<route.length;
   arrows[i].setEnabled(active);arrows[i+1].setEnabled(active);
   if(!active)continue;
   const at=route.sample(c.progressM+ahead);
   for(let j=0;j<2;j++){
    const side=j*2-1,m=arrows[i+j],offset=side*.74;
    m.rotation.y=at.heading+side*.48;
    m.position.set(at.x+offset*Math.cos(at.heading)-origin.x,at.y+ROAD_SURFACE_RISE_M+.065-origin.y,at.z-offset*Math.sin(at.heading)-origin.z);
   }
  }
 };
}
