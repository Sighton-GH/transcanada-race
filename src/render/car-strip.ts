import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import type {Scene} from '@babylonjs/core/scene';
import type {Strip} from '../ai/roadblock';
import {trials} from '../trials/pack-2';
export function buildStrip(scene:Scene){
 if(trials.police==='now')return;
 const bar=MeshBuilder.CreateBox('strip',{width:2.7,height:.055,depth:.42},scene);
 const dark=new StandardMaterial('strip rubber',scene),bright=new StandardMaterial('strip reflectors',scene);
 dark.diffuseColor.set(.04,.05,.06);bright.emissiveColor.set(.92,.53,.025);
 bar.material=dark;
 for(let i=-6;i<=6;i++){
  const tooth=MeshBuilder.CreateBox('strip marker',{width:.108,height:.083,depth:.43},scene);
  tooth.parent=bar;tooth.position.x=i*.202;tooth.material=bright;
 }
 bar.setEnabled(false);
 return (strip:Strip|undefined,origin:{x:number;y:number;z:number})=>{
  bar.setEnabled(!!strip);
  if(!strip)return;
  bar.rotation.y=strip.heading;
  bar.position.set(strip.x-origin.x,strip.y-origin.y+.048,strip.z-origin.z);
 };
}
