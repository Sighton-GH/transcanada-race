import {expect,it} from 'vitest';
import {createCampaign} from '../src/race/campaign';
import {ReplayRecorder,importReplay,sampleReplay,type ReplayVehicle} from '../src/race/replay';
import {emergencyGlow} from '../src/render/emergency-glow';

it('replays real alternating emergency lamps at in-between times through a phase wrap',()=>{
 const campaign=createCampaign({carId:'atlas-v16',vehicleIds:['atlas-v16'],seed:42}),recorder=new ReplayRecorder('fixture','hash');
 const record=(t:number,phase:number|undefined,active=true)=>{
  const car:ReplayVehicle={id:'police',carId:'police-sedan',x:0,y:1,z:0,heading:0,speedMps:10,steer:0,wheelAngle:0,damage:0,emergencyLights:active,...(phase!==undefined?{lightPhaseS:phase}:{})};
  expect(recorder.record({timeS:t,worldUtcMs:campaign.worldUtcMs+t*1000,progressM:0,vehicles:[car],weather:campaign.weather,events:[]})).toBe(true);
 };
 record(0,.15);record(.1,.25);record(.8,.95);record(.9,.05);record(1,.05); // a held physical phase, not a moving clock
 record(1.1,undefined);record(1.2,undefined,false);
 const replay=importReplay(recorder.export(),'fixture','hash');
 const compare=(at:number,expected:number)=>{
  const shown=sampleReplay(replay,at)!.vehicles[0]!;
  expect.soft(shown.lightPhaseS).toBeCloseTo(expected,7);
  expect.soft(emergencyGlow(shown.emergencyLights!,shown.lightPhaseS!,false)).toEqual(emergencyGlow(true,expected,false));
  expect(emergencyGlow(true,shown.lightPhaseS!,true)).toEqual(emergencyGlow(true,expected,true));
 };
 compare(0,.15);compare(.075,.225);compare(.1,.25);compare(.825,.975);compare(.875,.025);compare(.9,.05);compare(.95,.05);compare(.075,.225);
 expect(sampleReplay(replay,1.1)!.vehicles[0]).not.toHaveProperty('lightPhaseS');
 expect(sampleReplay(replay,1.2)!.vehicles[0]!.emergencyLights).toBe(false);
});
