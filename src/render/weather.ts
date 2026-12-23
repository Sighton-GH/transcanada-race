import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import type {Scene} from '@babylonjs/core/scene';
import type {WeatherState} from '../race/types';
import type {QualityProfile} from './quality';

/** Share of the flakes that drift down at Christmas when the weather itself brings no snow. For looks only: the weather, and so the grip, stays as it is. */
export const CHRISTMAS_FLURRIES=.5;
/** Weather fills a box this wide and high round the camera; light flurries keep to a smaller one, so a few flakes are near enough to see. */
const FIELD_M=[44,24] as const,FLURRY_FIELD_M=[18,11] as const;

/** A bounded, deterministic field follows the camera. Frozen world time freezes every drop. */
export class WeatherVisual {
 private readonly lines=Array.from({length:850},()=>[Vector3.Zero(),Vector3.Zero()]);
 private readonly mesh;
 private budget=250;
 private active=0;
 constructor(scene:Scene){
  this.mesh=MeshBuilder.CreateLineSystem('local-weather',{lines:this.lines,updatable:true},scene);
  this.mesh.isPickable=false;this.mesh.alwaysSelectAsActiveMesh=true;this.mesh.setEnabled(false);
 }
 setQuality(profile:QualityProfile){this.budget=Math.min(850,profile.particles);}
 update(weather:WeatherState,time:number,eye:Vector3,christmas=false){
  const flurries=christmas&&weather.kind!=='rain',snow=weather.kind==='snow'||flurries,intensity=flurries?Math.max(weather.kind==='snow'?weather.intensity:0,CHRISTMAS_FLURRIES):weather.intensity,visible=(snow||weather.kind==='rain')&&intensity>.01;
  this.active=visible?Math.floor(this.budget*intensity):0;this.mesh.setEnabled(visible);if(!visible)return;
  this.mesh.color=snow?new Color3(.92,.95,1):new Color3(.68,.77,.83);this.mesh.alpha=snow?.75:.34;
  const mod=(n:number,d:number)=>((n%d)+d)%d,[wide,high]=flurries&&weather.kind!=='snow'?FLURRY_FIELD_M:FIELD_M,below=high*7/24;
  for(let i=0;i<this.lines.length;i++){
   const a=this.lines[i]![0]!,b=this.lines[i]![1]!;
   if(i>=this.active){a.copyFrom(eye);b.copyFrom(eye);continue;}
   const phase=i*2.39996323,fall=snow?1.5:24;
   const x=mod(Math.sin(phase*1.3)*1831+time*weather.windMps*.3,wide)-wide/2;
   const z=mod(Math.cos(phase*.79)*7331+time*weather.windMps*.08,wide)-wide/2;
   const y=mod(i*1.61803-time*fall,high)-below;
   a.set(eye.x+x+(snow?Math.sin(time+phase)*.5:0),eye.y+y,eye.z+z);
   b.copyFrom(a);b.y+=snow?.045:.65;b.x+=snow?.045:-weather.windMps*.006;
  }
  MeshBuilder.CreateLineSystem('local-weather',{lines:this.lines,instance:this.mesh},this.mesh.getScene());
 }
 get count(){return this.active;}
 dispose(){this.mesh.dispose();}
}
