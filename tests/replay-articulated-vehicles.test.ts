import {expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector';
import {createVehicleState,getVehicleDefinition} from '../src/vehicles';
import {createCampaign} from '../src/race/campaign';
import {ReplayRecorder,importReplay,sampleReplay,type ReplayVehicle} from '../src/race/replay';
import {briefRecord,replayVehicleState} from '../src/render/replay-vehicle';
import {poseRig,springWheels} from '../src/render/road-rigs';

const id='traffic-btrain',def=getVehicleDefinition(id);
function fixture(){
 const v=createVehicleState(def,{x:0,y:1,z:0});
 const campaign=createCampaign({carId:'atlas-v16',vehicleIds:['atlas-v16'],seed:92});
 const recorder=new ReplayRecorder('fixture','hash');
 const record=(timeS:number)=>{
  const base:ReplayVehicle={id:'truck',carId:id,x:v.position.x,y:v.position.y,z:v.position.z,heading:v.heading,speedMps:v.speedMps,steer:v.steeringAngleRad,wheelAngle:v.wheels.frontLeft.angleRad,damage:v.damage.body};
  expect(recorder.record({timeS,worldUtcMs:campaign.worldUtcMs+timeS*1000,progressM:0,vehicles:[briefRecord(base,v)],weather:campaign.weather,events:[]})).toBe(true);
 };
 return {v,record,recorder};
}
function pose(x:number,y:number,z:number,angle:number,sign=1,spring=.1){
 const q=Quaternion.RotationYawPitchRoll(angle,.05,.08);
 return [x,y,z,sign*q.x,sign*q.y,sign*q.z,sign*q.w,1,2,3,.1,.2,.3,spring,spring+.02,spring+.03,spring+.04];
}
it('interpolates both actual trailer poses and suspension in their local carrier frames',()=>{
 const {v,record,recorder}=fixture();
 v.hitches=[0,.2,.1,.3,-.2,.4];
 v.trailerPoses=[...pose(.5,.1,-2,.1,1,.03),...pose(1,.2,-11,-.2,1,.02)];
 record(0);
 v.heading=.2;v.position.x=2;v.hitches=[0,.4,.3,.5,-.4,.6];
 v.trailerPoses=[...pose(1.5,.3,-2.2,.3,-1,.13),...pose(3,.4,-11.4,-.4,-1,.12)];
 record(.2);
 const replay=importReplay(recorder.export(),'fixture','hash'),a=replay.frames[0]!.vehicles[0]!,b=replay.frames[1]!.vehicles[0]!;
 const middle=replayVehicleState(sampleReplay(replay,.1)!.vehicles[0]!);
 expect(middle.position.x).toBe(1);
 expect.soft(middle.hitches).toEqual([0,.3,.2,.4,-.3,.5].map(n=>expect.closeTo(n,7)));
 const engine=new NullEngine(),scene=new Scene(engine);
 try{
  const carriers=Array.from({length:3},(_,i)=>new TransformNode('unit-'+i,scene));
  const wheels=carriers.slice(1).flatMap((parent,i)=>Array.from({length:2},(_,j)=>{
   const steer=new TransformNode('wheel-'+i+'-'+j,scene),spin=new TransformNode('spin',scene);
   steer.parent=parent;spin.parent=steer;return {steer,spin,front:false};
  }));
  poseRig(def,carriers,middle.steeringAngleRad,middle.hitches,middle.trailerPoses);
  springWheels(def,carriers,wheels,middle.trailerPoses);
  for(let i=0;i<2;i++){
   const k=i*17,p=i+1,pa=a.trailerPoses!,pb=b.trailerPoses!;
   const qa=new Quaternion(pa[k+3],pa[k+4],pa[k+5],pa[k+6]).normalize(),qb=new Quaternion(pb[k+3],pb[k+4],pb[k+5],pb[k+6]).normalize();
   const expected=Quaternion.Slerp(qa,qb,.5),actual=carriers[p]!.rotationQuaternion!;
   expect.soft(Math.abs(Quaternion.Dot(actual,expected))).toBeCloseTo(1,6);
   expect.soft(actual.length()).toBeCloseTo(1,7);
   const origin=new Vector3((pa[k]+pb[k])*.5,(pa[k+1]+pb[k+1])*.5,(pa[k+2]+pb[k+2])*.5);
   const offset=new Vector3(0,-def.cogHeightM,0);offset.rotateByQuaternionToRef(expected,offset);
   expect.soft(Vector3.Distance(carriers[p]!.position,origin.add(offset))).toBeLessThan(.0002);
   for(let j=0;j<2;j++){
    const spring=k+13+(j===0?2:0);
    const left=(pa[spring]+pb[spring])*.5,right=(pa[spring+1]+pb[spring+1])*.5;
    expect.soft(wheels[2*i+j]!.steer.position.y).toBeCloseTo(def.wheelRadiusM+(left+right)*.5,7);
    expect.soft(wheels[2*i+j]!.steer.rotation.z).toBeCloseTo(Math.atan2(right-left,def.widthM*.82),7);
   }
  }
 }finally{engine.dispose();}
 // Repeated, backwards and endpoint seeks do not mutate the stored physical poses.
 expect(sampleReplay(replay,0)!.vehicles[0]).toEqual(a);
 expect(sampleReplay(replay,.2)!.vehicles[0]).toEqual(b);
 expect(replayVehicleState(sampleReplay(replay,.1)!.vehicles[0]!)).toEqual(middle);
});

it('preserves optional legacy steering/hitches without inventing physical trailer poses, and takes the short wrapped hitch path',()=>{
 const {v,record,recorder}=fixture();
 v.hitches=[0,0,Math.PI-.05,.1,-.2,.1];record(0);
 v.hitches=[0,.2,-Math.PI+.05,.3,-.4,.3];v.trailerPoses=[...pose(.5,.1,-2,.1),...pose(1,.2,-11,-.2)];record(.2);
 const data=importReplay(recorder.export(),'fixture','hash'),middle=sampleReplay(data,.1)!.vehicles[0]!;
 expect(middle.trailerPoses).toBeUndefined();
 expect(middle.hitches![2]).toBeCloseTo(Math.PI,4);
 expect(middle.hitches![3]).toBeCloseTo(.2,7);
 expect(sampleReplay(data,.2)!.vehicles[0]!.trailerPoses).toHaveLength(34);
 const old=structuredClone(data);for(const frame of old.frames)for(const vehicle of frame.vehicles){delete vehicle.hitches;delete vehicle.trailerPoses;}
 expect(replayVehicleState(sampleReplay(importReplay(JSON.stringify(old),'fixture','hash'),.1)!.vehicles[0]!).trailerPoses).toBeUndefined();
});
it.each(['trailer-length','trailer-rotation','spring-bound','hitch-length'] as const)('rejects malformed %s records before interpolation',kind=>{
 const {v,record,recorder}=fixture();
 v.hitches=[0,0,.1,.2,.2,.3];v.trailerPoses=[...pose(0,0,-2,.1),...pose(0,0,-11,.2)];record(0);record(.2);
 const data=recorder.snapshot(),a=data.frames[1]!.vehicles[0]!;
 if(kind==='trailer-length')a.trailerPoses!.pop();
 if(kind==='trailer-rotation')a.trailerPoses!.splice(3,4,0,0,0,0);
 if(kind==='spring-bound')a.trailerPoses![13]=1.01;
 if(kind==='hitch-length')a.hitches!.pop();
 expect(()=>importReplay(JSON.stringify(data),'fixture','hash')).toThrow(/articulation/i);
});
