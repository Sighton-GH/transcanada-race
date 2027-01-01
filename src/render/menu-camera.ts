import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {ArcRotateCamera} from '@babylonjs/core/Cameras/arcRotateCamera';

export const MENU_CAMERA=Object.freeze({
 rearDistanceM:10,
 sideDistanceM:2.25,
 heightAboveVehicleM:3.2,
 roadLookaheadM:8,
 targetHeightM:.6,
 arcHalfAngleRadians:.12,
 arcAngularSpeedRadians:.11,
});
export interface MenuCameraPoint{x:number;y:number;z:number}
export interface MenuCameraPose{position:Vector3;target:Vector3;alpha:number;beta:number;radius:number}
export interface OrbitPose{alpha:number;beta:number;radius:number;target:Vector3}

export function menuCameraArcRadians(timeS:number,reducedMotion:boolean):number{
 return reducedMotion?0:Math.sin(timeS*MENU_CAMERA.arcAngularSpeedRadians)*MENU_CAMERA.arcHalfAngleRadians;
}

/** Editorial menu framing: behind the car's left rear quarter, aimed down the road. */
export function solveMenuCameraPose(input:{vehiclePosition:MenuCameraPoint;heading:number;roadAhead:MenuCameraPoint;arcRadians:number}):MenuCameraPose{
 const rearAngle=Math.atan2(MENU_CAMERA.sideDistanceM,MENU_CAMERA.rearDistanceM);
 return poseFrom(input,input.heading+Math.PI+rearAngle+input.arcRadians,Math.hypot(MENU_CAMERA.rearDistanceM,MENU_CAMERA.sideDistanceM),MENU_CAMERA.heightAboveVehicleM,{...input.roadAhead,y:input.roadAhead.y+MENU_CAMERA.targetHeightM});
}
/**
 * On an upright phone the garage covers the lower part of the screen: the car from the side, above it.
 * The room is 18 m square (`HALF_M` in showroom.ts), so the camera has to stand inside it: from further
 * out than half its width the walls are between the camera and the car and the strip shows the room's
 * outside wall instead of the car. Aiming well below the car is what lifts it into the strip above the
 * sheet; aiming at the car itself leaves it behind the sheet.
 */
export const GARAGE_CAMERA=Object.freeze({distanceM:7.5,heightAboveVehicleM:2.4,aimBelowVehicleM:1.2});
export function solveGarageCameraPose(input:{vehiclePosition:MenuCameraPoint;heading:number;arcRadians:number}):MenuCameraPose{
 const {x,y,z}=input.vehiclePosition; // A Vector3 keeps these behind accessors, which a spread leaves out.
 return poseFrom(input,input.heading+Math.PI+.95+input.arcRadians,GARAGE_CAMERA.distanceM,GARAGE_CAMERA.heightAboveVehicleM,{x,y:y-GARAGE_CAMERA.aimBelowVehicleM,z});
}
function poseFrom(input:{vehiclePosition:MenuCameraPoint},azimuth:number,horizontalDistance:number,heightM:number,aim:MenuCameraPoint):MenuCameraPose{
 const vehicle=new Vector3(input.vehiclePosition.x,input.vehiclePosition.y,input.vehiclePosition.z);
 const position=new Vector3(
  vehicle.x+Math.sin(azimuth)*horizontalDistance,
  vehicle.y+heightM,
  vehicle.z+Math.cos(azimuth)*horizontalDistance,
 );
 const target=new Vector3(aim.x,aim.y,aim.z);
 const offset=position.subtract(target),radius=offset.length(),horizontal=Math.hypot(offset.x,offset.z);
 const rawAlpha=Math.atan2(offset.z,offset.x),turn=2*Math.PI,reference=Math.PI/2-azimuth;
 const alpha=rawAlpha+turn*Math.round((reference-rawAlpha)/turn);
 return {position,target,radius,alpha,beta:Math.atan2(horizontal,offset.y)};
}

export function captureOrbitPose(orbit:Pick<ArcRotateCamera,'alpha'|'beta'|'radius'|'target'>):OrbitPose{
 return {alpha:orbit.alpha,beta:orbit.beta,radius:orbit.radius,target:orbit.target.clone()};
}

export function applyOrbitPose(orbit:Pick<ArcRotateCamera,'alpha'|'beta'|'radius'|'target'>,pose:OrbitPose):void{
 orbit.target.copyFrom(pose.target);orbit.alpha=pose.alpha;orbit.beta=pose.beta;orbit.radius=pose.radius;
}
