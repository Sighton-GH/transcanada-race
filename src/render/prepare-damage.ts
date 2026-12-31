import type {Scene} from '@babylonjs/core/scene';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {createVehicleState,getVehicleDefinition,type VehicleDefinition,type VehicleState} from '../vehicles';
import {DENT_ACROSS,DENT_ROOF} from '../vehicles/damage';
import {createActorVisual,createPlayerVisual} from './actor-visual';

/** A car after a hard hit on its nose that rubbed along both sides, with the airbag out. */
export function crashed(def:VehicleDefinition):VehicleState{
 const state=createVehicleState(def);state.elapsedS=10;
 Object.assign(state.damage,{structure:.6,body:1,powertrain:.4,cooling:.6,aero:.6,suspension:.4,wheels:{frontLeft:.9,frontRight:.9,rearLeft:.05,rearRight:.05},
  dents:Array.from({length:DENT_ROOF+1},(_,i)=>i<DENT_ROOF&&(i%DENT_ACROSS===0||i%DENT_ACROSS===DENT_ACROSS-1)?.2:0)});
 state.collapse={front:.6,rear:0,left:0,right:0,coolant:.5,airbagS:9.9};return state;
}
/**
 * The first crash of a drive shows cracks, bare metal, a bumper that hangs off and an airbag, each with a shader that nothing drew
 * before, and they were built at the very moment of the hit. Two wrecks far under the ground have them drawn in the passes that
 * nobody sees, so that a crash finds them ready.
 */
export function wreckSamples(scene:Scene,player:VehicleDefinition,detail:number):()=>void{
 const wrecks=[createActorVisual(scene,getVehicleDefinition('traffic-sedan'),detail),createPlayerVisual(scene,player,detail)];
 [getVehicleDefinition('traffic-sedan'),player].forEach((def,i)=>{
  const wreck=wrecks[i]!;wreck.update(crashed(def),false,true);wreck.root.position.y=-1e6;
  for(const mesh of wreck.meshes as Mesh[])mesh.alwaysSelectAsActiveMesh=true;
 });
 return ()=>{for(const wreck of wrecks)wreck.dispose();};
}
