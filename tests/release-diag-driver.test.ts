import { expect,it } from 'vitest';
import { mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
function run(problem:'none'|'empty-cache'|'lost-badge'|'stuck-badge'|'empty-log'|'missing-mark'){
  const root=mkdtempSync(join(tmpdir(),'tcr-diag-'));
  try{
    mkdirSync(join(root,'scripts'));writeFileSync(join(root,'scripts','diag.mjs'),readFileSync(resolve('scripts/release-check/diag.mjs')));
    writeFileSync(join(root,'scripts','fixture.mjs'),`import {writeFileSync} from 'node:fs';import diag from './diag.mjs';
      const problem=process.env.TCR_PROBLEM;let recording=false,reloaded=false,paused=false,saves=0;
      const entries=()=>[{event:'start'},{rows:[1,2],summary:{count:1}},...(problem==='missing-mark'?[]:[{event:'mark',image:'data:image/jpeg;base64,fixture'}])];
      const page={getByRole:()=>({first(){return this},click:async()=>{}}),locator:selector=>({first(){return this},last(){return this},filter(){return this},click:async()=>{},scrollIntoViewIfNeeded:async()=>{},check:async()=>{recording=true;},uncheck:async()=>{recording=problem==='stuck-badge';},count:async()=>recording&&!(reloaded&&problem==='lost-badge')?1:0,isVisible:async()=>true,textContent:async()=> 'Done. All 1 pieces are on this device.'}),
      waitForEvent:async()=>({saveAs:async path=>{saves++;writeFileSync(path,JSON.stringify({version:1,fields:['at'],entries:problem==='empty-log'?[]:entries()}));}}), waitForTimeout:async()=>{},keyboard:{press:async key=>{if(key==='Escape')paused=!paused;}},evaluate:async()=>({files:problem==='empty-cache'?0:1,use:500}),reload:async()=>{reloaded=true;},waitForFunction:async()=>{}};
      await diag({page,t:async()=>({speedMps:30,paused}),say:()=>{},until:async fn=>{if(!await fn())throw Error('fixture condition failed');},goOn:async()=>{},driving:async()=>{},shot:async()=>{},out:process.cwd()});`);
    const r=spawnSync(process.execPath,[join(root,'scripts','fixture.mjs')],{cwd:root,encoding:'utf8',env:{...process.env,TCR_PROBLEM:problem},timeout:10_000});return{status:r.status,output:r.stderr+r.stdout};
  }finally{rmSync(root,{recursive:true,force:true});}
}
it('passes when diagnostics record, download and persist the expected evidence',()=>{const r=run('none');expect(r.status,r.output).toBe(0);});
it.each(['empty-cache','lost-badge','stuck-badge','empty-log','missing-mark'] as const)('rejects a defective diagnostics sequence: %s',problem=>{const r=run(problem);expect(r.status,r.output).not.toBe(0);});
