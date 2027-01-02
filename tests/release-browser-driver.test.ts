// Release browser checks must fail on unexpected page/console errors.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

function browserCheck(problem: 'none' | 'pageerror' | 'console' | 'mode') {
  const root=mkdtempSync(join(tmpdir(),'tcr-release-browser-'));
  try {
    const stub=join(root,'node_modules','@playwright','test'),out=join(root,'out');
    mkdirSync(stub,{recursive:true});
    writeFileSync(join(stub,'package.json'),JSON.stringify({name:'@playwright/test',type:'module',exports:'./index.mjs'}));
    writeFileSync(join(stub,'index.mjs'),`
      import {writeFileSync} from 'node:fs';
      const handlers=new Map(),page={
        on:(name,cb)=>handlers.set(name,cb),addInitScript:async()=>{},
        goto:async()=>{if(process.env.TCR_TEST_PROBLEM==='pageerror')handlers.get('pageerror')(new Error('fixture page error'));if(process.env.TCR_TEST_PROBLEM==='console')handlers.get('console')({type:()=> 'error',text:()=> 'fixture console error'});},
        evaluate:async()=>true
      };
      export const chromium={launch:async()=>({newContext:async()=>({newPage:async()=>page}),close:async()=>writeFileSync(process.env.TCR_CLOSE_MARKER,'closed')})};
    `);
    writeFileSync(join(root,'check.mjs'),readFileSync(resolve('scripts/release-check/check.mjs')));
    writeFileSync(join(root,'fixture.mjs'),"export default async()=>{if(process.env.TCR_TEST_PROBLEM==='mode')throw new Error('fixture mode failure');}");
    const close=join(root,'closed'),env:NodeJS.ProcessEnv={...process.env,TCR_TEST_PROBLEM:problem,TCR_CLOSE_MARKER:close};
    delete env.TCR_RELEASE_EXPECTED_SHA;
    const result=spawnSync(process.execPath,[join(root,'check.mjs'),'fixture','4204',out],{encoding:'utf8',env,timeout:10_000});
    return {status:result.status,stdout:result.stdout,stderr:result.stderr,closed:readFileSync(close,'utf8')};
  }finally{rmSync(root,{recursive:true,force:true});}
}
it('browser driver succeeds only if the mode passes without errors',()=>{
  const result=browserCheck('none');expect(result.status).toBe(0);expect(result.stdout).toContain('errors []');expect(result.closed).toBe('closed');
});
it.each(['pageerror','console'] as const)('browser driver treats %s as failure rather than just printing it',problem=>{
  const result=browserCheck(problem);expect(result.status).not.toBe(0);expect(result.stderr).toContain('Unexpected browser errors');expect(result.closed).toBe('closed');
});
it('browser driver closes the browser when a scene check throws',()=>{
  const result=browserCheck('mode');expect(result.status).not.toBe(0);expect(result.stderr).toContain('fixture mode failure');expect(result.closed).toBe('closed');
});
