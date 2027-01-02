import { expect,it } from 'vitest';
import { mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

function run(problem:'none'|'race-auto'|'race-map'|'bad-import'|'bad-jump'){
  const root=mkdtempSync(join(tmpdir(),'tcr-play-'));
  try{
    mkdirSync(join(root,'scripts'));
    writeFileSync(join(root,'scripts','play.mjs'),readFileSync(resolve('scripts/release-check/play.mjs')));
    writeFileSync(join(root,'scripts','fixture.mjs'),`import play from './play.mjs';
      const problem=process.env.TCR_PROBLEM;let mode='menu',paused=false,autopilot=false,pending='campaign',kind='campaign',jumps=0,progressM=100,seasonNow,elapsed=1,camera='chase';
      const start=()=>{mode='driving';paused=false;kind=pending;autopilot=false;progressM=100;jumps=0;seasonNow=undefined;};
      const page={locator:selector=>({first(){return this},setInputFiles:async file=>{pending=file.includes('free-drive')?'free-drive':'campaign';if(problem==='bad-import')pending='free-drive';start();},click:async()=>{if(selector.includes('data-action=home')){mode='menu';paused=false;}if(selector.includes('data-for=start-mode'))pending=selector.includes('free-drive')?'free-drive':'campaign';if(selector.includes('pause-season'))seasonNow='winter';if(selector==='#map-go'){mode='driving';paused=false;if(problem!=='bad-jump'){progressM=655000;jumps++;}}},count:async()=>problem==='race-map'&&kind==='campaign'?1:0,textContent:async()=> 'fixture',getAttribute:async()=> '655000'}),
      getByRole:(_role,{name})=>({click:async()=>{if(String(name).includes('Begin the drive'))start();}}),
      evaluate:async fn=>{const body=fn.toString();if(body.includes('snapshot'))return{mode:kind,rivals:kind==='campaign'?15:0,police:false,km:(progressM/1000).toFixed(3),progressM,checkpointM:progressM,season:'summer',seasonNow,jumps,elapsedS:elapsed};if(body.includes('performance.now')){mode='paused';paused=true;}return 'fixture';},
      keyboard:{press:async key=>{if(key==='Escape'){mode=mode==='paused'?'driving':'paused';paused=mode==='paused';}if(key==='KeyO'&&(kind==='free-drive'||problem==='race-auto'))autopilot=!autopilot;if(key==='KeyV')camera=camera==='chase'?'cockpit':'chase';elapsed+=1;},down:async()=>{},up:async()=>{}},waitForTimeout:async()=>{elapsed+=1;}};
      const t=async()=>({mode,paused,autopilot,cameraMode:camera,elapsedS:elapsed,speedMps:20,raceStart:{started:true}});
      const goOn=async()=>{if(mode==='paused'){mode='driving';paused=false;}};
      await play({page,t,say:()=>{},until:async fn=>{if(!await fn())throw Error('fixture condition not met');},goOn,driving:async()=>{if(mode!=='driving')throw Error('not driving');},shot:async()=>{},rest:['fixture']});`);
    const result=spawnSync(process.execPath,[join(root,'scripts','fixture.mjs')],{encoding:'utf8',env:{...process.env,TCR_PROBLEM:problem},timeout:10_000});return{status:result.status,output:result.stderr+result.stdout};
  }finally{rmSync(root,{recursive:true,force:true});}
}
it('passes the release play sequence with the intended modes and restrictions',()=>{const r=run('none');expect(r.status,r.output).toBe(0);});
it.each(['race-auto','race-map','bad-import','bad-jump'] as const)('fails when a release play restriction is broken: %s',problem=>{const r=run(problem);expect(r.status,r.output).not.toBe(0);});
