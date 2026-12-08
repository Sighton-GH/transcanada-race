import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {ArcRotateCamera} from '@babylonjs/core/Cameras/arcRotateCamera';

export const MENU_CAMERA=Object.freeze({
 rearDistanceM:6.8,
 sideDistanceM:2.55,
 heightAboveVehicleM:3.35,
 roadLookaheadM:13,
 targetHeightM:.72,
 arcHalfAngleRadians:.12,
 arcAngularSpeedRadians:.11,
});
export interface MenuCameraPoint{x:number;y:number;z:number}
export interface MenuCameraPose{position:Vector3;target:Vector3;alpha:number;beta:number;radius:number}
export interface OrbitPose{alpha:number;beta:number;radius:number;target:Vector3}

export function menuCameraArcRadians(timeS:number,reducedMotion:boolean):number{
 return reducedMotion?0:Math.sin(timeS*MENU_CAMERA.arcAngularSpeedRadians)*MENU_CAMERA.arcHalfAngleRadians;
}

/** Editorial menu framing: behind the car's left rear quarter, aimed down the surveyed road. */
export function solveMenuCameraPose(input:{vehiclePosition:MenuCameraPoint;heading:number;roadAhead:MenuCameraPoint;arcRadians:number}):MenuCameraPose{
 const vehicle=new Vector3(input.vehiclePosition.x,input.vehiclePosition.y,input.vehiclePosition.z);
 const rearAngle=Math.atan2(MENU_CAMERA.sideDistanceM,MENU_CAMERA.rearDistanceM);
 const azimuth=input.heading+Math.PI+rearAngle+input.arcRadians;
 const horizontalDistance=Math.hypot(MENU_CAMERA.rearDistanceM,MENU_CAMERA.sideDistanceM);
 const position=new Vector3(
  vehicle.x+Math.sin(azimuth)*horizontalDistance,
  vehicle.y+MENU_CAMERA.heightAboveVehicleM,
  vehicle.z+Math.cos(azimuth)*horizontalDistance,
 );
 const target=new Vector3(input.roadAhead.x,input.roadAhead.y+MENU_CAMERA.targetHeightM,input.roadAhead.z);
 const offset=position.subtract(target),radius=offset.length(),horizontal=Math.hypot(offset.x,offset.z);
 return {position,target,radius,alpha:Math.atan2(offset.z,offset.x),beta:Math.atan2(horizontal,offset.y)};
}

export function captureOrbitPose(orbit:Pick<ArcRotateCamera,'alpha'|'beta'|'radius'|'target'>):OrbitPose{
 return {alpha:orbit.alpha,beta:orbit.beta,radius:orbit.radius,target:orbit.target.clone()};
}

export function applyOrbitPose(orbit:Pick<ArcRotateCamera,'alpha'|'beta'|'radius'|'target'>,pose:OrbitPose):void{
 orbit.target.copyFrom(pose.target);orbit.alpha=pose.alpha;orbit.beta=pose.beta;orbit.radius=pose.radius;
}
