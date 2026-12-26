import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {CarKit} from './car-kit';

/** Each cross section is perpendicular to the long axis of the garment.
 * The end rings collapse to points, closing the garment at both seams. */
type Section=readonly [along:number,width:number,depth:number,forward?:number];
function garment(kit:CarKit,name:string,material:PBRMaterial,origin:Vector3,axis:Vector3,sections:readonly Section[],steps:number,parent=kit.root){
 const u=Vector3.Cross(axis,Math.abs(axis.z)>.9?Vector3.Up():Vector3.Forward()).normalize();
 const v=Vector3.Cross(u,axis).normalize();
 const radial=(a:number,w:number,d:number)=>u.scale(w*Math.sin(a*Math.PI*2)).add(v.scale(d*Math.cos(a*Math.PI*2)));
 kit.grid(name,material,sections.length-1,steps,(a,t)=>{
  const [along,width,depth,offset=0]=sections[Math.round(t*(sections.length-1))]!;
  return origin.add(axis.scale(along)).add(radial(a,width,depth)).add(v.scale(offset));
 },(a,t)=>radial(a,1,1).add(axis.scale(t<.15?-1:t>.85?1:0)),parent);
}

export function jacket(kit:CarKit,centre:Vector3,suit:PBRMaterial,trim:PBRMaterial){
 const n=kit.grade===2?16:8;
 garment(kit,'driver-chest',suit,centre,Vector3.Up(),[
  [-.65,0,0],[-.592,.155,.105,.022],[-.49,.154,.114,.012],[-.43,.158,.11],
  [-.365,.183,.119,-.008],[-.27,.201,.123,-.026],[-.215,.203,.112,-.043],
  [-.168,.139,.093,-.047],[-.149,.087,.082,-.04],[-.141,0,0,-.04]
 ],n);
 if(kit.grade===2){
  const path=[[.129,-.52],[.114,-.429],[.114,-.36],[.098,-.27],[.07,-.212]];
  kit.tube('suit-zip',path.map(([z,y])=>centre.clone().addInPlaceFromFloats(0,y,z)),.003,trim,kit.root,5);
  kit.box('suit-zip-pull',[.011,.026,.007],centre.clone().addInPlaceFromFloats(0,-.23,.083).asArray() as [number,number,number],trim,{relative:true,turn:[-.44,0,0]});
 }
}

export function sleeve(kit:CarKit,shoulder:Vector3,elbow:Vector3,forearm:TransformNode,hand:TransformNode,side:number,suit:PBRMaterial,glove:PBRMaterial,trim:PBRMaterial){
 const n=kit.grade===2?10:6,upper=elbow.subtract(shoulder);
 garment(kit,'driver-arm',suit,shoulder,upper,[
  [-.22,0,0],[-.15,.056,.052],[.03,.074,.075],[.27,.069,.065],[.61,.057,.058],[.86,.053,.055],[1,.049,.051],[1.13,0,0]
 ],n);
 garment(kit,'gauntlet',suit,Vector3.Zero(),Vector3.Forward(),[
  [-.048,0,0],[-.03,.042,.042],[.025,.054,.055],[.073,.055,.053],[.161,.044,.046],[.244,.037,.036],[.29,0,0]
 ],n,forearm);
 garment(kit,'glove-cuff',glove,Vector3.Zero(),Vector3.Forward(),[
  [.181,0,0],[.194,.049,.048],[.213,.048,.046],[.276,.035,.037],[.325,.034,.036],[.348,0,0]
 ],n,forearm);
 if(kit.grade===2)garment(kit,'cuff-stitch',glove,Vector3.Zero(),Vector3.Forward(),[
  [.20,0,0],[.202,.049,.049],[.207,.049,.049],[.209,0,0]
 ],n,forearm);
 kit.oval('driver-glove',[.067,.096,.067],[side*.012,0,-.018],glove,{segments:3,parent:hand});
 kit.oval('glove-thumb',[.034,.068,.042],[-side*.021,.016,-.012],glove,{segments:2,parent:hand,turn:[.44,0,side*.22]});
 if(kit.grade===2){
  for(let i=0;i<4;i++){
   const y=.032-i*.021,z=i===3?-.004:0;
   kit.tube('glove-finger',[[.026,-.015],[.031,.012],[.013,.026],[-.012,.023],[-.021,.01]].map(([x,d])=>new Vector3(side*x,y,z+d)),.0104,glove,hand,6);
  }
  kit.tube('knuckle-piping',[new Vector3(side*.038,-.028,-.021),new Vector3(side*.046,0,-.022),new Vector3(side*.038,.028,-.021)],.003,trim,hand,5);
 }
}

export function trouserLeg(kit:CarKit,hip:Vector3,knee:Vector3,ankle:Vector3,suit:PBRMaterial,trim:PBRMaterial){
 const n=kit.grade===2?10:6;
 garment(kit,'driver-thigh',suit,hip,knee.subtract(hip),[
  [-.16,0,0],[-.09,.077,.082],[.16,.089,.095],[.56,.081,.082],[.92,.066,.071],[1.06,.056,.052],[1.13,0,0]
 ],n);
 garment(kit,'driver-shin',suit,knee,ankle.subtract(knee),[
  [-.083,0,0],[.01,.066,.069],[.27,.069,.068],[.76,.047,.049],[1,.042,.043],[1.05,0,0]
 ],n);
 if(kit.grade===2){
  const sign=Math.sign(knee.x-hip.x);
  kit.tube('leg-piping',[hip.clone().addInPlaceFromFloats(sign*.082,0,0),Vector3.Lerp(hip,knee,.45).addInPlaceFromFloats(sign*.084,0,0),
   knee.clone().addInPlaceFromFloats(sign*.065,0,0)],.0035,trim,kit.root,5);
 }
}
