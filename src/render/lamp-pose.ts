import type {Quaternion} from '@babylonjs/core/Maths/math.vector'
import type {LitCar} from './look/night-lights'
import {lampPlaces} from './vehicle-lights'
import type {VehicleDefinition,VehicleState} from '../vehicles'

type Axis=[number,number,number]
/** Columns of Babylon's rotation matrix. This object belongs to one renderer slot. */
export class LampPose implements LitCar {
 x=0;y=0;z=0;halfLengthM=0;halfWidthM=0
 forward:Axis=[0,0,1];right:Axis=[1,0,0];up:Axis=[0,1,0]
 head={across:0,up:0};tail={across:0,up:0}
 braking=false;player=false;wrecked=false;beaconS?:number
 spray={player:false,halfTrack:0,x:0,y:0,z:0,fx:0,fy:0,fz:0,speed:0}
 orient({x,y,z,w}:Pick<Quaternion,'x'|'y'|'z'|'w'>){
  const r=this.right,u=this.up,f=this.forward
  r[0]=1-2*(y*y+z*z);r[1]=2*(x*y+z*w);r[2]=2*(x*z-y*w)
  u[0]=2*(x*y-z*w);u[1]=1-2*(x*x+z*z);u[2]=2*(y*z+x*w)
  f[0]=2*(x*z+y*w);f[1]=2*(y*z-x*w);f[2]=1-2*(x*x+y*y)
 }
 place(def:VehicleDefinition,v:VehicleState,p:{x:number;y:number;z:number},player:boolean,beacon?:number){
  const low=def.cogHeightM,places=lampPlaces(def)
  this.x=p.x-this.up[0]*low;this.y=p.y-this.up[1]*low;this.z=p.z-this.up[2]*low
  this.halfLengthM=def.lengthM/2;this.halfWidthM=def.widthM/2
  this.head.across=places.head[1].x;this.head.up=places.head[1].y+low
  this.tail.across=places.tail[1].x;this.tail.up=places.tail[1].y+low
  this.wrecked=!!v.destroyed;this.braking=v.accelerationMps2<(player?-.8:-.5)
  this.player=player;this.beaconS=beacon
 }
 sprayAt(speed:number){
  const s=this.spray,f=this.forward,back=this.halfLengthM*.64
  s.player=this.player;s.halfTrack=this.halfWidthM*.78;s.speed=speed
  s.x=this.x-f[0]*back;s.y=this.y-f[1]*back;s.z=this.z-f[2]*back
  s.fx=f[0];s.fy=f[1];s.fz=f[2]
  return s
 }
}
