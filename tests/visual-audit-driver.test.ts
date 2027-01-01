import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { ROAD_GEOMETRY_VERSION } from '../src/storage/save';

function run(problem:'none'|'wrong-location'|'wrong-camera'|'failed-load'|'pageerror') {
  const root=mkdtempSync(join(tmpdir(),'tcr-visual-driver-'));
  try{
    const scripts=join(root,'scripts'),out=join(root,'out');mkdirSync(scripts);mkdirSync(out);
    writeFileSync(join(scripts,'visual-audit.mjs'),readFileSync(resolve('scripts/visual-audit.mjs')));
    const module=(name:string,source:string)=>{const dir=join(root,'node_modules',name);mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'package.json'),JSON.stringify({type:'module',exports:'./index.mjs'}));writeFileSync(join(dir,'index.mjs'),source);};
    module('esbuild',`export const build=async()=>({outputFiles:[{contents:Buffer.from(\`
      export const loadRaceWorld=async()=>({route:{id:'fixture',data:{},frame:{toGlobal:x=>x},sample:()=>({x:0,y:0,z:0,width:6,heading:0,grade:0})},manifest:{route:{sha256:'fixture'}}});
      export const getVehicleDefinition=()=>({id:'fixture',cogHeightM:.5}),createVehicleState=(_def,pos)=>({position:pos}),localVerticalAt=()=>({rotation:{x:0,y:0,z:0,w:1}}),createCampaign=()=>({traffic:{},weather:{},nextCheckpointM:10000}),ROAD_GEOMETRY_VERSION=${ROAD_GEOMETRY_VERSION},encodeSave=async(save)=>{if(save.canyonVersion!==ROAD_GEOMETRY_VERSION)throw Error('fixture seed uses stale geometry');return '{}';},ROAD_SURFACE_RISE_M=0,VEHICLES=[];
    \`)}]});`);
    module('@playwright/test',`import {writeFileSync} from 'node:fs';
      const problem=process.env.TCR_FIXTURE_PROBLEM;let waits=0;const handlers=new Map();
      const telemetry=()=>({mode:'driving',paused:false,progressM:problem==='wrong-location'?2000:1000,cameraMode:problem==='wrong-camera'?'chase':'cockpit',heading:0,viewHeading:0});
      const page={setDefaultTimeout:()=>{},on:(kind,cb)=>handlers.set(kind,cb),addInitScript:async()=>{},goto:async()=>{},waitForFunction:async()=>{if(++waits===2&&problem==='failed-load')throw Error('fixture did not load');}, addStyleTag:async()=>{},setInputFiles:async()=>{if(problem==='pageerror')handlers.get('pageerror')(Error('fixture shader error'));},waitForTimeout:async()=>{},
      evaluate:async fn=>fn.toString().includes('diagnostics()')?{render:{drawTrace:[{cpuMs:1}],activeIndices:3},toast:'Ready',telemetry:telemetry()}:fn.toString().includes('driveTelemetry')?telemetry():undefined,
      screenshot:async(options={})=>{if(options.path)writeFileSync(options.path,'fixture screenshot');return Buffer.from('fixture screenshot');}};
      export const chromium={launch:async()=>({newPage:async()=>page,close:async()=>{}})};`);
    const result=spawnSync(process.execPath,[join(scripts,'visual-audit.mjs'),'--shot',JSON.stringify({id:'fixture',km:1,view:'cockpit'}),'--out',out],{encoding:'utf8',env:{...process.env,TCR_FIXTURE_PROBLEM:problem},timeout:10_000});
    return {status:result.status,output:result.stderr+result.stdout,shot:existsSync(join(out,'fixture.png'))};
  }finally{rmSync(root,{recursive:true,force:true});}
}
it('saves a view when the camera and chainage match the requested shot',()=>{
  const r=run('none');expect(r.status,r.output).toBe(0);expect(r.shot).toBe(true);
});
it.each(['wrong-location','wrong-camera','failed-load','pageerror'] as const)('does not call an invalid or failed shot evidence: %s',problem=>{
  const r=run(problem);expect(r.status,r.output).not.toBe(0);expect(r.shot).toBe(false);
});
